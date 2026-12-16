"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, Printer } from "lucide-react";
import { api, RequestError } from "@/lib/api-client";
import { Spinner } from "@/components/ui";
import {
  OrderInvoice,
  type InvoiceCustomer,
  type OrderInvoiceDetail,
} from "@/components/order-invoice";

interface MeResponse {
  user: InvoiceCustomer;
}

/**
 * Facture A4 imprimable d'une commande (aperçu écran + impression / PDF).
 * Route volontairement hors du layout applicatif : document autonome, sans
 * barre latérale ni navigation, pour une sortie papier propre.
 */
export default function OrderInvoicePage() {
  const { reference } = useParams<{ reference: string }>();
  const [detail, setDetail] = useState<OrderInvoiceDetail | null>(null);
  const [customer, setCustomer] = useState<InvoiceCustomer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    document.body.classList.add("invoice-mode");
    return () => document.body.classList.remove("invoice-mode");
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    Promise.all([
      api.get<OrderInvoiceDetail>(`/api/orders/${reference}`),
      api.get<MeResponse>("/api/me").catch(() => null),
    ])
      .then(([d, m]) => {
        if (cancelled) return;
        setDetail(d);
        setCustomer(m?.user ?? null);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof RequestError ? e.message : "Facture introuvable");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reference]);

  return (
    <div className="invoice-page min-h-screen bg-slate-100 px-3 py-5 text-slate-900 sm:px-6 sm:py-9">
      {/* Barre d'outils — masquée à l'impression */}
      <div className="mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-between gap-2 print:hidden">
        <Link
          href={`/orders/${reference}`}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50"
        >
          <ArrowLeft size={16} aria-hidden /> Retour à la commande
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-navy-800"
        >
          <Printer size={16} aria-hidden /> Imprimer / Enregistrer en PDF
        </button>
      </div>

      {loading && !detail && (
        <div className="invoice-sheet flex min-h-[55vh] items-center justify-center">
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Spinner className="h-4 w-4 text-accent-600" /> Préparation de la facture…
          </p>
        </div>
      )}

      {error && !loading && (
        <div className="invoice-sheet">
          <p className="text-lg font-bold text-slate-900">Facture indisponible</p>
          <p className="mt-2 text-sm text-slate-600">{error}</p>
          <Link
            href={`/orders/${reference}`}
            className="mt-4 inline-block text-sm font-semibold text-accent-600 hover:underline"
          >
            Retour à la commande
          </Link>
        </div>
      )}

      {detail && <OrderInvoice detail={detail} customer={customer} />}
    </div>
  );
}
