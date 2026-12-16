import { createSign, createPrivateKey } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import type { NotificationDeliveryRow } from "@/lib/types/db";
import type { NotificationType } from "@/lib/services/notifications";

/**
 * Notifications push via **FCM HTTP v1** (compte de service Firebase).
 *
 * - Variables : FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY (PEM).
 * - Jeton d'accès OAuth2 : JWT RS256 signé côté serveur (node:crypto),
 *   échangé puis mis en cache — aucune clé côté navigateur.
 * - Tokens appareils : table `device_tokens` (POST /api/me/device-tokens) ;
 *   réponse FCM `UNREGISTERED` → token désactivé.
 * - Chaque tentative → ligne `notification_deliveries` (channel=PUSH).
 */

const TIMEOUT_MS = 5000;
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPE = "https://www.googleapis.com/auth/firebase.messaging";

interface CachedToken {
  accessToken: string;
  expiresAt: number;
}
let cachedToken: CachedToken | null = null;

export function isPushConfiguredEnv(): boolean {
  return Boolean(
    process.env.FCM_PROJECT_ID && process.env.FCM_CLIENT_EMAIL && process.env.FCM_PRIVATE_KEY,
  );
}

/** Construit le JWT d'échange (pur, testable). */
export function buildFcmJwt(params: {
  clientEmail: string;
  privateKeyPem: string;
  nowSeconds?: number;
}): { header: string; payload: string; signature: string; serialized: string } {
  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: params.clientEmail,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: now,
    exp: now + 3600,
  };
  const h = base64Url(JSON.stringify(header));
  const p = base64Url(JSON.stringify(payload));
  const signingInput = `${h}.${p}`;
  const key = createPrivateKey(
    params.privateKeyPem.includes("\\n")
      ? params.privateKeyPem.replace(/\\n/g, "\n")
      : params.privateKeyPem,
  );
  const signer = createSign("RSA-SHA256");
  signer.update(signingInput);
  const signature = signer.sign(key).toString("base64url");
  return { header: h, payload: p, signature, serialized: `${signingInput}.${signature}` };
}

function base64Url(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

/** Corps du message FCM (pur, testable). */
export function buildFcmMessage(params: {
  token: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}): Record<string, unknown> {
  const data: Record<string, string> = {};
  for (const [k, v] of Object.entries(params.data ?? {})) {
    data[k] = typeof v === "string" ? v : JSON.stringify(v);
  }
  return {
    message: {
      token: params.token,
      notification: { title: params.title, body: params.body },
      data,
    },
  };
}

async function getAccessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.accessToken;
  }
  const jwt = buildFcmJwt({
    clientEmail: process.env.FCM_CLIENT_EMAIL!,
    privateKeyPem: process.env.FCM_PRIVATE_KEY!,
  });
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwt.serialized,
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`FCM token ${res.status}`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = {
    accessToken: json.access_token,
    expiresAt: Date.now() + json.expires_in * 1000,
  };
  return json.access_token;
}

interface PushInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data: Record<string, unknown>;
  settings: Record<string, unknown>;
}

/** Envoie un push à tous les appareils actifs (best-effort, jamais throw). */
export async function sendPushIfEnabled(input: PushInput): Promise<void> {
  if (input.settings["push_enabled"] !== true) return;
  if (!isPushConfiguredEnv()) return;

  const supabase = createAdminClient();
  const { data: tokens } = await supabase
    .from("device_tokens")
    .select("id, token")
    .eq("user_id", input.userId)
    .eq("enabled", true);
  if (!tokens || tokens.length === 0) return;

  for (const t of tokens as { id: string; token: string }[]) {
    await sendToOne(supabase, input, t.id, t.token);
  }
}

async function sendToOne(
  supabase: ReturnType<typeof createAdminClient>,
  input: PushInput,
  tokenId: string,
  token: string,
): Promise<void> {
  const base = {
    user_id: input.userId,
    channel: "PUSH" as const,
    type: input.type,
    title: input.title,
    body: input.body,
    data: input.data,
  };
  try {
    const accessToken = await getAccessToken();
    const res = await fetch(
      `https://fcm.googleapis.com/v1/projects/${process.env.FCM_PROJECT_ID}/messages:send`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildFcmMessage({ token, title: input.title, body: input.body, data: input.data })),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    const json = (await res.json().catch(() => ({}))) as {
      name?: string;
      error?: { status?: string; message?: string };
    };

    if (res.ok && json.name) {
      await insertDelivery(supabase, {
        ...base,
        status: "SENT",
        provider_message_id: json.name,
        attempts: 1,
      });
      await supabase
        .from("device_tokens")
        .update({ last_seen_at: new Date().toISOString() })
        .eq("id", tokenId);
      return;
    }

    const status = json.error?.status ?? "";
    if (status === "UNREGISTERED" || status === "INVALID_ARGUMENT") {
      // Token obsolète : désactivation (retrait silencieux)
      await supabase.from("device_tokens").update({ enabled: false }).eq("id", tokenId);
    }
    await insertDelivery(supabase, {
      ...base,
      status: "FAILED",
      error: (json.error?.message ?? `HTTP ${res.status}`).slice(0, 500),
      attempts: 1,
    });
  } catch (e) {
    await insertDelivery(supabase, {
      ...base,
      status: "FAILED",
      error: String(e).slice(0, 500),
      attempts: 1,
    });
  }
}

async function insertDelivery(
  supabase: ReturnType<typeof createAdminClient>,
  row: Partial<NotificationDeliveryRow> & {
    user_id: string;
    channel: "PUSH";
    type: string;
    title: string;
    body: string;
    status: NotificationDeliveryRow["status"];
  },
): Promise<void> {
  const { error } = await supabase.from("notification_deliveries").insert({
    user_id: row.user_id,
    channel: row.channel,
    type: row.type,
    title: row.title,
    body: row.body,
    data: row.data ?? {},
    status: row.status,
    provider_message_id: row.provider_message_id ?? null,
    error: row.error ?? null,
    attempts: row.attempts ?? 0,
  });
  if (error) console.error("[push] livraison non journalisée :", error.message);
}

/** Test-only : remet à zéro le cache de jeton. */
export function __resetFcmTokenCache(): void {
  cachedToken = null;
}
