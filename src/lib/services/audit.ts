import { createAdminClient } from "@/lib/supabase/admin";

export interface AuditInput {
  actorId?: string | null;
  actorRole?: string | null;
  action: string;
  entityType?: string;
  entityId?: string;
  data?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Journalise une action sensible (immuable, table audit_logs).
 * Ne doit jamais lever : l'audit ne bloque pas l'opération métier,
 * mais son échec est tracé en console pour investigation.
 */
export async function logAudit(input: AuditInput): Promise<void> {
  try {
    const supabase = createAdminClient();
    await supabase.from("audit_logs").insert({
      actor_id: input.actorId ?? null,
      actor_role: input.actorRole ?? "SYSTEM",
      action: input.action,
      entity_type: input.entityType ?? null,
      entity_id: input.entityId ?? null,
      ip: input.ip ?? null,
      user_agent: input.userAgent ?? null,
      data: input.data ?? {},
    });
  } catch (err) {
    console.error("[audit] échec d'écriture du journal :", err);
  }
}

/** Extrait IP / User-Agent d'une requête Next. */
export function requestMeta(req: Request): { ip: string | null; userAgent: string | null } {
  const fwd = req.headers.get("x-forwarded-for");
  const ip = fwd ? fwd.split(",")[0].trim() : (req.headers.get("x-real-ip") ?? null);
  return { ip, userAgent: req.headers.get("user-agent") };
}
