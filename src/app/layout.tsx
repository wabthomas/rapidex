import type { Metadata, Viewport } from "next";
import "./globals.css";
import { SupportChat } from "@/components/landing/support-chat";

export const metadata: Metadata = {
  title: {
    default: "MG-Exchange — Change Crypto & Mobile Money",
    template: "%s · MG-Exchange",
  },
  description:
    "Achetez des cryptomonnaies en payant par Mobile Money. Vérification manuelle sécurisée, transferts traçables, confirmations blockchain.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0a1526",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>
        {children}
        <SupportChat />
      </body>
    </html>
  );
}
