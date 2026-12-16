import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest, conflict, forbidden, fromPostgresError } from "@/lib/services/errors";
import { sha256Hex } from "@/lib/domain/sha256";
import { logAudit } from "@/lib/services/audit";
import type { Actor, UserProfileRow, UserRow } from "@/lib/types/db";

const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_SIZE = 5 * 1024 * 1024;

function assertImage(bytes: Uint8Array, mime: string): void {
  if (!ALLOWED_MIME.has(mime)) throw badRequest("Format accepté : JPG, PNG ou WEBP");
  if (bytes.length === 0 || bytes.length > MAX_SIZE) throw badRequest("Fichier vide ou trop volumineux (5 Mo max)");
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const isWebp = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
  if (!isJpeg && !isPng && !isWebp) throw badRequest("Fichier image invalide (signature incorrecte)");
}

export async function getProfile(actor: Actor): Promise<{
  user: UserRow;
  profile: UserProfileRow | null;
}> {
  const supabase = createAdminClient();
  const [u, p] = await Promise.all([
    supabase.from("users").select("*").eq("id", actor.id).single(),
    supabase.from("user_profiles").select("*").eq("user_id", actor.id).maybeSingle(),
  ]);
  if (u.error || !u.data) throw badRequest("Profil introuvable");
  return { user: u.data as UserRow, profile: (p.data as UserProfileRow | null) ?? null };
}

export interface ProfileUpdate {
  fullName?: string;
  phone?: string;
  city?: string;
  address?: string;
  dateOfBirth?: string;
  preferredLanguage?: "fr" | "en" | "sw";
  preferredCurrency?: "RWF" | "USD" | "EUR";
}

export async function updateProfile(actor: Actor, input: ProfileUpdate): Promise<void> {
  const supabase = createAdminClient();
  const userPatch: Record<string, unknown> = {};
  if (input.fullName !== undefined) userPatch.full_name = input.fullName.trim() || null;
  if (input.phone !== undefined) userPatch.phone = input.phone.trim() || null;

  const profilePatch: Record<string, unknown> = {};
  if (input.city !== undefined) profilePatch.city = input.city.trim() || null;
  if (input.address !== undefined) profilePatch.address = input.address.trim() || null;
  if (input.dateOfBirth !== undefined) profilePatch.date_of_birth = input.dateOfBirth || null;
  if (input.preferredLanguage !== undefined) profilePatch.preferred_language = input.preferredLanguage;
  if (input.preferredCurrency !== undefined) profilePatch.preferred_currency = input.preferredCurrency;

  if (Object.keys(userPatch).length) {
    const { error } = await supabase.from("users").update(userPatch).eq("id", actor.id);
    if (error) throw fromPostgresError(error) ?? badRequest("Mise à jour impossible");
  }
  if (Object.keys(profilePatch).length) {
    const { error } = await supabase
      .from("user_profiles")
      .upsert({ user_id: actor.id, ...profilePatch }, { onConflict: "user_id" });
    if (error) throw fromPostgresError(error) ?? badRequest("Mise à jour impossible");
  }

  await logAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: "profile.updated",
    entityType: "users",
    entityId: actor.id,
    data: { fields: Object.keys({ ...userPatch, ...profilePatch }) },
  });
}

export interface KycInput {
  actor: Actor;
  documentType: string;
  documentNumber: string;
  country: string;
  documentFront: { bytes: Uint8Array; contentType: string };
  selfie: { bytes: Uint8Array; contentType: string };
}

/** Soumission KYC (étape 12) — stockage privé, une demande active max. */
export async function submitKyc(input: KycInput): Promise<void> {
  const supabase = createAdminClient();
  const docType = input.documentType.toUpperCase();
  if (!["NATIONAL_ID", "PASSPORT", "DRIVER_LICENSE", "VOTER_CARD"].includes(docType)) {
    throw badRequest("Type de document invalide");
  }
  if (input.documentNumber.trim().length < 4) throw badRequest("Numéro de document invalide");
  if (!/^[A-Z]{2}$/.test(input.country)) throw badRequest("Pays invalide");

  assertImage(input.documentFront.bytes, input.documentFront.contentType);
  assertImage(input.selfie.bytes, input.selfie.contentType);

  const { data: existing } = await supabase
    .from("identity_verifications")
    .select("id")
    .eq("user_id", input.actor.id)
    .eq("status", "PENDING")
    .maybeSingle();
  if (existing) throw conflict("KYC_PENDING", "Une vérification est déjà en cours");

  const base = input.actor.id;
  const frontPath = `${base}/front-${crypto.randomUUID()}.${ext(input.documentFront.contentType)}`;
  const selfiePath = `${base}/selfie-${crypto.randomUUID()}.${ext(input.selfie.contentType)}`;

  const [up1, up2] = await Promise.all([
    supabase.storage.from("kyc-documents").upload(frontPath, input.documentFront.bytes, {
      contentType: input.documentFront.contentType,
      upsert: false,
    }),
    supabase.storage.from("kyc-documents").upload(selfiePath, input.selfie.bytes, {
      contentType: input.selfie.contentType,
      upsert: false,
    }),
  ]);
  if (up1.error || up2.error) throw badRequest("Téléversement des documents impossible");

  const { error } = await supabase.from("identity_verifications").insert({
    user_id: input.actor.id,
    document_type: docType,
    document_number: input.documentNumber.trim(),
    document_front_path: frontPath,
    selfie_path: selfiePath,
    country: input.country,
    status: "PENDING",
  });
  if (error) {
    const mapped = fromPostgresError(error);
    if (mapped?.code === "KYC_PENDING") throw mapped;
    throw mapped ?? badRequest("Soumission impossible");
  }

  await supabase.from("users").update({ kyc_status: "PENDING" }).eq("id", input.actor.id);

  await logAudit({
    actorId: input.actor.id,
    actorRole: input.actor.role,
    action: "kyc.submitted",
    entityType: "users",
    entityId: input.actor.id,
    data: {
      document_type: docType,
      front_sha: sha256Hex(input.documentFront.bytes),
      selfie_sha: sha256Hex(input.selfie.bytes),
    },
  });
}

function ext(mime: string): string {
  return mime === "image/jpeg" ? "jpg" : mime === "image/png" ? "png" : "webp";
}

/** Liste des utilisateurs (admin). */
export async function listUsers(search?: string, page = 1, pageSize = 20) {
  const supabase = createAdminClient();
  let q = supabase
    .from("users")
    .select("*", { count: "exact" })
    .order("created_at", { ascending: false })
    .range((page - 1) * pageSize, page * pageSize - 1);
  if (search) q = q.or(`email.ilike.%${search}%,full_name.ilike.%${search}%,phone.ilike.%${search}%`);
  const { data, error, count } = await q;
  if (error) throw badRequest("Liste impossible");
  return { rows: data ?? [], total: count ?? 0, page, pageSize };
}

/** Suspendre / réactiver un compte (admin — users.manage). */
export async function setUserStatus(actor: Actor, userId: string, status: "ACTIVE" | "SUSPENDED"): Promise<void> {
  if (actor.role === "USER") throw forbidden();
  const supabase = createAdminClient();
  const { error } = await supabase.from("users").update({ status }).eq("id", userId);
  if (error) throw badRequest("Mise à jour impossible");
  await logAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: `user.${status === "ACTIVE" ? "reactivated" : "suspended"}`,
    entityType: "users",
    entityId: userId,
    data: { status },
  });
}
