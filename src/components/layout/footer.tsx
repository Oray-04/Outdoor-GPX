"use client";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { SITE } from "@/lib/site";
import { LEGAL_LINKS } from "@/lib/legal";

const cols = [
  { title: "Parcours", links: [["Explorer", "/explorer"], ["Créer un parcours", "/creer"], ["Bibliothèque", "/parcours"], ["Fichiers GPS", "/fichiers"], ["Hors ligne", "/hors-ligne"]] },
  { title: "Événements", links: [["Tous les événements", "/evenements"], ["Organisation Trail", "/organisateurs"]] },
  { title: "Nutrition", links: [["Planificateur nutritionnel", "/nutrition"]] },
  { title: "Plateforme", links: [["Mon espace", "/compte"], ["Collections", "/collections"], ["Données & licences", "/licences"], ["Feuille de route", "/feuille-de-route"], ["Administration", "/admin"]] },
] as const;

export function Footer() {
  const path = usePathname();
  if (path.startsWith("/integrer")) return null;
  const revDate = process.env.NEXT_PUBLIC_REV_DATE ? new Date(process.env.NEXT_PUBLIC_REV_DATE) : null;
  return (
    <footer className="site-footer border-t border-ink-900/8 bg-[#EEEADF] text-ink-600">
      <div className="mx-auto max-w-7xl px-4 sm:px-6">
        <div className="grid gap-10 border-b border-ink-900/10 py-14 lg:grid-cols-12 lg:gap-8">
          <div className="lg:col-span-4">
            <Logo />
            <p className="mt-5 max-w-sm text-[0.9375rem] leading-relaxed text-ink-700">{SITE.tagline} Une plateforme indépendante pour traileurs, randonneurs, cyclistes et organisateurs.</p>
          </div>
          <div className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-4 lg:col-span-8">
            {cols.map((c) => (
              <div key={c.title}>
                <h2 className="font-sans text-[0.8125rem] font-medium tracking-normal text-ink-950">{c.title}</h2>
                <ul className="mt-2 grid text-sm sm:mt-4 sm:gap-3">
                  {c.links.map(([l, h]) => <li key={h}><Link href={h} className="inline-flex min-h-11 items-center transition-colors hover:text-pine-700 sm:min-h-0">{l}</Link></li>)}
                </ul>
              </div>
            ))}
          </div>
        </div>
        <div className="grid gap-4 py-6 text-xs lg:grid-cols-[1fr_auto] lg:items-start">
          <nav aria-label="Informations légales" data-legal-links>
            <ul className="flex flex-wrap gap-x-5 text-sm sm:gap-y-2">
              {LEGAL_LINKS.map(([l, h]) => <li key={h}><Link href={h} className="inline-flex min-h-11 items-center transition-colors hover:text-pine-700 sm:min-h-0">{l}</Link></li>)}
              <li><Link href="/mentions-legales#contact" className="inline-flex min-h-11 items-center transition-colors hover:text-pine-700 sm:min-h-0">Contact</Link></li>
            </ul>
          </nav>
          {process.env.NEXT_PUBLIC_REV_SHA && <p className="font-mono text-ink-500 lg:text-right" data-revision>Révision {process.env.NEXT_PUBLIC_REV_N} · {process.env.NEXT_PUBLIC_REV_SHA}{revDate && !isNaN(+revDate) ? <> · mise à jour le <time dateTime={process.env.NEXT_PUBLIC_REV_DATE}>{revDate.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" })}</time></> : null}</p>}
          <p className="text-ink-500">© {new Date().getFullYear()} {SITE.name}. Service gratuit, sans publicité ni mesure d&apos;audience. Vos parcours restent sur votre appareil tant que vous ne les publiez pas.</p>
          <p className="text-ink-500 lg:text-right">Cartes © IGN – Géoplateforme · © contributeurs OpenStreetMap · <Link href="/licences" className="underline underline-offset-2 hover:text-pine-700">sources</Link></p>
        </div>
      </div>
    </footer>
  );
}
