"use client";

import { STATUS_COLORS, STATUS_LABELS, type OrderStatus } from "@/lib/domain/status";

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(" ");
}

export function StatusBadge({ status, className }: { status: OrderStatus | string; className?: string }) {
  const s = status as OrderStatus;
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
        STATUS_COLORS[s] ?? "bg-slate-100 text-slate-700",
        className,
      )}
    >
      {STATUS_LABELS[s] ?? status}
    </span>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cn("h-5 w-5 animate-spin text-accent-600", className)} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
    </svg>
  );
}

export function LoadingBlock({ label = "Chargement…" }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-14 text-slate-500">
      <Spinner />
      <span className="text-sm">{label}</span>
    </div>
  );
}

export function Alert({
  kind = "info",
  children,
}: {
  kind?: "info" | "success" | "warning" | "error";
  children: React.ReactNode;
}) {
  const styles = {
    info: "border-cyan-200 bg-cyan-50 text-cyan-900",
    success: "border-emerald-200 bg-emerald-50 text-emerald-900",
    warning: "border-orange-200 bg-orange-50 text-orange-900",
    error: "border-red-200 bg-red-50 text-red-900",
  };
  return (
    <div className={cn("rounded-xl border px-4 py-3 text-sm", styles[kind])} role="alert">
      {children}
    </div>
  );
}

/** Toast minimal (état local des pages). */
export function Toast({
  message,
  kind = "success",
  onClose,
}: {
  message: string | null;
  kind?: "success" | "error";
  onClose?: () => void;
}) {
  if (!message) return null;
  return (
    <div
      className={cn(
        "fixed bottom-24 left-1/2 z-50 flex max-w-[90vw] -translate-x-1/2 items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium shadow-lg md:bottom-8",
        kind === "success" ? "bg-emerald-600 text-white" : "bg-red-600 text-white",
      )}
      role="status"
    >
      <span className="truncate">{message}</span>
      {onClose && (
        <button onClick={onClose} className="ml-2 opacity-80 hover:opacity-100" aria-label="Fermer">
          ✕
        </button>
      )}
    </div>
  );
}

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 font-bold tracking-tight">
      <span
        className={cn(
          "flex h-8 w-8 items-center justify-center rounded-lg text-sm font-black",
          light ? "bg-accent-500 text-navy-950" : "bg-navy-800 text-accent-400",
        )}
        aria-hidden
      >
        MG
      </span>
      <span className={cn("text-lg", light ? "text-white" : "text-navy-900")}>
        MG<span className="text-accent-600">-Exchange</span>
      </span>
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "default" | "success" | "warning" | "danger" | "accent";
}) {
  const tones = {
    default: "border-slate-200",
    success: "border-emerald-200 bg-emerald-50/50",
    warning: "border-orange-200 bg-orange-50/50",
    danger: "border-red-200 bg-red-50/50",
    accent: "border-cyan-200 bg-cyan-50/50",
  };
  return (
    <div className={cn("card p-4", tones[tone])}>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-bold text-navy-900">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
