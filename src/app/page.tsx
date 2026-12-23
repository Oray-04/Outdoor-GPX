import { HomeHero } from "@/components/home/home-hero";
import type { Metadata } from "next";
import { LEGAL } from "@/lib/legal";

export const metadata: Metadata = { alternates: { canonical: "/" } };

/** Données structurées : application web gratuite (aide les moteurs et agents IA à comprendre le site). */
const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "WebApplication",
  name: LEGAL.siteName,
  url: `${LEGAL.siteUrl}/`,
  description: "Plateforme gratuite pour créer, explorer et partager des parcours GPS de trail, randonnée et vélo, préparer sa nutrition et organiser des événements sportifs.",
  applicationCategory: "SportsApplication",
  operatingSystem: "Web",
  inLanguage: "fr",
  isAccessibleForFree: true,
  offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
};

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }} />
      <HomeHero />
    </>
  );
}
