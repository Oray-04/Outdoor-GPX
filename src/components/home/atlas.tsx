"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import type { Map as MLMap, Marker } from "maplibre-gl";
import { ArrowLeft, ArrowRight, CalendarDays, MapPin, Mountain, TrendingUp } from "lucide-react";
import { BASEMAPS } from "@/lib/basemaps";
import { BASE, eventHref, routeHref } from "@/lib/url";
import { MAP_LOCALE } from "@/components/map/use-map";
import { loadIndex, type LibEntry } from "@/lib/library";
import { useAllRoutes } from "@/lib/route-vm";
import { useAllEvents } from "@/lib/repo";
import { fmtKm, fmtM } from "@/lib/geo";
import { ATLAS_CATEGORIES, ATLAS_REGIONS, regionAt, type AtlasCategory, type AtlasItem, type RegionFeature } from "@/lib/atlas";
import credits from "../../../public/atlas/credits.json";

const FRANCE: [number, number, number, number] = [-5.4, 41.2, 9.8, 51.2];
const SPORT_CAT: Record<string, AtlasCategory> = { trail: "trail", course: "trail", rando: "rando", marche: "rando", velo: "velo", vtt: "vtt", gravel: "vtt" };
const PRACTICE_CAT: Record<string, AtlasCategory> = { randonnee: "rando", route: "velo", "velo-route": "velo", vtt: "vtt" };
const photo = (id: string, w: 800 | 1600 = 800) => `${BASE}/atlas/${id}-${w}.webp`;
type Credit = { titre: string; auteur: string; licence: string; source: string };
const CREDITS = credits as Record<string, Credit>;

function Photo({ id, className, sizes, priority }: { id: string; className?: string; sizes: string; priority?: boolean }) {
  return <img src={photo(id)} srcSet={`${photo(id, 800)} 800w, ${photo(id, 1600)} 1600w`} sizes={sizes} alt="" loading={priority ? "eager" : "lazy"} decoding="async" className={clsx("size-full object-cover", className)} />;
}
const Credit = ({ id, light }: { id: string; light?: boolean }) => { const c = CREDITS[id]; return c ? <a href={c.source} target="_blank" rel="noreferrer" className={clsx("text-xs underline-offset-2 hover:underline", light ? "text-white/70" : "text-ink-500")}>Photo : {c.auteur} · {c.licence}</a> : null; };

/** Atlas outdoor : grande carte des régions, panneau de région, contenus réels du site rattachés par leur position. */
export function Atlas() {
  const el = useRef<HTMLDivElement>(null), map = useRef<MLMap | null>(null), markers = useRef<Map<string, Marker>>(new Map());
  const [features, setFeatures] = useState<RegionFeature[]>([]);
  const [lib, setLib] = useState<LibEntry[]>([]);
  const [sel, setSel] = useState<string | null>(null), [hover, setHover] = useState<string | null>(null);
  const [cat, setCat] = useState<AtlasCategory | "tous">("tous");
  const routes = useAllRoutes(), events = useAllEvents();

  useEffect(() => { fetch(`${BASE}/atlas/regions.geojson`).then((r) => r.json()).then((g) => setFeatures(g.features)).catch(() => {}); loadIndex().then(setLib).catch(() => {}); }, []);

  // contenus réels, rattachés à une région par leur point de départ (contours réels)
  const items = useMemo<(AtlasItem & { region: string | null })[]>(() => {
    if (!features.length) return [];
    const out: (AtlasItem & { region: string | null })[] = [];
    for (const e of lib) out.push({ key: `lib:${e.id}`, kind: "itineraire", categories: [PRACTICE_CAT[e.practice] ?? "rando", ...(e.category === "gr" || e.category === "montagne" ? ["traversees" as const] : [])], name: e.name, place: e.region, distanceM: e.distanceM, gainM: e.gainM, text: [e.from && e.to ? `De ${e.from} à ${e.to}` : null, e.operator].filter(Boolean).join(" · "), href: `/explorer/?itineraire=${e.id}`, pos: e.start, region: regionAt(e.start, features) });
    for (const r of routes) if (r.coords.length) { const p: [number, number] = [r.coords[0][0], r.coords[0][1]]; out.push({ key: `r:${r.id}`, kind: "parcours", categories: [SPORT_CAT[r.sport] ?? "rando"], name: r.name, place: [r.region, r.country].filter(Boolean).join(" · "), distanceM: r.stats.distanceM, gainM: r.stats.gainM, text: r.description, href: routeHref(r.id), pos: p, region: regionAt(p, features) }); }
    for (const e of events) {
      const rt = e.races.map((x) => routes.find((r) => r.id === x.routeId)).find((r) => r?.coords.length);
      const p: [number, number] | null = rt ? [rt.coords[0][0], rt.coords[0][1]] : null;
      const byName = ATLAS_REGIONS.find((g) => features.some((f) => g.codes.includes(f.properties.code) && f.properties.nom.toLowerCase() === e.region.toLowerCase()))?.id ?? null;
      const best = e.races.slice().sort((a, b) => (b.distanceKm ?? 0) - (a.distanceKm ?? 0))[0];
      out.push({ key: `e:${e.id}`, kind: "evenement", categories: ["evenements", ...new Set(e.races.map((x) => SPORT_CAT[x.sport]).filter(Boolean))], name: e.name, place: [e.place, e.region].filter(Boolean).join(" · "), distanceM: best?.distanceKm ? best.distanceKm * 1000 : undefined, gainM: best?.gainM, text: e.description, href: eventHref(e.id), pos: p ?? [0, 0], date: e.date, region: p ? regionAt(p, features) : byName });
    }
    return out;
  }, [features, lib, routes, events]);

  const shown = items.filter((i) => cat === "tous" || i.categories.includes(cat));
  const count = (id: string) => shown.filter((i) => i.region === id).length;
  const region = ATLAS_REGIONS.find((r) => r.id === sel) ?? null;
  const regionItems = region ? shown.filter((i) => i.region === region.id) : [];

  // carte : fond IGN atténué + contours réels des régions
  useEffect(() => {
    if (!features.length || map.current) return;
    let cancelled = false;
    (async () => {
      const ml = await import("maplibre-gl");
      ml.setWorkerUrl(`${location.origin}${BASE}/maplibre/maplibre-gl-worker.mjs`);
      if (cancelled || !el.current) return;
      const m = new ml.Map({
        container: el.current, locale: MAP_LOCALE, attributionControl: { compact: true }, cooperativeGestures: true, bounds: FRANCE, fitBoundsOptions: { padding: 24 }, minZoom: 4, maxZoom: 9,
        style: {
          version: 8,
          sources: {
            base: { type: "raster", tiles: [BASEMAPS[0].tiles], tileSize: 256, maxzoom: 18, attribution: `${BASEMAPS[0].attribution} · Contours : france-geojson (IGN Admin Express, Licence Ouverte)` },
            reg: { type: "geojson", data: { type: "FeatureCollection", features: features.map((f) => ({ type: "Feature", properties: { ...f.properties, g: ATLAS_REGIONS.find((r) => r.codes.includes(f.properties.code))?.id }, geometry: f.geometry })) } as never, promoteId: "code" },
          },
          layers: [
            { id: "bg", type: "background", paint: { "background-color": "#efe9dc" } },
            { id: "base", type: "raster", source: "base", paint: { "raster-saturation": -1, "raster-opacity": 0.42, "raster-contrast": -0.1 } },
            { id: "fill", type: "fill", source: "reg", paint: { "fill-color": ["case", ["boolean", ["feature-state", "sel"], false], "#C35933", ["boolean", ["feature-state", "hover"], false], "#C35933", "#1f4d3a"], "fill-opacity": ["case", ["boolean", ["feature-state", "sel"], false], 0.22, ["boolean", ["feature-state", "hover"], false], 0.14, 0.07] } },
            { id: "line", type: "line", source: "reg", paint: { "line-color": ["case", ["boolean", ["feature-state", "sel"], false], "#C35933", "#1f4d3a"], "line-width": ["case", ["boolean", ["feature-state", "sel"], false], 2.2, 0.8], "line-opacity": 0.75 } },
          ],
        },
      });
      m.on("mousemove", "fill", (e) => { const g = e.features?.[0]?.properties?.g as string | undefined; setHover(g ?? null); m.getCanvas().style.cursor = g ? "pointer" : ""; });
      m.on("mouseleave", "fill", () => { setHover(null); m.getCanvas().style.cursor = ""; });
      m.on("click", "fill", (e) => { const g = e.features?.[0]?.properties?.g as string | undefined; if (g) setSel(g); });
      for (const r of ATLAS_REGIONS) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "atlas-marker"; b.setAttribute("aria-label", r.name); b.dataset.region = r.id;
        b.innerHTML = `<span class="atlas-dot"></span><span class="atlas-label">${r.name}</span>`;
        b.addEventListener("mouseenter", () => setHover(r.id)); b.addEventListener("mouseleave", () => setHover(null)); b.addEventListener("click", () => setSel(r.id));
        markers.current.set(r.id, new ml.Marker({ element: b }).setLngLat(r.marker).addTo(m));
      }
      map.current = m;
    })();
    return () => { cancelled = true; map.current?.remove(); map.current = null; markers.current.clear(); };
  }, [features]);

  // états de survol et de sélection : contours et marqueurs
  useEffect(() => {
    const m = map.current; if (!m || !m.getSource("reg")) return;
    for (const f of features) { const g = ATLAS_REGIONS.find((r) => r.codes.includes(f.properties.code))?.id; m.setFeatureState({ source: "reg", id: f.properties.code }, { hover: g === hover, sel: g === sel }); }
    markers.current.forEach((mk, id) => { const n = mk.getElement(); n.classList.toggle("is-hover", id === hover); n.classList.toggle("is-sel", id === sel); });
  }, [hover, sel, features]);

  // sélection : la carte cadre la région ; retour : la France entière
  useEffect(() => {
    const m = map.current; if (!m) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!region) { m.fitBounds(FRANCE, { padding: 24, duration: reduce ? 0 : 500 }); return; }
    const pts = features.filter((f) => region.codes.includes(f.properties.code)).flatMap((f) => (f.geometry.type === "Polygon" ? f.geometry.coordinates : f.geometry.coordinates.flat()).flat());
    if (!pts.length) return;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    m.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], { padding: 48, duration: reduce ? 0 : 500 });
  }, [region, features]);

  useEffect(() => { const f = (e: Event) => { const [lng, lat, z] = (e as CustomEvent<[number, number, number]>).detail; const g = features.length ? regionAt([lng, lat], features) : null; if (g) setSel(g); else map.current?.flyTo({ center: [lng, lat], zoom: Math.min(z, 9) }); }; addEventListener("atlas:fly", f); return () => removeEventListener("atlas:fly", f); }, [features]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") setSel(null); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, []);
  // vignette de survol persistante : son contenu change en place, elle apparaît et disparaît en fondu (pas de remontage)
  const [lastPeek, setLastPeek] = useState<string | null>(null);
  useEffect(() => { if (hover) setLastPeek(hover); }, [hover]);
  const peek = ATLAS_REGIONS.find((r) => r.id === (hover ?? lastPeek)) ?? null, peekOn = !!hover && !sel;

  return (
    <section className="atlas bg-[#F6F3EA]" aria-labelledby="atlas-titre" data-atlas>
      <div className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-6 sm:pt-14 lg:pb-24 lg:pt-20">
        <div className="grid gap-3 sm:gap-6 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-7">
            <p className="text-[0.8125rem] font-medium text-[#A94A28]">Atlas outdoor</p>
            <h2 id="atlas-titre" className="atlas-title mt-3 font-[family-name:var(--font-serif)] text-[2rem] font-normal leading-[1.02] tracking-[-0.02em] text-ink-950 sm:text-6xl">La France, <span className="text-[#A94A28]">territoire par territoire</span>.</h2>
          </div>
          <p className="max-w-md text-sm leading-relaxed text-ink-600 sm:text-[0.9375rem] lg:col-span-5 lg:justify-self-end">Survolez une région pour la découvrir, sélectionnez-la pour voir les parcours, itinéraires et événements réellement présents sur Crête.</p>
        </div>

        <div role="tablist" aria-label="Catégories" className="-mx-4 mt-5 flex gap-1 overflow-x-auto border-b border-ink-900/10 px-4 sm:mx-0 sm:mt-10 sm:px-0">
          {([["tous", "Tout"], ...ATLAS_CATEGORIES] as [AtlasCategory | "tous", string][]).map(([id, l]) => (
            <button key={id} role="tab" aria-selected={cat === id} onClick={() => setCat(id)} className={clsx("relative h-12 shrink-0 px-4 text-sm font-medium transition-colors", cat === id ? "text-ink-950 after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:bg-[#C35933]" : "text-ink-500 hover:text-ink-900")}>{l}</button>
          ))}
        </div>

        {/* mobile : régions en boutons horizontaux */}
        <div className="-mx-4 mt-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:hidden" aria-label="Régions">
          {ATLAS_REGIONS.map((r) => <button key={r.id} onClick={() => setSel(r.id)} aria-pressed={sel === r.id} className={clsx("h-10 shrink-0 rounded-lg border px-3 text-sm font-medium transition-colors", sel === r.id ? "border-[#C35933] bg-[#C35933] text-white" : "border-ink-900/12 bg-white text-ink-700")}>{r.name}</button>)}
        </div>

        <div className="mt-4 grid gap-6 lg:mt-8 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:gap-8">
          <div className="relative h-[58vh] min-h-[20rem] overflow-hidden rounded-[20px] bg-[#efe9dc] ring-1 ring-ink-900/8 lg:sticky lg:top-24 lg:h-[calc(100vh-8rem)] lg:max-h-[46rem]">
            <div ref={el} className="size-full" role="region" aria-label="Carte des régions de France métropolitaine" />
            {peek && (
              <div aria-hidden={!peekOn} className={clsx("pointer-events-none absolute bottom-4 left-4 hidden w-72 overflow-hidden rounded-2xl bg-white shadow-lift ring-1 ring-ink-900/8 transition-[opacity,translate] duration-200 ease-out sm:block", peekOn ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0")}>
                <div className="relative aspect-[16/9]"><div key={peek.photo} className="atlas-fade absolute inset-0"><Photo id={peek.photo} sizes="288px" /></div></div>
                <div className="p-4"><p className="font-[family-name:var(--font-serif)] text-xl leading-tight">{peek.name}</p><p className="mt-1 text-xs text-ink-500">{peek.places.join(" · ")}</p><p className="mt-2 text-xs font-medium text-ink-800">{count(peek.id)} contenu(s) sur Crête</p></div>
              </div>
            )}
          </div>

          <aside className="min-w-0" aria-live="polite">
            {!region ? (
              <div className="atlas-panel">
                <div className="relative aspect-[4/3] overflow-hidden rounded-[20px]"><Photo id="hero" sizes="(min-width:1024px) 40vw, 100vw" /><div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 to-transparent p-4"><Credit id="hero" light /></div></div>
                <p className="mt-6 text-sm text-ink-500">Cirque de Gavarnie, Hautes-Pyrénées</p>
                <h3 className="mt-2 font-[family-name:var(--font-serif)] text-3xl font-normal leading-tight text-ink-950">Choisissez un territoire</h3>
                <ul className="mt-5 hidden divide-y divide-ink-900/8 border-y border-ink-900/8 lg:block">
                  {ATLAS_REGIONS.map((r) => <li key={r.id}><button onClick={() => setSel(r.id)} onMouseEnter={() => setHover(r.id)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(r.id)} onBlur={() => setHover(null)} className="group flex w-full items-center justify-between gap-3 py-3 text-left text-[0.9375rem] text-ink-800 transition-colors hover:text-[#A94A28]"><span>{r.name}</span><span className="flex items-center gap-3 text-xs text-ink-500 tabular-nums">{count(r.id)}<ArrowRight className="size-4 text-ink-400 transition-colors group-hover:text-[#A94A28]" /></span></button></li>)}
                </ul>
              </div>
            ) : (
              <div className="atlas-panel">
                <button onClick={() => setSel(null)} className="mb-4 inline-flex min-h-10 items-center gap-2 text-sm font-medium text-ink-700 transition-colors hover:text-[#A94A28]"><ArrowLeft className="size-4" />Retour à la carte</button>
                <div className="relative aspect-[16/10] overflow-hidden rounded-[20px] bg-ink-100"><div key={region.photo} className="atlas-fade absolute inset-0"><Photo id={region.photo} sizes="(min-width:1024px) 40vw, 100vw" priority /></div><div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 to-transparent p-5 pt-16"><p className="text-sm text-white/85">{region.caption}</p><Credit id={region.photo} light /></div></div>
                <h3 className="mt-6 font-[family-name:var(--font-serif)] text-4xl font-normal leading-tight text-ink-950">{region.name}</h3>
                <p className="mt-2 text-sm text-ink-600">{region.places.join(" · ")}</p>
                <div className="mt-5 flex flex-wrap gap-3">
                  <Link href={`/explorer/?lng=${region.marker[0]}&lat=${region.marker[1]}&z=7`} className="inline-flex h-11 items-center gap-2 rounded-[10px] bg-[#A94A28] px-5 text-sm font-medium text-white transition-colors hover:bg-[#8d3d20]"><Mountain className="size-4" />Explorer les parcours</Link>
                  <Link href="/evenements" className="inline-flex h-11 items-center gap-2 rounded-[10px] border border-ink-900/15 bg-white px-5 text-sm font-medium text-ink-900 transition-colors hover:border-ink-900/30"><CalendarDays className="size-4" />Événements</Link>
                </div>
                <h4 className="mt-8 border-t border-ink-900/10 pt-5 text-sm font-medium text-ink-500">{regionItems.length ? `${regionItems.length} contenu(s) sur Crête` : "Aucun contenu publié dans cette région pour l'instant"}</h4>
                <ul className="mt-2 divide-y divide-ink-900/8">
                  {regionItems.map((i) => (
                    <li key={i.key}><Link href={i.href} className="group grid grid-cols-[4.5rem_minmax(0,1fr)] gap-4 py-4">
                      <span className="relative h-16 overflow-hidden rounded-xl"><Photo id={region.photo} sizes="72px" /></span>
                      <span className="min-w-0">
                        <span className="text-xs text-ink-500">{i.kind === "evenement" ? `Événement${i.date ? ` · ${new Date(`${i.date}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}` : ""}` : i.kind === "itineraire" ? "Itinéraire de référence" : "Parcours"}</span>
                        <span className="mt-1 block font-medium leading-snug text-ink-950 transition-colors group-hover:text-[#A94A28]">{i.name}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-500"><span className="inline-flex items-center gap-1"><MapPin className="size-3" />{i.place}</span>{i.distanceM ? <span className="inline-flex items-center gap-1 tabular-nums"><TrendingUp className="size-3" />{fmtKm(i.distanceM)}{i.gainM ? ` · ${fmtM(i.gainM)} D+` : ""}</span> : null}</span>
                        {i.text && <span className="mt-1 line-clamp-2 block text-sm text-ink-600">{i.text}</span>}
                      </span>
                    </Link></li>
                  ))}
                </ul>
              </div>
            )}
          </aside>
        </div>
      </div>
    </section>
  );
}
