"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Menu,
  Phone,
  Mail,
  MapPin,
  MessageCircle,
  ShieldCheck,
  X,
  Zap,
} from "lucide-react";

/* Icônes sociales (brand retirées de lucide) en SVG inline */
function SocialX() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden>
      <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.45-6.231zm-1.161 17.52h1.833L7.084 4.126H5.117l11.966 15.644z" />
    </svg>
  );
}
function SocialFacebook() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden>
      <path d="M13.5 21v-8h2.7l.4-3.1h-3.1V7.9c0-.9.25-1.5 1.55-1.5H16.7V3.6c-.3-.04-1.3-.13-2.47-.13-2.45 0-4.13 1.5-4.13 4.24V9.9H7.4V13h2.7v8h3.4z" />
    </svg>
  );
}
function SocialInstagram() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="17.3" cy="6.7" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}
function SocialYoutube() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden>
      <path d="M21.6 7.2a2.5 2.5 0 0 0-1.76-1.77C18.26 5 12 5 12 5s-6.26 0-7.84.43A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.76 1.77C5.74 19 12 19 12 19s6.26 0 7.84-.43a2.5 2.5 0 0 0 1.76-1.77A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8zM10 15V9l5.2 3L10 15z" />
    </svg>
  );
}
import { Logo } from "@/components/ui";
import { CryptoIcon } from "@/components/crypto-icon";
import { Reveal } from "@/components/landing/reveal";
import { api, fmtCrypto, fmtFiat } from "@/lib/api-client";

/* ------------------------------------------------------------------ */
/* Données statiques (contenus réels du MVP)                           */
/* ------------------------------------------------------------------ */

const NAV = [
  { href: "#fonctionnement", label: "Fonctionnement" },
  { href: "#securite", label: "Sécurité" },
  { href: "#tarifs", label: "Tarifs" },
];

const STEPS = [
  { n: "01", t: "Créez votre commande", d: "Choisissez la cryptomonnaie, le réseau et le montant. Récapitulatif clair avant validation." },
  { n: "02", t: "Payez par Mobile Money", d: "MTN MoMo ou Airtel Money — ou paiement push PawaPay validé depuis votre téléphone." },
  { n: "03", t: "Vérification rigoureuse", d: "Notre équipe contrôle le justificatif ET la réception réelle des fonds. Jamais une simple capture." },
  { n: "04", t: "Recevez vos crypto", d: "Transfert sur votre portefeuille, suivi des confirmations blockchain, reçu final." },
];

const FEATURES = [
  { icon: ShieldCheck, t: "Vérification en deux niveaux", d: "Analyse du justificatif puis confirmation financière réelle avant tout envoi de crypto." },
  { icon: Zap, t: "Traçabilité totale", d: "Chaque changement de statut est historisé : qui, quand, pourquoi. Commande auditable de bout en bout." },
  { icon: Check, t: "Anti-fraude", d: "Références de paiement uniques, détection de captures réutilisées, adresses validées par réseau." },
  { icon: MessageCircle, t: "Support suivi", d: "Chat d'orientation immédiat, tickets tracés, litiges traités avec procédure formalisée." },
];

const PAYMENT_MARQUEE = ["MTN Mobile Money", "Airtel Money", "PawaPay push", "Vérification humaine"];

const CRYPTO_FALLBACK = [
  { symbol: "BTC", name: "Bitcoin" },
  { symbol: "ETH", name: "Ethereum" },
  { symbol: "USDT", name: "Tether USD" },
  { symbol: "USDC", name: "USD Coin" },
  { symbol: "SOL", name: "Solana" },
  { symbol: "TRX", name: "TRON" },
];

const HERO_WORDS =
  "Achetez et vendez vos cryptomonnaies en RWF, simplement.".split(" ");

/* ------------------------------------------------------------------ */
/* Compteur animé                                                      */
/* ------------------------------------------------------------------ */

function Counter({ to, suffix = "" }: { to: number; suffix?: string }) {
  const [value, setValue] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);
  const done = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setValue(to);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting || done.current) return;
        done.current = true;
        const start = performance.now();
        const tick = (now: number) => {
          const p = Math.min((now - start) / 1200, 1);
          const eased = 1 - Math.pow(1 - p, 3);
          setValue(Math.round(to * eased));
          if (p < 1) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
        io.disconnect();
      },
      { threshold: 0.4 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [to]);

  return (
    <span ref={ref}>
      {value}
      {suffix}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Page d'accueil                                                      */
/* ------------------------------------------------------------------ */

interface MarketTick {
  symbol: string;
  name: string;
  rate: string;
  fiatCurrency: string;
}

export default function HomePage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [markets, setMarkets] = useState<MarketTick[] | null>(null);

  // Ticker live (public) — repli silencieux si indisponible
  useEffect(() => {
    let alive = true;
    const load = () => {
      api
        .get<{ markets?: MarketTick[] }>("/api/catalog")
        .then((d) => {
          if (alive && Array.isArray(d.markets) && d.markets.length > 0) {
            setMarkets(d.markets);
          }
        })
        .catch(() => undefined);
    };
    load();
    const t = setInterval(load, 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const btc = markets?.find((m) => m.symbol === "BTC") ?? null;
  const payRwf = "50000";
  const receiveBtc = btc ? Number(payRwf) / Number(btc.rate) : null;

  function openChat() {
    window.dispatchEvent(new Event("mgx:open-chat"));
  }

  return (
    <div className="min-h-screen bg-navy-950 text-white">
      {/* ============ Header collant ============ */}
      <header className="sticky top-0 z-40 border-b border-white/5 bg-navy-950/85 backdrop-blur-lg">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4">
          <Link href="/" aria-label="MG-Exchange — accueil">
            <Logo />
          </Link>
          <nav className="hidden items-center gap-7 text-sm font-medium text-slate-400 md:flex">
            {NAV.map((n) => (
              <a key={n.href} href={n.href} className="transition hover:text-slate-100">
                {n.label}
              </a>
            ))}
            <button type="button" onClick={openChat} className="transition hover:text-slate-100">
              Support
            </button>
            <Link href="/markets" className="transition hover:text-slate-100">
              Marchés
            </Link>
          </nav>
          <div className="hidden items-center gap-2 md:flex">
            <Link href="/login" className="btn-secondary">
              Connexion
            </Link>
            <Link href="/register" className="btn-primary">
              Ouvrir un compte
            </Link>
          </div>
          <button
            type="button"
            className="rounded-lg p-2 text-slate-300 md:hidden"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? "Fermer le menu" : "Ouvrir le menu"}
          >
            {menuOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
        {/* Menu mobile */}
        {menuOpen && (
          <div className="border-t border-white/5 bg-navy-950 px-4 py-4 md:hidden mgx-bounce-in">
            <nav className="flex flex-col gap-1 text-sm font-medium">
              {NAV.map((n) => (
                <a
                  key={n.href}
                  href={n.href}
                  onClick={() => setMenuOpen(false)}
                  className="rounded-lg px-3 py-2.5 text-slate-300 hover:bg-white/5"
                >
                  {n.label}
                </a>
              ))}
              <Link
                href="/markets"
                onClick={() => setMenuOpen(false)}
                className="rounded-lg px-3 py-2.5 text-slate-300 hover:bg-white/5"
              >
                Marchés
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  openChat();
                }}
                className="rounded-lg px-3 py-2.5 text-left text-slate-300 hover:bg-white/5"
              >
                Support
              </button>
            </nav>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Link href="/login" className="btn-secondary justify-center">
                Connexion
              </Link>
              <Link href="/register" className="btn-primary justify-center">
                Ouvrir un compte
              </Link>
            </div>
          </div>
        )}
      </header>

      {/* ============ Hero ============ */}
      <section className="relative overflow-hidden">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgba(34,211,238,0.16),transparent_55%),radial-gradient(ellipse_at_bottom_left,rgba(167,139,250,0.10),transparent_50%)]" />
        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 py-16 md:py-24 lg:grid-cols-2">
          <div>
            <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-accent-500/40 bg-accent-500/10 px-3.5 py-1.5 text-xs font-semibold text-accent-400">
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent-400 opacity-75" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-accent-500" />
              </span>
              Change Crypto ↔ Mobile Money · Rwanda
            </p>
            <h1 className="text-4xl font-black leading-[1.12] tracking-tight md:text-6xl">
              {HERO_WORDS.map((w, i) => (
                <span
                  key={`${w}-${i}`}
                  className={i >= 5 && i <= 6 ? "mgx-word text-accent-400" : "mgx-word"}
                  style={{ animationDelay: `${i * 80}ms` }}
                >
                  {w}
                  {i < HERO_WORDS.length - 1 ? "\u00A0" : ""}
                </span>
              ))}
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-slate-400">
              BTC, ETH, USDT et plus — payez par <strong className="text-slate-200">MTN MoMo</strong> ou{" "}
              <strong className="text-slate-200">Airtel Money</strong>. Paiement vérifié par une équipe
              réelle, transferts traçables jusqu&apos;aux confirmations blockchain.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/register" className="btn-primary px-6 py-3 text-base">
                Commencer maintenant <ArrowRight size={18} />
              </Link>
              <a href="#fonctionnement" className="btn-secondary px-6 py-3 text-base">
                Comment ça marche
              </a>
            </div>
            <dl className="mt-12 grid max-w-lg grid-cols-2 gap-6 sm:grid-cols-4">
              {[
                { to: 2, suffix: "", l: "niveaux de vérification" },
                { to: 13, suffix: "", l: "statuts suivis" },
                { to: 6, suffix: "", l: "réseaux supportés" },
                { to: 100, suffix: "%", l: "preuves conservées" },
              ].map((s) => (
                <div key={s.l}>
                  <dt className="text-3xl font-black text-accent-400">
                    <Counter to={s.to} suffix={s.suffix} />
                  </dt>
                  <dd className="mt-1 text-xs leading-snug text-slate-500">{s.l}</dd>
                </div>
              ))}
            </dl>
          </div>

          {/* Globe + cartes flottantes + orbite */}
          <div className="relative mx-auto w-full max-w-xl">
            <div className="relative aspect-square">
              {/* Points en orbite */}
              <span
                className="absolute left-1/2 top-1/2 h-3 w-3 rounded-full bg-accent-400 mgx-orbit"
                style={{ ["--orbit-r" as string]: "44%", animationDuration: "14s" }}
                aria-hidden
              />
              <span
                className="absolute left-1/2 top-1/2 h-2.5 w-2.5 rounded-full bg-violet-400 mgx-orbit"
                style={{ ["--orbit-r" as string]: "48%", animationDuration: "22s", animationDirection: "reverse" }}
                aria-hidden
              />
              <span
                className="absolute left-1/2 top-1/2 h-2 w-2 rounded-full bg-amber-400 mgx-orbit"
                style={{ ["--orbit-r" as string]: "40%", animationDuration: "18s" }}
                aria-hidden
              />
              <img
                src="/images/landing/hero-globe.png"
                alt=""
                className="absolute inset-0 h-full w-full object-contain opacity-95"
                width={640}
                height={640}
              />

              {/* Cartes de transaction flottantes */}
              <div className="absolute left-0 top-6 rounded-2xl border border-slate-700/70 bg-slate-900/90 px-3.5 py-2.5 shadow-xl shadow-black/40 mgx-float backdrop-blur">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500/15 text-xs font-black text-emerald-400">
                    ✓
                  </span>
                  <div>
                    <p className="text-[11px] font-bold text-slate-100">85 000 RWF vérifiés</p>
                    <p className="text-[10px] text-emerald-400">Reçu avec succès</p>
                  </div>
                </div>
              </div>

              <div
                className="absolute right-0 top-1/3 rounded-2xl border border-slate-700/70 bg-slate-900/90 px-3.5 py-2.5 shadow-xl shadow-black/40 mgx-float backdrop-blur"
                style={{ animationDelay: "1.4s" }}
              >
                <div className="flex items-center gap-2.5">
                  <CryptoIcon symbol="BTC" size={30} />
                  <div>
                    <p className="text-[11px] font-bold text-slate-100">0,0012 BTC</p>
                    <p className="text-[10px] text-accent-400">Envoyé au portefeuille</p>
                  </div>
                </div>
              </div>

              <div
                className="absolute bottom-8 left-1/4 rounded-2xl border border-slate-700/70 bg-slate-900/90 px-3.5 py-2.5 shadow-xl shadow-black/40 mgx-float backdrop-blur"
                style={{ animationDelay: "0.7s" }}
              >
                <div className="flex items-center gap-2.5">
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-500/15 text-[10px] font-black text-accent-400">
                    MoMo
                  </span>
                  <div>
                    <p className="text-[11px] font-bold text-slate-100">Airtel Money</p>
                    <p className="text-[10px] text-slate-400">Paiement reçu · +250…</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ============ Ticker live ============ */}
        {markets && markets.length > 0 && (
          <div className="relative border-y border-white/5 bg-slate-900/60">
            <div className="mgx-marquee overflow-hidden py-3">
              <div className="mgx-marquee-track" style={{ ["--mgx-marquee-duration" as string]: "40s" }}>
                {[...markets, ...markets].map((m, i) => (
                  <span
                    key={`${m.symbol}-${i}`}
                    className="flex items-center gap-2 whitespace-nowrap px-6 text-sm"
                  >
                    <CryptoIcon symbol={m.symbol} size={22} />
                    <span className="font-bold text-slate-200">{m.symbol}</span>
                    <span className="font-mono tabular-nums text-slate-400">
                      {fmtFiat(m.rate, m.fiatCurrency)}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* ============ Marquee paiements + cryptos ============ */}
      <section className="overflow-hidden border-b border-white/5 bg-navy-900/60 py-5">
        <div className="mgx-marquee overflow-hidden">
          <div className="mgx-marquee-track" style={{ ["--mgx-marquee-duration" as string]: "30s" }}>
            {[...PAYMENT_MARQUEE, ...PAYMENT_MARQUEE, ...PAYMENT_MARQUEE, ...PAYMENT_MARQUEE].map(
              (p, i) => (
                <span
                  key={`${p}-${i}`}
                  className="mx-6 whitespace-nowrap text-sm font-bold uppercase tracking-wide text-slate-500"
                >
                  {p} <span className="text-accent-500">•</span>
                </span>
              ),
            )}
          </div>
        </div>
        <div className="mgx-marquee mt-3 overflow-hidden">
          <div
            className="mgx-marquee-track"
            style={{ ["--mgx-marquee-duration" as string]: "36s", animationDirection: "reverse" }}
          >
            {[...CRYPTO_FALLBACK, ...CRYPTO_FALLBACK, ...CRYPTO_FALLBACK, ...CRYPTO_FALLBACK].map(
              (c, i) => (
                <span
                  key={`${c.symbol}-${i}`}
                  className="mx-5 flex items-center gap-2 whitespace-nowrap text-sm font-bold text-slate-300"
                >
                  <CryptoIcon symbol={c.symbol} size={24} />
                  {c.symbol}
                  <span className="font-normal text-slate-500">{c.name}</span>
                </span>
              ),
            )}
          </div>
        </div>
      </section>

      {/* ============ Conversion mockup ============ */}
      <section className="mx-auto max-w-6xl px-4 py-16 md:py-24">
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <Reveal>
            <p className="text-xs font-bold uppercase tracking-widest text-accent-400">
              Simple · Rapide · Sécurisé
            </p>
            <h2 className="mt-3 text-3xl font-black md:text-4xl">
              Vous payez en RWF, vos crypto arrivent
            </h2>
            <p className="mt-4 max-w-lg text-slate-400">
              Le taux est synchronisé en continu avec le marché. Vous voyez exactement ce que vous
              recevez avant de valider — zéro frais caché, récapitulatif avant paiement.
            </p>
            <ul className="mt-6 space-y-2.5 text-sm text-slate-300">
              {[
                "Taux de change affiché en temps réel",
                "Frais de service annoncés avant validation",
                "Confirmation humaine des fonds reçus",
              ].map((t) => (
                <li key={t} className="flex items-center gap-2.5">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/15 text-[10px] text-emerald-400">
                    ✓
                  </span>
                  {t}
                </li>
              ))}
            </ul>
          </Reveal>

          <Reveal delay={150}>
            <div className="relative mx-auto max-w-sm rounded-3xl border border-slate-700 bg-slate-900 p-6 shadow-2xl shadow-black/40 mgx-float-slow">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                Aperçu de conversion
              </p>
              <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950/70 p-4">
                <div className="flex items-center gap-3">
                  <CryptoIcon symbol="USDT" size={34} />
                  <div className="flex-1">
                    <p className="text-[11px] text-slate-500">Vous payez</p>
                    <p className="text-lg font-black text-slate-100">
                      {fmtFiat(payRwf, "RWF")}
                    </p>
                  </div>
                </div>
                <div className="my-3 flex items-center gap-2 text-xs text-slate-500">
                  <span className="h-px flex-1 bg-slate-800" />
                  <ArrowRight size={14} className="text-accent-400" />
                  <span className="h-px flex-1 bg-slate-800" />
                </div>
                <div className="flex items-center gap-3">
                  <CryptoIcon symbol="BTC" size={34} />
                  <div className="flex-1">
                    <p className="text-[11px] text-slate-500">Vous recevez (estimation)</p>
                    <p className="text-lg font-black text-accent-400">
                      {receiveBtc !== null ? `≈ ${fmtCrypto(receiveBtc, "BTC")}` : "Taux indisponible"}
                    </p>
                  </div>
                </div>
              </div>
              <p className="mt-4 text-center text-[11px] text-slate-500">
                {btc
                  ? "Taux synchronisé avec le marché · maj30 s"
                  : "Marchés indisponibles — les derniers taux configurés s'affichent dans Marchés."}
              </p>
              <Link
                href="/register"
                className="btn-primary mt-4 w-full justify-center py-3"
              >
                Lancer une commande
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ============ Étapes ============ */}
      <section id="fonctionnement" className="border-y border-white/5 bg-navy-900/40 py-16 md:py-24">
        <div className="mx-auto max-w-6xl px-4">
          <Reveal>
            <h2 className="text-center text-3xl font-black md:text-4xl">
              Comment acheter vos cryptomonnaies ?
            </h2>
            <p className="mx-auto mt-3 max-w-2xl text-center text-slate-400">
              De la création de la commande au reçu final, chaque étape est visible dans votre espace.
            </p>
          </Reveal>
          <ol className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <Reveal key={s.n} delay={i * 100}>
                <li className="relative h-full overflow-hidden rounded-2xl border border-slate-800 bg-slate-900 p-6 transition hover:border-accent-500/50">
                  <span
                    className="absolute -right-2 -top-4 text-6xl font-black text-white/[0.04]"
                    aria-hidden
                  >
                    {s.n}
                  </span>
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent-600/15 text-sm font-black text-accent-400">
                    {s.n}
                  </span>
                  <h3 className="mt-4 text-sm font-bold text-slate-50">{s.t}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-slate-400">{s.d}</p>
                </li>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      {/* ============ Stats ============ */}
      <section className="mx-auto max-w-6xl px-4 py-14">
        <Reveal>
          <div className="grid grid-cols-2 gap-6 rounded-3xl border border-slate-800 bg-slate-900/60 p-8 md:grid-cols-4">
            {[
              { to: 6, suffix: "", l: "cryptomonnaies" },
              { to: 2, suffix: "", l: "opérateurs MoMo (MTN, Airtel)" },
              { to: 4, suffix: "h", l: "suivi continu des commandes" },
              { to: 0, suffix: "", l: "capture acceptée comme preuve", label: "Jamais" },
            ].map((s) => (
              <div key={s.l} className="text-center">
                <p className="text-4xl font-black text-accent-400">
                  {s.label ?? <Counter to={s.to} suffix={s.suffix} />}
                </p>
                <p className="mt-2 text-xs leading-snug text-slate-500">{s.l}</p>
              </div>
            ))}
          </div>
        </Reveal>
      </section>

      {/* ============ Sécurité (tags flottants) ============ */}
      <section id="securite" className="py-16 md:py-24">
        <div className="mx-auto max-w-6xl px-4">
          <Reveal>
            <h2 className="text-3xl font-black md:text-4xl">
              La sécurité n&apos;est pas une option
            </h2>
            <p className="mt-3 max-w-2xl text-slate-400">
              Une capture d&apos;écran n&apos;est jamais une confirmation de paiement. Aucun transfert
              crypto n&apos;est émis sans validation financière préalable tracée.
            </p>
          </Reveal>
          <div className="mt-10 grid gap-5 md:grid-cols-2">
            {FEATURES.map((f, i) => (
              <Reveal key={f.t} delay={i * 90}>
                <div className="group flex gap-4 rounded-2xl border border-white/5 bg-slate-900/50 p-6 transition hover:border-accent-500/40">
                  <span
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-accent-500/10 text-accent-400 mgx-float"
                    style={{ animationDelay: `${i * 0.8}s` }}
                  >
                    <f.icon size={22} />
                  </span>
                  <div>
                    <h3 className="font-bold text-slate-50">{f.t}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{f.d}</p>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ============ Tarifs ============ */}
      <section id="tarifs" className="border-y border-white/5 bg-navy-900/40 py-16 md:py-24">
        <div className="mx-auto max-w-6xl px-4">
          <Reveal>
            <h2 className="text-center text-3xl font-black md:text-4xl">Tarification claire</h2>
          </Reveal>
          <div className="mx-auto mt-10 grid max-w-3xl gap-5 md:grid-cols-2">
            <Reveal>
              <div className="h-full rounded-2xl border border-slate-800 bg-slate-900 p-8">
                <h3 className="text-lg font-bold text-slate-50">Frais de service</h3>
                <p className="mt-3 text-5xl font-black text-accent-500">
                  1,5<span className="text-2xl">%</span>
                </p>
                <p className="mt-2 text-sm text-slate-400">
                  Affichés dans le récapitulatif avant validation — aucun frais caché.
                  Plancher de 500 RWF.
                </p>
              </div>
            </Reveal>
            <Reveal delay={120}>
              <div className="h-full rounded-2xl border border-slate-800 bg-slate-900 p-8">
                <h3 className="text-lg font-bold text-slate-50">Ce qui est inclus</h3>
                <ul className="mt-4 space-y-2 text-sm text-slate-300">
                  {[
                    "Taux de change affiché en temps réel",
                    "Vérification humaine des paiements",
                    "Transfert réseau inclus",
                    "Suivi des confirmations & reçu final",
                    "Support et procédure de litige",
                  ].map((t) => (
                    <li key={t} className="flex items-center gap-2">
                      <Check size={15} className="shrink-0 text-emerald-400" /> {t}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ============ Support 24/7 ============ */}
      <section className="mx-auto max-w-6xl px-4 py-16 md:py-24">
        <div className="grid items-center gap-10 lg:grid-cols-2">
          <Reveal>
            <div className="relative mx-auto max-w-md">
              <img
                src="/images/landing/support-agent.jpg"
                alt="Agent du support MG-Exchange"
                className="w-full rounded-3xl border border-slate-800 object-cover"
                width={640}
                height={640}
                loading="lazy"
              />
              <div className="absolute -bottom-5 -right-3 rounded-2xl border border-slate-700 bg-slate-900/95 px-4 py-3 shadow-xl shadow-black/40 mgx-float">
                <p className="text-xs font-bold text-slate-100">Support suivi,7j/7</p>
                <p className="text-[11px] text-emerald-400">Tickets tracés · réponses suivies</p>
              </div>
            </div>
          </Reveal>
          <Reveal delay={120}>
            <p className="text-xs font-bold uppercase tracking-widest text-accent-400">Assistance</p>
            <h2 className="mt-3 text-3xl font-black md:text-4xl">
              Un service client disponible7j/7
            </h2>
            <p className="mt-4 max-w-lg text-slate-400">
              Posez votre question au chat d&apos;orientation, ouvrez un ticket pour un suivi
              tracé : notre équipe vous accompagne pour vos achats, ventes et toute question
              sur la plateforme.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <button type="button" onClick={openChat} className="btn-primary px-6 py-3 text-base">
                <MessageCircle size={18} /> Ouvrir le chat
              </button>
              <Link href="/support" className="btn-secondary px-6 py-3 text-base">
                Centre d&apos;aide
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ============ API ============ */}
      <section className="border-y border-white/5 bg-navy-900/40 py-16 md:py-24">
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 lg:grid-cols-2">
          <Reveal>
            <p className="text-xs font-bold uppercase tracking-widest text-accent-400">API REST</p>
            <h2 className="mt-3 text-3xl font-black md:text-4xl">
              Intégrez les marchés et les commandes
            </h2>
            <p className="mt-4 max-w-lg text-slate-400">
              Catalogue, taux, commandes et webhooks : l&apos;API JSON de MG-Exchange alimente vos
              outils internes avec les mêmes données que l&apos;interface.
            </p>
            <Link href="/markets" className="btn-secondary mt-6 inline-flex px-6 py-3 text-base">
              Voir les marchés <ArrowRight size={16} />
            </Link>
          </Reveal>
          <Reveal delay={120}>
            <div className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-950 shadow-2xl shadow-black/40">
              <div className="flex items-center gap-1.5 border-b border-slate-800 px-4 py-2.5">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500/70" />
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500/70" />
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/70" />
                <span className="ml-2 text-[11px] text-slate-500">api — aperçu</span>
              </div>
              <pre className="overflow-x-auto p-5 text-[13px] leading-relaxed">
                <code>
                  <span className="text-emerald-400">GET</span>{" "}
                  <span className="text-slate-200">/api/catalog</span>{" "}
                  <span className="text-slate-600">{"// taux & marchés"}</span>
                  {"\n"}
                  <span className="text-accent-400">POST</span>{" "}
                  <span className="text-slate-200">/api/orders</span>{" "}
                  <span className="text-slate-600">{"// créer une commande"}</span>
                  {"\n"}
                  <span className="text-emerald-400">GET</span>{" "}
                  <span className="text-slate-200">/api/orders/{"{ref}"}</span>{" "}
                  <span className="text-slate-600">{"// suivi des statuts"}</span>
                  {"\n"}
                  <span className="text-accent-400">POST</span>{" "}
                  <span className="text-slate-200">/api/webhooks/pawapay</span>{" "}
                  <span className="text-slate-600">{"// confirmations provider"}</span>
                </code>
              </pre>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ============ CTA final ============ */}
      <section className="relative overflow-hidden py-20 text-center">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(34,211,238,0.14),transparent_60%)]" />
        <div className="relative mx-auto max-w-3xl px-4">
          <Reveal>
            <h2 className="text-3xl font-black md:text-4xl">
              Achetez et vendez vos cryptomonnaies
              <span className="mgx-gradient-text"> dès maintenant</span>
            </h2>
            <div className="mt-8 flex flex-wrap justify-center gap-3">
              <Link href="/register" className="btn-primary px-8 py-3.5 text-base">
                Créer mon compte
              </Link>
              <Link href="/markets" className="btn-secondary px-8 py-3.5 text-base">
                Consulter les taux
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ============ Footer multi-colonnes ============ */}
      <footer className="border-t border-white/5 bg-navy-950">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Logo />
            <p className="mt-4 max-w-xs text-sm leading-relaxed text-slate-500">
              Plateforme de change Crypto &amp; Mobile Money — vérification humaine des paiements,
              traçabilité complète.
            </p>
            <div className="mt-5 flex gap-3">
              {[
                { Icon: SocialX, label: "X (Twitter)" },
                { Icon: SocialFacebook, label: "Facebook" },
                { Icon: SocialInstagram, label: "Instagram" },
                { Icon: SocialYoutube, label: "YouTube" },
              ].map(({ Icon, label }) => (
                <a
                  key={label}
                  href="#"
                  aria-label={label}
                  className="rounded-lg border border-slate-800 p-2 text-slate-500 transition hover:border-accent-500 hover:text-accent-400"
                >
                  <Icon />
                </a>
              ))}
            </div>
          </div>
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wide text-slate-300">Contact</h3>
            <ul className="mt-4 space-y-3 text-sm text-slate-500">
              <li className="flex items-center gap-2.5">
                <Mail size={15} className="text-accent-500" /> support@mg-exchange.example
              </li>
              <li className="flex items-center gap-2.5">
                <Phone size={15} className="text-accent-500" /> +250 (support ticket)
              </li>
              <li className="flex items-center gap-2.5">
                <MapPin size={15} className="text-accent-500" /> Kigali, Rwanda
              </li>
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wide text-slate-300">Parcours</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-slate-500">
              {[
                { href: "#fonctionnement", label: "Comment ça marche" },
                { href: "#securite", label: "Sécurité" },
                { href: "#tarifs", label: "Tarifs" },
                { href: "/markets", label: "Marchés en direct" },
                { href: "/register", label: "Ouvrir un compte" },
              ].map((l) => (
                <li key={l.label}>
                  <Link href={l.href} className="transition hover:text-accent-400">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wide text-slate-300">Services</h3>
            <ul className="mt-4 space-y-2.5 text-sm text-slate-500">
              {[
                { href: "/buy", label: "Acheter des cryptos" },
                { href: "/buy?side=SELL", label: "Vendre des cryptos" },
                { href: "/support", label: "Support & litiges" },
                { href: "/kyc", label: "Vérification KYC" },
                { href: "/login", label: "Connexion" },
              ].map((l) => (
                <li key={l.label}>
                  <Link href={l.href} className="transition hover:text-accent-400">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="border-t border-white/5 py-5">
          <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 text-xs text-slate-600 md:flex-row">
            <p>© {new Date().getFullYear()} MG-Exchange — Tous droits réservés.</p>
            <p>
              <a href="#" className="hover:text-slate-400">Conditions générales</a>
              <span className="mx-2">·</span>
              <a href="#" className="hover:text-slate-400">Confidentialité</a>
            </p>
            <p>Environnement de démonstration · données fictives marquées DEMO</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
