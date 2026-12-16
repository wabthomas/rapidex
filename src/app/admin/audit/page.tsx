"use client";

import { useCallback, useEffect, useState } from "react";
import { ScrollText, Search, ChevronLeft, ChevronRight } from "lucide-react";
import { api, fmtDate, RequestError } from "@/lib/api-client";
import { LoadingBlock, Alert } from "@/components/ui";

interface AuditRow {
  id: number;
  actorId: string | null;
  actorRole: string | null;
  action: string;
  entityType: string | null;
  entityId: string | null;
  ip: string | null;
  data: Record<string, unknown>;
  createdAt: string;
}

export default function AdminAuditPage() {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);

  const load = useCallback(() => {
    setRows(null);
    api
      .get<{ rows: AuditRow[]; total: number }>(
        `/api/admin/audit?page=${page}&search=${encodeURIComponent(search)}`,
      )
      .then((r) => {
        setRows(r.rows);
        setTotal(r.total);
      })
      .catch((e) => setError(e instanceof RequestError ? e.message : "Chargement impossible"));
  }, [page, search]);

  useEffect(load, [load]);

  const pages = Math.max(1, Math.ceil(total / 50));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <ScrollText size={26} className="text-accent-600" />
          <div>
            <h1 className="text-2xl font-black text-slate-50">Journal d&apos;audit</h1>
            <p className="text-sm text-slate-400">{total} entrée(s) · actions sensibles tracées</p>
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(input);
            setPage(1);
          }}
          className="relative"
        >
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            className="input pl-9"
            placeholder="action, entité, rôle…"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        </form>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      {!rows ? (
        <LoadingBlock />
      ) : (
        <div className="card overflow-hidden">
          <ul className="divide-y divide-slate-800">
            {rows.map((a) => (
              <li key={a.id}>
                <button
                  onClick={() => setExpanded(expanded === a.id ? null : a.id)}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-800/60"
                >
                  <span
                    className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                      a.action.includes("failed") || a.action.includes("blocked")
                        ? "bg-red-100 text-red-300"
                        : a.action.includes("confirm") || a.action.includes("completed")
                          ? "bg-emerald-100 text-emerald-300"
                          : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {a.action}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs text-slate-400">
                    {a.entityType ?? "—"}
                    {a.entityId ? ` · ${a.entityId.slice(0, 12)}…` : ""}
                  </span>
                  <span className="shrink-0 text-[11px] text-slate-500">
                    {a.actorRole ?? "ANONYMOUS"} {a.ip ? `· ${a.ip}` : ""}
                  </span>
                  <span className="hidden shrink-0 text-[11px] text-slate-500 md:block">
                    {fmtDate(a.createdAt)}
                  </span>
                </button>
                {expanded === a.id && (
                  <pre className="overflow-x-auto bg-slate-950 px-4 py-3 text-[11px] leading-relaxed text-emerald-300">
                    {JSON.stringify(a.data, null, 2)}
                  </pre>
                )}
              </li>
            ))}
            {rows.length === 0 && (
              <li className="px-4 py-10 text-center text-sm text-slate-400">Aucune entrée.</li>
            )}
          </ul>
          <div className="flex items-center justify-between border-t border-slate-800 px-4 py-3 text-sm">
            <span className="text-slate-400">Page {page} / {pages}</span>
            <div className="flex gap-2">
              <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="btn-secondary px-3 py-1.5 text-xs">
                <ChevronLeft size={14} />
              </button>
              <button disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="btn-secondary px-3 py-1.5 text-xs">
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
