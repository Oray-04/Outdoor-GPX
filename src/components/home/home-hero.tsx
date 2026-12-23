"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import type { Map as MLMap } from "maplibre-gl";
import { ButtonLink } from "@/components/ui/button";
import { ATLAS_REGIONS, tracesOf, type RegionFeature } from "@/lib/atlas";
import { loadCoords, loadIndex, type LibEntry } from "@/lib/library";
import { useAllEvents } from "@/lib/repo";
import { prefersReducedMotion } from "@/lib/spring";
import type { Pt } from "@/lib/types";
import { BASE, eventHref } from "@/lib/url";
import apercus from "@/lib/apercus.json";
import { AtlasMap } from "./atlas-map";
import { RouteBand, type BandItem } from "./route-band";

const START = "paca";
type Filter = "tous" | "trail" | "rando" | "velo" | "vtt" | "evenements";
const FILTERS: [Filter, string][] = [["tous", "Tout"], ["trail", "Trail et course à pied"], ["rando", "Randonnée et itinérance"], ["velo", "Vélo de route"], ["vtt", "VTT et gravel"], ["evenements", "Événements"]];
/** Pratique de la bibliothèque → filtre et étiquette de la carte. */
const PRACTICE: Record<string, [Filter, string]> = { randonnee: ["rando", "Randonnée"], route: ["velo", "Vélo de route"], "velo-route": ["velo", "Vélo de route"], vtt: ["vtt", "VTT"], gravel: ["vtt", "Gravel"] };
/** Vue aérienne IGN de chaque itinéraire (`public/library/apercus`) : départements, et portion du tracé visible sur l'image. */
const APERCUS: Record<string, { dep: string; trace: string } | undefined> = apercus;
const day = (d: string) => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "long", timeZone: "UTC" });

/** Tracé réel posé sur la carte. `draw` : il se dessine (première arrivée) ; sinon il apparaît en fondu. */
function Trace({ map, coords, draw }: { map: MLMap; coords: Pt[]; draw: boolean }) {
  const [d, setD] = useState("");
  useEffect(() => {
    const step = Math.max(1, Math.floor(coords.length / 500)), pts = coords.filter((_, i) => i % step === 0 || i === coords.length - 1);
    const place = () => setD(pts.map((p, i) => { const q = map.project([p[0], p[1]]); return `${i ? "L" : "M"}${q.x.toFixed(1)} ${q.y.toFixed(1)}`; }).join(""));
    place(); map.on("move", place); map.on("resize", place);
    return () => { map.off("move", place); map.off("resize", place); };
  }, [map, coords]);
  if (!d) return null;
  return (
    <svg className="pointer-events-none absolute inset-0 size-full" aria-hidden="true" fill="none" strokeLinecap="round" strokeLinejoin="round" data-trace>
      <path d={d} pathLength={1} stroke="#fff" strokeWidth={6} className={draw ? "trace-draw" : "atlas-fade"} />
      <path d={d} pathLength={1} stroke="var(--color-ember-500)" strokeWidth={3.2} className={draw ? "trace-draw" : "atlas-fade"} />
    </svg>
  );
}

/** Accueil : promesse posée sur la carte des régions en pleine largeur, puis filtres et bande de parcours de la région choisie. */
export function HomeHero() {
  const [features, setFeatures] = useState<RegionFeature[]>([]);
  const [lib, setLib] = useState<LibEntry[] | null>(null), [failed, setFailed] = useState(false);
  const [sel, setSel] = useState(START), [cat, setCat] = useState<Filter>("tous"), [picked, setPicked] = useState<string | null>(null);
  const [hover, setHover] = useState<string | null>(null), [touched, setTouched] = useState(false), [playing, setPlaying] = useState(false);
  const [map, setMap] = useState<MLMap | null>(null), [track, setTrack] = useState<{ id: string; coords: Pt[] } | null>(null);
  const events = useAllEvents();
  useEffect(() => {
    fetch(`${BASE}/atlas/regions.geojson`).then((r) => r.json()).then((g) => setFeatures(g.features)).catch(() => {});
    loadIndex().then(setLib).catch(() => setFailed(true));
    setPlaying(!prefersReducedMotion());
  }, []);

  const region = ATLAS_REGIONS.find((r) => r.id === sel)!;
  const items = useMemo<BandItem[]>(() => {
    const routes = tracesOf(sel, lib ?? [], Infinity).filter((e) => cat === "tous" || PRACTICE[e.practice]?.[0] === cat).map((e) => ({ key: e.id, name: e.name, place: APERCUS[e.id]?.dep ?? e.region, tag: PRACTICE[e.practice]?.[1] ?? "Itinéraire", href: `/explorer/?itineraire=${e.id}`, photo: { src: `${BASE}/library/apercus/${e.id}.webp`, trace: APERCUS[e.id]?.trace ?? "" } }));
    if (cat !== "tous" && cat !== "evenements") return routes;
    // événements à venir publiés par des organisateurs, rattachés par le nom de leur région
    const names = features.filter((f) => region.codes.includes(f.properties.code)).map((f) => f.properties.nom.toLowerCase()), today = new Date().toISOString().slice(0, 10);
    const next = events.filter((e) => e.date >= today && names.includes(e.region.toLowerCase())).sort((a, b) => a.date.localeCompare(b.date)).map((e) => ({ key: `e:${e.id}`, name: e.name, place: [day(e.date), e.place].filter(Boolean).join(" · "), tag: "Événement", href: eventHref(e.id) }));
    return [...routes, ...next];
  }, [sel, cat, lib, events, features, region]);

  // tracé montré : la carte touchée, sinon le premier itinéraire de la bande
  const shownId = (items.find((i) => i.key === picked && i.photo) ?? items.find((i) => i.photo))?.key ?? null;
  useEffect(() => {
    if (!shownId) return;
    let off = false;
    loadCoords(shownId).then((coords) => { if (!off) setTrack({ id: shownId, coords }); }).catch(() => {});
    return () => { off = true; };
  }, [shownId]);
  const shown = track?.id === shownId ? track : null;
  const change = (f: () => void) => { f(); setPicked(null); setTouched(true); };

  return (
    <>
      <section className="home-frame relative" data-home-hero>
        <div className="home-text px-4 pb-7 pt-5 sm:px-6 md:pointer-events-none md:absolute md:inset-y-0 md:left-0 md:z-10 md:flex md:w-[46%] md:flex-col md:justify-center md:py-0 md:pr-0 md:[&_a]:pointer-events-auto">
          <h1 className="text-[min(2.5625rem,10.3vw)] leading-[1.05] tracking-[-0.02em] text-ink-950 md:text-[clamp(2.25rem,4.7vw,5.5rem)]">Crée ton parcours, <span className="block whitespace-nowrap">il suit <span className="text-ember-600">les chemins</span>.</span></h1>
          <p className="mt-3.5 text-[1.0625rem] leading-normal text-ink-600 md:mt-5 lg:text-[1.1875rem]">Traces GPX, boucles, météo et hors ligne.</p>
          <div className="mt-6 flex flex-col gap-2 md:mt-8 md:flex-row md:flex-wrap md:items-center md:gap-x-7">
            <ButtonLink href="/creer" size="lg">Créer un parcours</ButtonLink>
            <Link href="/explorer" className="inline-flex min-h-11 items-center justify-center font-medium text-ink-600 underline decoration-ink-900/25 underline-offset-[5px] transition-colors hover:text-ink-950 hover:decoration-current">Explorer les parcours</Link>
          </div>
        </div>
        <div className="home-map atlas-fixed relative aspect-[390/381] overflow-hidden border-y border-ink-900/10 bg-[#efe9dc] md:bg-paper md:aspect-auto md:h-[min(43vw,46rem)]">
          <AtlasMap fixed features={features} sel={sel} hover={hover} onSelect={(id) => change(() => setSel(id))} onHover={setHover} onMap={setMap} />
          {map && shown && <Trace key={shown.id} map={map} coords={shown.coords} draw={!touched} />}
          {/* fondu du papier vers la carte : il garde le titre lisible (celui de droite est dans globals.css, sous les repères) */}
          <div className="pointer-events-none absolute inset-y-0 left-0 hidden w-[52%] bg-linear-to-r from-paper from-45% to-paper/0 md:block" aria-hidden="true" />
          <span className="pointer-events-none absolute bottom-2.5 left-2.5 rounded-md bg-white/90 px-2 py-1 text-[0.6875rem] leading-tight text-ink-700 md:left-auto md:right-2.5">© IGN – Géoplateforme</span>
        </div>
      </section>

      <section aria-labelledby="region-titre">
        <div className="home-frame home-pad mt-6 flex flex-col px-4 sm:px-6 xl:flex-row xl:items-center xl:justify-between xl:gap-7">
          <h2 id="region-titre" className="font-display text-[1.1875rem] font-semibold leading-tight tracking-normal text-ink-950" aria-live="polite">{region.name}</h2>
          <div className="scroll-row -mx-4 flex px-1 sm:-mx-6 sm:px-3 xl:-mr-3 xl:ml-0 xl:px-0 xl:[mask-image:none]!" role="group" aria-label="Activité">
            {FILTERS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={cat === id} onClick={(e) => { change(() => setCat(id)); e.currentTarget.scrollIntoView({ inline: "center", block: "nearest" }); }}
                className={clsx("relative h-12 shrink-0 px-3 text-sm font-medium transition-colors after:absolute after:inset-x-3 after:bottom-1 after:h-0.5 after:bg-ember-500 after:transition-transform after:duration-200 focus-visible:-outline-offset-2", cat === id ? "text-ink-950" : "text-ink-500 after:scale-x-0 hover:text-ink-950")}>{label}</button>
            ))}
          </div>
        </div>
        {items.length > 0 ? (
          <RouteBand key={`${sel}:${cat}`} items={items} sel={shownId} onSelect={(k) => { setPicked(k); setTouched(true); }} playing={playing} onPlaying={setPlaying}>
            <p className="max-w-[15rem] text-xs text-ink-500 md:max-w-none">Photos aériennes et contours © IGN. Itinéraires © contributeurs OpenStreetMap.</p>
          </RouteBand>
        ) : lib || failed ? (
          <div key={`${sel}:${cat}`} className="atlas-fade mx-auto mb-12 mt-5 w-[calc(100%-2.5rem)] max-w-md rounded-[var(--radius-card)] border border-dashed border-ink-900/25 px-6 py-11 text-center" data-empty>
            <p className="font-semibold text-ink-950">{failed ? "Parcours indisponibles pour le moment" : cat === "evenements" ? "Aucun événement ici pour l'instant" : "Pas encore de parcours ici"}</p>
            <p className="mt-1.5 text-[0.9375rem] text-ink-600">{failed ? "Vérifiez votre connexion, puis rechargez la page." : cat === "evenements" ? "Seuls les événements publiés par des organisateurs s'affichent." : "Aucun parcours publié pour cette région et cette activité."}</p>
          </div>
        ) : <div className="h-[25rem]" aria-hidden="true" />}
      </section>
    </>
  );
}
