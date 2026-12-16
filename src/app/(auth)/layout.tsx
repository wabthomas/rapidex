import Link from "next/link";
import { Logo } from "@/components/ui";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-navy-950">
      <div className="bg-[radial-gradient(ellipse_at_top,rgba(6,182,212,0.18),transparent_60%)]">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4">
          <Link href="/" aria-label="Retour à l'accueil">
            <Logo light />
          </Link>
          <Link href="/" className="text-sm font-medium text-slate-500 hover:text-white">
            ← Retour à l&apos;accueil
          </Link>
        </div>
      </div>
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">{children}</div>
      </main>
      <footer className="pb-6 text-center text-xs text-slate-400">
        Environnement de démonstration — données fictives
      </footer>
    </div>
  );
}
