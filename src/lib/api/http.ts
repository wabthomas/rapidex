import { ZodError } from "zod";
import { AppError, fromPostgresError } from "@/lib/services/errors";

/** Réponse JSON normalisée : { ok: true, data } | { ok: false, error } */
export function json(data: unknown, status = 200): Response {
  return Response.json({ ok: true, data }, { status });
}

export function jsonError(err: unknown): Response {
  if (err instanceof ZodError) {
    return Response.json(
      {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message: "Données invalides",
          details: err.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
        },
      },
      { status: 400 },
    );
  }
  const mapped = err instanceof AppError ? err : fromPostgresError(err);
  if (mapped) {
    return Response.json(
      { ok: false, error: { code: mapped.code, message: mapped.message, details: mapped.details } },
      { status: mapped.status },
    );
  }
  console.error("[api] erreur non gérée :", err);
  return Response.json(
    { ok: false, error: { code: "SERVER_ERROR", message: "Erreur interne du serveur" } },
    { status: 500 },
  );
}

/** Enveloppe un handler : les erreurs deviennent des réponses JSON propres. */
export async function apiHandler(fn: () => Promise<unknown>): Promise<Response> {
  try {
    const data = await fn();
    return json(data ?? { success: true });
  } catch (err) {
    return jsonError(err);
  }
}

/** Lit le JSON du corps de requête. */
export async function readJson<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new AppError(400, "BAD_REQUEST", "Corps JSON invalide");
  }
}
