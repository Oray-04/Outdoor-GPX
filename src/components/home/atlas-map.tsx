"use client";
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import type { Map as MLMap, Marker } from "maplibre-gl";
import { BASEMAPS } from "@/lib/basemaps";
import { BASE } from "@/lib/url";
import { MAP_LOCALE } from "@/components/map/use-map";
import { ATLAS_REGIONS, type RegionFeature } from "@/lib/atlas";

const FRANCE: [number, number, number, number] = [-5.4, 41.2, 9.8, 51.2];

/** Vue figée : sur grand écran, la France prend toute la hauteur et se cale à droite, la Corse juste avant le fondu du bord ; la gauche reste au titre. */
const padding = ({ clientWidth: w, clientHeight: h }: HTMLElement) => {
  if (w < 768) return 12;
  const right = w * 0.065 + Math.max(0, w - 1280) * 0.2, france = (h - 48) * 1.04; // 1,04 : largeur / hauteur de la France à l'écran
  return { left: Math.max(0, w - right - france), right, top: 24, bottom: 24 };
};

interface Props {
  features: RegionFeature[]; sel: string | null; hover: string | null;
  onSelect: (id: string) => void; onHover: (id: string | null) => void;
  /** Carte créée (ou null quand elle est détruite) : pour y projeter un tracé. */
  onMap?: (m: MLMap | null) => void;
  /** Vue figée sur la France entière : ni zoom, ni déplacement, la page défile normalement au-dessus. L'appelant affiche la mention des sources. */
  fixed?: boolean;
}

/** Carte des régions de France (contours réels, fond IGN atténué) : survol et sélection d'une région, à la souris, au doigt ou au clavier. */
export function AtlasMap({ features, sel, hover, onSelect, onHover, onMap, fixed = false }: Props) {
  const el = useRef<HTMLDivElement>(null), map = useRef<MLMap | null>(null), markers = useRef<Map<string, Marker>>(new Map());
  const cb = useRef({ onSelect, onHover, onMap }); useEffect(() => { cb.current = { onSelect, onHover, onMap }; });
  const [failed, setFailed] = useState(false), [ready, setReady] = useState(false); // contours chargés : la sélection de départ peut s'afficher
  const region = ATLAS_REGIONS.find((r) => r.id === sel) ?? null;

  // carte : fond IGN atténué + contours réels des régions
  useEffect(() => {
    if (!features.length || map.current) return;
    let cancelled = false;
    (async () => {
      const ml = await import("maplibre-gl");
      ml.setWorkerUrl(`${location.origin}${BASE}/maplibre/maplibre-gl-worker.mjs`);
      if (cancelled || !el.current) return;
      const m = new ml.Map({
        container: el.current, locale: MAP_LOCALE, attributionControl: fixed ? false : { compact: true }, cooperativeGestures: !fixed, dragPan: !fixed, scrollZoom: !fixed, doubleClickZoom: !fixed, touchZoomRotate: !fixed, touchPitch: !fixed, dragRotate: !fixed, keyboard: !fixed, boxZoom: !fixed, bounds: FRANCE, fitBoundsOptions: { padding: fixed ? padding(el.current) : 24 }, minZoom: fixed ? 3 : 4, maxZoom: 9,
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
      m.on("mousemove", "fill", (e) => { const g = e.features?.[0]?.properties?.g as string | undefined; cb.current.onHover(g ?? null); m.getCanvas().style.cursor = g ? "pointer" : ""; });
      m.on("mouseleave", "fill", () => { cb.current.onHover(null); m.getCanvas().style.cursor = ""; });
      m.on("click", "fill", (e) => { const g = e.features?.[0]?.properties?.g as string | undefined; if (g) cb.current.onSelect(g); });
      for (const r of ATLAS_REGIONS) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "atlas-marker"; b.setAttribute("aria-label", r.name); b.dataset.region = r.id;
        b.innerHTML = `<span class="atlas-dot"></span><span class="atlas-label">${r.name}</span>`;
        b.addEventListener("mouseenter", () => cb.current.onHover(r.id)); b.addEventListener("mouseleave", () => cb.current.onHover(null)); b.addEventListener("click", () => cb.current.onSelect(r.id));
        markers.current.set(r.id, new ml.Marker({ element: b }).setLngLat(r.marker).addTo(m));
      }
      m.once("style.load", () => setReady(true)); // sans attendre les tuiles
      if (fixed) m.on("resize", () => m.fitBounds(FRANCE, { padding: padding(m.getContainer()), duration: 0 }));
      map.current = m; cb.current.onMap?.(m);
    })().catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; map.current?.remove(); map.current = null; markers.current.clear(); setReady(false); cb.current.onMap?.(null); };
  }, [features, fixed]);

  // états de survol et de sélection : contours et marqueurs
  useEffect(() => {
    const m = map.current; if (!m || !m.getSource("reg")) return;
    for (const f of features) { const g = ATLAS_REGIONS.find((r) => r.codes.includes(f.properties.code))?.id; m.setFeatureState({ source: "reg", id: f.properties.code }, { hover: g === hover, sel: g === sel }); }
    markers.current.forEach((mk, id) => { const n = mk.getElement(); if (fixed) n.setAttribute("aria-pressed", String(id === sel)); n.classList.toggle("is-hover", id === hover); n.classList.toggle("is-sel", id === sel); });
  }, [hover, sel, features, fixed, ready]);

  // sélection : la carte cadre la région ; retour : la France entière
  useEffect(() => {
    const m = map.current; if (!m || fixed) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!region) { m.fitBounds(FRANCE, { padding: 24, duration: reduce ? 0 : 500 }); return; }
    const pts = features.filter((f) => region.codes.includes(f.properties.code)).flatMap((f) => (f.geometry.type === "Polygon" ? f.geometry.coordinates : f.geometry.coordinates.flat()).flat());
    if (!pts.length) return;
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    m.fitBounds([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], { padding: 48, duration: reduce ? 0 : 500 });
  }, [region, features, fixed]);

  // sans WebGL : pas de carte, les régions restent proposées en liste
  if (failed && fixed) return (
    <div role="group" aria-label="Régions de France métropolitaine" className="flex size-full flex-wrap content-center gap-2 overflow-y-auto p-4 md:pl-[52%]">
      {ATLAS_REGIONS.map((r) => <button key={r.id} type="button" aria-pressed={r.id === sel} onClick={() => onSelect(r.id)} className={clsx("min-h-11 rounded-lg border px-4 text-sm font-medium transition-colors", r.id === sel ? "border-ember-600 bg-ember-600 text-white" : "border-ink-900/12 bg-white text-ink-700")}>{r.name}</button>)}
    </div>
  );
  return <div ref={el} className="size-full" role="region" aria-label="Carte des régions de France métropolitaine" />;
}
