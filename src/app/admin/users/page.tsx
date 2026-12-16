"use client";

import { useCallback, useEffect, useState } from "react";
import { Users, Search } from "lucide-react";
import { api, fmtDate, RequestError } from "@/lib/api-client";
import { LoadingBlock, Alert, Spinner, Toast } from "@/components/ui";

interface UserRow {
  id: string;
  email: string;
  fullName: string | null;
  phone: string | null;
  country: string | null;
  status: string;
  kycStatus: string;
  createdAt: string;
}

export default function AdminUsersPage() {
  const [rows, setRows] = useState<UserRow[] | null>(null);
  const [search, setSearch] = useState("");
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setRows(null);
    api
      .get<{ rows: UserRow[] }>(`/api/admin/users?search=${encodeURIComponent(search)}`)
      .then((r) => setRows(r.rows))
      .catch((e) => setError(e instanceof RequestError ? e.message : "Chargement impossible"));
  }, [search]);

  useEffect(load, [load]);

  async function toggleStatus(u: UserRow) {
    setBusy(true);
    try {
      const next = u.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
      await api.post(`/api/admin/users/${u.id}/status`, { status: next });
      setToast(next === "SUSPENDED" ? "Compte suspendu" : "Compte réactivé");
      load();
    } catch (e) {
      setError(e instanceof RequestError ? e.message : "Mise à jour impossible");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      <Toast message={toast} onClose={() => setToast(null)} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Users size={26} className="text-accent-600" />
          <div>
            <h1 className="text-2xl font-black text-slate-50">Utilisateurs</h1>
            <p className="text-sm text-slate-400">Comptes clients de la plateforme.</p>
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(input);
          }}
          className="relative"
        >
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            className="input pl-9"
            placeholder="Email, nom, téléphone…"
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
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-800/60 text-xs uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="px-4 py-3">Client</th>
                  <th className="px-4 py-3">Téléphone</th>
                  <th className="px-4 py-3">Pays</th>
                  <th className="px-4 py-3">KYC</th>
                  <th className="px-4 py-3">Statut</th>
                  <th className="px-4 py-3">Inscrit le</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {rows.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-800/60">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-50">{u.fullName ?? "—"}</p>
                      <p className="text-xs text-slate-400">{u.email}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{u.phone ?? "—"}</td>
                    <td className="px-4 py-3 text-xs">{u.country ?? "—"}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs font-semibold ${
                          u.kycStatus === "APPROVED"
                            ? "text-emerald-600"
                            : u.kycStatus === "PENDING"
                              ? "text-orange-600"
                              : "text-slate-500"
                        }`}
                      >
                        {u.kycStatus}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs font-bold ${
                          u.status === "ACTIVE" ? "text-emerald-600" : "text-red-600"
                        }`}
                      >
                        {u.status}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-400">{fmtDate(u.createdAt)}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        disabled={busy}
                        onClick={() => toggleStatus(u)}
                        className={`px-2.5 py-1.5 text-[11px] font-bold ${
                          u.status === "ACTIVE"
                            ? "rounded-lg bg-red-500/15 text-red-300 hover:bg-red-100"
                            : "rounded-lg bg-emerald-500/15 text-emerald-300 hover:bg-emerald-100"
                        }`}
                      >
                        {u.status === "ACTIVE" ? "Suspendre" : "Réactiver"}
                      </button>
                    </td>
                  </tr>
                ))}
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                      Aucun utilisateur.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
