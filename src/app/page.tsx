import Link from "next/link";
import { Logo } from "@/components/ui";

const STEPS = [
  { n: "1", t: "Créez votre commande", d: "Choisissez la cryptomonnaie, le réseau et le montant. Récapitulatif clair avant validation." },
  { n: "2", t: "Payez par Mobile Money", d: "Instructions précises : numéro bénéficiaire, montant exact, délai. Copiez d'un clic." },
  { n: "3", t: "Déposez votre preuve", d: "Référence de la transaction et capture du transfert. Déclaration officielle." },
  { n: "4", t: "Vérification rigoureuse", d: "Notre équipe contrôle documentaire ET réception réelle des fonds. Jamais une simple capture." },
  { n: "5", t: "Recevez vos crypto", d: "Transfert sur votre portefeuille, suivi des confirmations blockchain, reçu final." },
];

const FEATURES = [
  { t: "Vérification en deux niveaux", d: "Analyse du justificatif puis confirmation financière réelle sur notre compte Mobile Money avant tout envoi." },
  { t: "Traçabilité totale", d: "Chaque changement de statut est historisé : qui, quand, pourquoi. Votre commande est auditable de bout en bout." },
  { t: "Protection anti-fraude", d: "Détection de captures réutilisées, références de paiement uniques, adresses de portefeuille validées par réseau." },
  { t: "Confirmations blockchain", d: "Suivi en temps réel des confirmations réseau jusqu'à la clôture automatique de votre commande." },
];

export default function HomePage() {
  return (
    <div className="min-h-screen bg-white">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-slate-100 bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Logo />
          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
            <a href="#fonctionnement" className="hover:text-navy-800">Fonctionnement</a>
            <a href="#securite" className="hover:text-navy-800">Sécurité</a>
            <a href="#tarifs" className="hover:text-navy-800">Tarifs</a>
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/login" className="btn-secondary">Connexion</Link>
            <Link href="/register" className="btn-primary">Ouvrir un compte</Link>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="relative overflow-hidden bg-navy-900 text-white">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(6,182,212,0.25),transparent_55%)]" />
        <div className="relative mx-auto max-w-6xl px-4 py-20 md:py-28">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-accent-500/40 bg-accent-500/10 px-3 py-1 text-xs font-semibold text-accent-400">
            Change Crypto ↔ Mobile Money · Afrique
          </p>
          <h1 className="max-w-3xl text-4xl font-black leading-tight tracking-tight md:text-6xl">
            Achetez des cryptomonnaies,
            <span className="text-accent-400"> payez par Mobile Money.</span>
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-slate-300">
            MG-Exchange est une plateforme de change professionnelle : demandes suivies,
            paiements vérifiés par une équipe réelle, transferts blockchain traçables
            jusqu&apos;aux confirmations.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/register" className="btn-accent px-6 py-3 text-base">
              Commencer maintenant
            </Link>
            <Link href="#fonctionnement" className="btn-secondary border-white/20 bg-white/5 px-6 py-3 text-base text-white hover:bg-white/10">
              Comment ça marche
            </Link>
          </div>
          <dl className="mt-14 grid max-w-3xl grid-cols-2 gap-6 md:grid-cols-4">
            {[
              ["2", "niveaux de vérification"],
              ["13", "statuts suivis"],
              ["6", "réseaux supportés"],
              ["100%", "preuves conservées"],
            ].map(([v, l]) => (
              <div key={l}>
                <dt className="text-3xl font-black text-accent-400">{v}</dt>
                <dd className="mt-1 text-xs text-slate-400">{l}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Fonctionnement */}
      <section id="fonctionnement" className="mx-auto max-w-6xl px-4 py-16 md:py-24">
        <h2 className="text-center text-3xl font-black text-navy-900 md:text-4xl">
          Un parcours simple, transparent et sécurisé
        </h2>
        <p className="mx-auto mt-3 max-w-2xl text-center text-slate-600">
          De la création de la commande au reçu final, chaque étape est visible dans votre espace.
        </p>
        <ol className="mt-12 grid gap-5 md:grid-cols-5">
          {STEPS.map((s) => (
            <li key={s.n} className="card p-5">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-navy-800 text-sm font-black text-accent-400">
                {s.n}
              </span>
              <h3 className="mt-3 text-sm font-bold text-navy-900">{s.t}</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{s.d}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Sécurité */}
      <section id="securite" className="bg-navy-950 py-16 text-white md:py-24">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="text-3xl font-black md:text-4xl">La sécurité n&apos;est pas une option</h2>
          <p className="mt-3 max-w-2xl text-slate-400">
            Une capture d&apos;écran n&apos;est jamais une confirmation de paiement.
            Aucun transfert crypto n&apos;est émis sans validation financière préalable tracée.
          </p>
          <div className="mt-10 grid gap-5 md:grid-cols-2">
            {FEATURES.map((f) => (
              <div key={f.t} className="rounded-2xl border border-white/10 bg-white/5 p-6">
                <div className="mb-3 h-2 w-10 rounded bg-accent-500" aria-hidden />
                <h3 className="font-bold text-accent-400">{f.t}</h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">{f.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Tarifs */}
      <section id="tarifs" className="mx-auto max-w-6xl px-4 py-16 md:py-24">
        <h2 className="text-center text-3xl font-black text-navy-900 md:text-4xl">Tarification claire</h2>
        <div className="mx-auto mt-10 grid max-w-3xl gap-5 md:grid-cols-2">
          <div className="card p-8">
            <h3 className="text-lg font-bold text-navy-900">Frais de service</h3>
            <p className="mt-3 text-5xl font-black text-accent-600">1,5<span className="text-2xl">%</span></p>
            <p className="mt-2 text-sm text-slate-600">
              Affichés dans le récapitulatif avant validation — aucun frais caché.
              Plancher de 500 RWF.
            </p>
          </div>
          <div className="card p-8">
            <h3 className="text-lg font-bold text-navy-900">Ce qui est inclus</h3>
            <ul className="mt-4 space-y-2 text-sm text-slate-700">
              <li>✓ Taux de change affiché en temps réel</li>
              <li>✓ Vérification humaine des paiements</li>
              <li>✓ Transfert réseau inclus</li>
              <li>✓ Suivi des confirmations &amp; reçu final</li>
              <li>✓ Support et procédure de litige</li>
            </ul>
          </div>
        </div>
      </section>

      {/* CTA final */}
      <section className="bg-navy-800 py-14 text-center text-white">
        <h2 className="text-2xl font-black md:text-3xl">Prêt à acheter vos premières cryptomonnaies ?</h2>
        <Link href="/register" className="btn-accent mt-6 inline-flex px-8 py-3 text-base">
          Créer mon compte
        </Link>
      </section>

      <footer className="border-t border-slate-200 py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 text-xs text-slate-500 md:flex-row">
          <Logo />
          <p>© {new Date().getFullYear()} MG-Exchange — Plateforme de change Crypto &amp; Mobile Money.</p>
          <p>Environnement de démonstration · données fictives marquées DEMO</p>
        </div>
      </footer>
    </div>
  );
}
