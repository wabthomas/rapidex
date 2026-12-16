"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck } from "lucide-react";
import { api, fmtDate } from "@/lib/api-client";
import { Alert, LoadingBlock } from "@/components/ui";

interface Notif {
  id: number;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown>;
  read: boolean;
  createdAt: string;
}

const ICONS: Record<string, string> = {
  order: "📦",
  payment: "💳",
  crypto: "🪙",
  blockchain: "🔗",
  refund: "↩️",
};

export default function NotificationsPage() {
  const [items, setItems] = useState<Notif[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .get<{ notifications: Notif[] }>("/api/notifications")
      .then((r) => setItems(r.notifications))
      .catch((e) => setError(e.message));
  }, []);

  useEffect(load, [load]);

  async function markAll() {
    await api.post("/api/notifications/read", { all: true });
    load();
  }

  async function markOne(id: number) {
    await api.post("/api/notifications/read", { ids: [id] });
    load();
  }

  if (error) return <Alert kind="error">{error}</Alert>;
  if (!items) return <LoadingBlock />;

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-black text-slate-50">Notifications</h1>
          <p className="text-sm text-slate-400">
            {items.filter((n) => !n.read).length} non lue(s)
          </p>
        </div>
        <button onClick={markAll} className="btn-secondary text-xs">
          <CheckCheck size={14} /> Tout marquer lu
        </button>
      </div>

      {items.length === 0 ? (
        <div className="card px-5 py-12 text-center text-sm text-slate-400">
          Aucune notification pour l&apos;instant.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {items.map((n) => {
            const ref = typeof n.data?.reference === "string" ? (n.data.reference as string) : null;
            const content = (
              <div
                className={`card flex items-start gap-3 p-4 ${n.read ? "opacity-70" : "border-l-4 border-l-accent-500"}`}
              >
                <span className="text-xl" aria-hidden>
                  {ICONS[n.type.split(".")[0]] ?? "🔔"}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold text-slate-50">{n.title}</p>
                  <p className="mt-0.5 text-sm text-slate-400">{n.body}</p>
                  <p className="mt-1 text-xs text-slate-500">{fmtDate(n.createdAt)}</p>
                </div>
                {!n.read && <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-orange-500/150" />}
              </div>
            );
            return (
              <li key={n.id}>
                {ref ? (
                  <Link
                    href={`/orders/${ref}`}
                    onClick={() => !n.read && markOne(n.id)}
                    className="block"
                  >
                    {content}
                  </Link>
                ) : (
                  content
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="flex items-center justify-center gap-2 text-xs text-slate-500">
        <Bell size={12} /> Les notifications email sont enregistrées pour l&apos;envoi (phase workers).
      </p>
    </div>
  );
}
