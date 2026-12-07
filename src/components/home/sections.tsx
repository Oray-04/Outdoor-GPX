import { Route as RouteIcon, FileUp, LineChart, Users, ArrowUpRight } from "lucide-react";
import clsx from "clsx";
import { DESTINATIONS } from "@/lib/destinations";
import { SPORTS, type Sport } from "@/lib/sports";
import { TopoPattern } from "@/components/ui/route-card";
import { Badge } from "@/components/ui/badge";
import Link from "next/link";

const SPORT_LIST: Sport[] = ["trail", "course", "rando", "marche", "vtt", "velo", "gravel"];

export function SportChips() {
  return (
    <div className="border-b border-ink-900/8 bg-white">
      <div className="mx-auto flex max-w-7xl overflow-x-auto px-4 sm:px-6" role="list" aria-label="Disciplines">
        {SPORT_LIST.map((s) => (
          <Link role="listitem" key={s} href={`/parcours?sport=${s}`} className="inline-flex h-14 shrink-0 items-center border-r border-ink-900/8 px-5 text-sm font-medium text-ink-700 transition-colors first:border-l hover:bg-ink-50 hover:text-ink-900 lg:flex-1 lg:justify-center">{SPORTS[s].label}</Link>
        ))}
      </div>
    </div>
  );
}

const features = [
  { icon: RouteIcon, title: "Éditeur de parcours", text: "Tracé sur chemins, points de passage, boucles, fusion, annuler/rétablir.", href: "/creer" },
  { icon: FileUp, title: "GPX, KML, GeoJSON, TCX", text: "Import, vérification, conversion et export de vos fichiers.", href: "/fichiers" },
  { icon: LineChart, title: "Profil altimétrique lié à la carte", text: "Pentes, kilométrage, ravitos et points d'eau, export image et PDF.", href: "/parcours" },
  { icon: Users, title: "Outils organisateurs", text: "Ravitaillements, barrières horaires, bénévoles, temps de passage.", href: "/organisateurs" },
];

export function Features() {
  return (
    <div className="grid gap-x-12 sm:grid-cols-2">
      {features.map(({ icon: I, title, text, href }) => (
        <Link key={title} href={href} className="group grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 border-t border-ink-900/10 py-7 transition-colors hover:border-pine-600">
          <span className="grid size-11 place-items-center rounded-xl bg-pine-700 text-white"><I className="size-4" /></span>
          <span>
            <h3 className="text-lg font-semibold text-ink-900 transition-colors group-hover:text-pine-700">{title}</h3>
            <p className="mt-2 max-w-md text-[0.9375rem] leading-relaxed text-ink-500">{text}</p>
            <Badge tone="pine" className="mt-3">Disponible</Badge>
          </span>
        </Link>
      ))}
    </div>
  );
}

export function Destinations() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:grid-rows-[15rem_15rem]">
      {DESTINATIONS.map((d, i) => (
        <Link key={d.id} href={`/explorer?lng=${d.center[0]}&lat=${d.center[1]}`} className={clsx("group relative min-h-56 overflow-hidden rounded-[var(--radius-card)] text-white outline-offset-4", i === 0 && "sm:col-span-2 lg:row-span-2 lg:min-h-0", i === 1 && "lg:col-span-2")} style={{ background: `hsl(${d.hue} 40% 20%)` }}>
          <TopoPattern />
          <div className="absolute inset-x-0 bottom-0 p-6">
            <p className="text-[0.8125rem] text-white/70">{d.country}</p>
            <h3 className={clsx("mt-1 font-[family-name:var(--font-serif)] font-normal leading-tight", i === 0 ? "text-4xl" : "text-2xl")}>{d.name}</h3>
            <p className={clsx("mt-2 max-w-sm text-sm text-white/80 transition-colors group-hover:text-white", i > 1 && "line-clamp-2")}>{d.blurb}</p>
          </div>
          <ArrowUpRight className="absolute right-5 top-5 size-4 text-white/60 transition-colors group-hover:text-white" />
        </Link>
      ))}
    </div>
  );
}
