import { PRIVATE_SITE } from "@/lib/access";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Header } from "@/components/layout/header";
import { Footer } from "@/components/layout/footer";
import { SuspendedBanner } from "@/components/account/account-notice";
import { Announcement } from "@/components/layout/announcement";
import { UpdateNotice } from "@/components/layout/update-notice";
import { MobileNav } from "@/components/layout/mobile-nav";
import { FeedbackHost } from "@/components/ui/feedback";
import { TabKeys } from "@/components/ui/tab-keys";
import { OfflineBoot } from "@/components/offline/offline-boot";
import { CSP } from "@/lib/csp";

const ANTI_FRAME = `(function(){var d=document.documentElement;try{if(window.top!==window.self&&!/\\/integrer(\\/|$)/.test(location.pathname)){var same=false;try{same=window.top.location.origin===location.origin}catch(e){}if(!same)d.setAttribute("data-framed","")}}catch(e){d.setAttribute("data-framed","")}})();`;
import { GeoProvider } from "@/components/home/geo-context";
import { AuthProvider } from "@/lib/auth";
import { AccessGate } from "@/components/account/access-gate";
import { SyncProvider } from "@/lib/sync";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = {
  title: { default: "Crête — Plateforme outdoor : parcours GPS, trail, randonnée, vélo", template: "%s · Crête" },
  description: "Créez, explorez et partagez vos parcours de trail, running, randonnée et vélo. Outils de cartographie et de gestion d'événements.",
  metadataBase: new URL(`${LEGAL.siteUrl}/`),
  applicationName: "Crête",
  // phase de test privée : pas d'indexation par les moteurs de recherche
  ...(PRIVATE_SITE ? { robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } } } : {}),
  openGraph: { type: "website", siteName: "Crête", locale: "fr_FR", title: "Crête — parcours GPS, trail, randonnée, vélo", description: "Créez, explorez et partagez vos parcours ; préparez votre nutrition ; organisez votre trail. Gratuit, sans publicité." },
  twitter: { card: "summary", title: "Crête — parcours GPS, trail, randonnée, vélo", description: "Créez, explorez et partagez vos parcours ; organisez votre trail. Gratuit, sans publicité." },
};
export const viewport: Viewport = { themeColor: "#ffffff", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <head>
        <meta httpEquiv="Content-Security-Policy" content={CSP} />
        <meta name="referrer" content="strict-origin-when-cross-origin" />
        {/* anti-intégration (clickjacking) : l'hébergement statique ne permet pas l'en-tête X-Frame-Options ;
            dans un cadre sur un autre site, le site est masqué — sauf la page /integrer, faite pour être intégrée */}
        <script dangerouslySetInnerHTML={{ __html: ANTI_FRAME }} />
      </head>
      <body>
        <a href="#contenu" className="sr-only focus:not-sr-only focus:absolute focus:z-[60] focus:m-2 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">Aller au contenu</a>
        <AuthProvider><SyncProvider>
        <GeoProvider>
          <OfflineBoot />
          <Announcement />
          <Header />
          <SuspendedBanner />
          <main id="contenu"><AccessGate>{children}</AccessGate></main>
          <Footer />
          <MobileNav />
          <FeedbackHost />
          <UpdateNotice />
          <TabKeys />
        </GeoProvider>
        </SyncProvider></AuthProvider>
      </body>
    </html>
  );
}
