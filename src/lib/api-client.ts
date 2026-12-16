"use client";

/**
 * Client HTTP de l'API — erreurs normalisées, 2FA admin (en-tête x-totp).
 */

export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

export class RequestError extends Error {
  code: string;
  status: number;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let totpCode: string | null = null;

/** Mémorise le code TOTP pour les mutations admin de la session. */
export function setTotpCode(code: string | null) {
  totpCode = code && /^\d{6}$/.test(code) ? code : null;
  if (totpCode) sessionStorage.setItem("mgx_totp", totpCode);
  else sessionStorage.removeItem("mgx_totp");
}

export function getTotpCode(): string | null {
  if (totpCode) return totpCode;
  try {
    const s = sessionStorage.getItem("mgx_totp");
    if (s && /^\d{6}$/.test(s)) totpCode = s;
  } catch {
    /* ignore */
  }
  return totpCode;
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const isForm = body instanceof FormData;
  if (body !== undefined && !isForm) headers["Content-Type"] = "application/json";
  const code = getTotpCode();
  if (code) headers["x-totp"] = code;

  const res = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : isForm ? (body as FormData) : JSON.stringify(body),
  });

  const isCsv = res.headers.get("content-type")?.includes("text/csv");
  if (isCsv) return (await res.text()) as T;

  let payload: { ok: boolean; data?: T; error?: ApiError } | null = null;
  try {
    payload = await res.json();
  } catch {
    /* corps non JSON */
  }

  if (!res.ok || !payload?.ok) {
    const err = payload?.error ?? { code: "NETWORK", message: `Erreur ${res.status}` };
    if (res.status === 403 && /TOTP/i.test(err.message) && typeof window !== "undefined") {
      setTotpCode(null);
      window.dispatchEvent(new CustomEvent("mgx:totp-required", { detail: err.message }));
    }
    throw new RequestError(res.status, err.code, err.message, err.details);
  }
  return payload.data as T;
}

export const api = {
  get: <T,>(url: string) => request<T>("GET", url),
  post: <T,>(url: string, body?: unknown) => request<T>("POST", url, body ?? {}),
  patch: <T,>(url: string, body?: unknown) => request<T>("PATCH", url, body ?? {}),
  put: <T,>(url: string, body?: unknown) => request<T>("PUT", url, body ?? {}),
  delete: <T,>(url: string) => request<T>("DELETE", url),
  form: <T,>(url: string, form: FormData) => request<T>("POST", url, form),
};

/** Formate un montant fiat (2 décimales, séparateur espace). */
export function fmtFiat(amount: string | number, currency: string): string {
  const n = typeof amount === "string" ? Number(amount) : amount;
  return (
    new Intl.NumberFormat("fr-FR", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(n) + " " + currency
  );
}

export function fmtCrypto(amount: string | number, symbol?: string): string {
  const n = typeof amount === "string" ? Number(amount) : amount;
  const s = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 8 }).format(n);
  return symbol ? `${s} ${symbol}` : s;
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Africa/Kigali",
  }).format(new Date(iso));
}
