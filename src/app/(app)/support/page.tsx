"use client";

import { useState } from "react";
import Link from "next/link";
import { LifeBuoy, MessageSquare, Mail } from "lucide-react";
import { api, RequestError } from "@/lib/api-client";
import { Alert, Spinner, Toast } from "@/components/ui";

const FAQ = [
  {
    q: "Combien de temps prend la vérification ?",
    a: "Dès réception de votre justificatif, notre équipe vérifie le document puis confirme la réception réelle des fonds sur notre compte Mobile Money. Comptez généralement quelques minutes aux heures ouvrables.",
  },
  {
    q: "Pourquoi mon paiement est rejeté ?",
    a: "Montant incohérent, référence déjà utilisée, capture suspecte ou fonds non reçus : le motif exact est toujours affiché dans l'historique de votre commande, avec la possibilité de contester.",
  },
  {
    q: "Puis-je modifier mon adresse wallet après commande ?",
    a: "Non — l'adresse est confirmée puis verrouillée pour éviter toute erreur. Une commande déjà validée ne peut plus être modifiée silencieusement.",
  },
  {
    q: "Comment suivre mon transfert crypto ?",
    a: "La page de commande affiche le TXID, le lien vers l'explorateur blockchain et le nombre de confirmations. La commande passe automatiquement en Terminée quand le seuil est atteint.",
  },
];

export default function SupportPage() {
  const [form, setForm] = useState({ orderReference: "", subject: "", message: "" });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(0);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      // Une réclamation est un litige si elle cible une commande ;
      // sinon, un message de support (journalisé en audit + notification).
      if (form.orderReference.trim()) {
        await api.post(`/api/orders/${form.orderReference.trim().toUpperCase()}/dispute`, {
          reason: form.subject.slice(0, 120) || "Réclamation support",
          description: form.message,
        });
      } else {
        await api.post("/api/notifications/read", { all: false, ids: [] }).catch(() => undefined);
        // Message générique : enregistré via audit par l'API de litige sans commande indisponible
        await api.post("/api/support/message", form);
      }
      setToast("Votre demande a été transmise — réponse par email");
      setForm({ orderReference: "", subject: "", message: "" });
    } catch (err) {
      setError(err instanceof RequestError ? err.message : "Envoi impossible");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Toast message={toast} onClose={() => setToast(null)} />
      <div className="flex items-center gap-3">
        <LifeBuoy size={26} className="text-accent-600" />
        <div>
          <h1 className="text-2xl font-black text-slate-50">Assistance &amp; réclamations</h1>
          <p className="text-sm text-slate-400">Nous répondons sous 24 h ouvrables.</p>
        </div>
      </div>

      {error && <Alert kind="error">{error}</Alert>}

      {/* FAQ */}
      <section className="card overflow-hidden">
        <div className="border-b border-slate-800 px-5 py-4 font-bold text-slate-50">
          Questions fréquentes
        </div>
        <ul>
          {FAQ.map((f, i) => (
            <li key={i} className="border-b border-slate-800 last:border-0">
              <button
                onClick={() => setOpen(open === i ? null : i)}
                className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left text-sm font-medium text-slate-300 hover:bg-slate-800/60"
              >
                {f.q}
                <span className="text-slate-500">{open === i ? "−" : "+"}</span>
              </button>
              {open === i && (
                <p className="px-5 pb-4 text-sm leading-relaxed text-slate-400">{f.a}</p>
              )}
            </li>
          ))}
        </ul>
      </section>

      {/* Formulaire */}
      <form onSubmit={submit} className="card space-y-4 p-5">
        <h2 className="flex items-center gap-2 font-bold text-slate-50">
          <MessageSquare size={16} /> Envoyer une réclamation
        </h2>
        <div>
          <label className="label" htmlFor="ref">Référence de commande (optionnel)</label>
          <input
            id="ref"
            className="input font-mono"
            placeholder="MGX-… (pour ouvrir un litige)"
            value={form.orderReference}
            onChange={(e) => setForm({ ...form, orderReference: e.target.value })}
          />
          {form.orderReference.trim() && (
            <p className="mt-1 text-xs text-orange-600">
              Une commande renseignée ouvre officiellement un litige suivi.
            </p>
          )}
        </div>
        <div>
          <label className="label" htmlFor="subject">Sujet</label>
          <input
            id="subject"
            required
            className="input"
            placeholder="Paiement non reçu, question sur une commande…"
            value={form.subject}
            onChange={(e) => setForm({ ...form, subject: e.target.value })}
          />
        </div>
        <div>
          <label className="label" htmlFor="msg">Message</label>
          <textarea
            id="msg"
            required
            minLength={10}
            rows={5}
            className="input"
            placeholder="Décrivez votre problème avec les détails (dates, montants, références)…"
            value={form.message}
            onChange={(e) => setForm({ ...form, message: e.target.value })}
          />
        </div>
        <button type="submit" disabled={loading} className="btn-primary w-full">
          {loading && <Spinner className="h-4 w-4 text-white" />}
          Envoyer
        </button>
      </form>

      <div className="card flex items-center justify-between p-4 text-sm">
        <span className="flex items-center gap-2 text-slate-400">
          <Mail size={16} /> support@mg-exchange.example
        </span>
        <Link href="/transactions" className="font-medium text-accent-600 hover:underline">
          Voir mes commandes →
        </Link>
      </div>
    </div>
  );
}
