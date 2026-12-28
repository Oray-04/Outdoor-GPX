"use client";
import { useScrollFade } from "@/components/ui/scroll-row";
import { undoable, ask } from "@/components/ui/feedback";
import { scrollBehavior } from "@/lib/spring";
import { RunnerMapPanel } from "./runner-map";
import { DraftProvider, SaveBar, SaveButton, useDraft, useSectionDraft } from "./section-draft";
import { SECTIONS } from "@/lib/section-draft";
import { Field, RequiredLegend, filled } from "@/components/ui/field";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { GeoJSONSource, Marker, Popup } from "maplibre-gl";
import { Pencil, ArrowLeft, Plus, Trash2, FileDown, Printer, Users, X, UserPlus, Check, Flag, FlagTriangleRight, MapPinned, ArrowRight, CircleAlert, CircleDashed, ChevronDown, Loader2, Sheet, Eye } from "lucide-react";
import clsx from "clsx";
import { useMap } from "@/components/map/use-map";
import { LayerControl } from "@/components/map/layer-control";
import { MapFrame } from "@/components/map/map-frame";
import { PoiPanel, fmtCoords, isTouchScreen, revealOnMap, usePoiMove, type PanelAction } from "@/components/map/poi-move";
import { PoiIcon } from "@/components/ui/poi-icon";
import { poiPinSvg } from "@/lib/poi-icons";
import { routeMarkerSvg } from "@/lib/route-markers";
import { Button, ButtonLink } from "@/components/ui/button";
import { eventsRepo, routesRepo, syncEventsWithRoutes } from "@/lib/repo";
import { POST_KINDS, passageTable, raceFactsFromRoute, raceOutOfSync, POST_ICON, POST_COLOR, postNumbers, postLabel, volunteersAt, assignVolunteer, addVolunteerAt, cleanAssignments, postsOfRace, postRaceIds, postStatus, POST_STATUS, staffing, runnersAt, type PostStatus, type EventModel, type Post, type PostKind, type Volunteer } from "@/lib/events";
import { KIND_TO_POI, STAFF_DEFAULT, commonCandidates, groupVolunteers, trackCandidates, isEndpoint, mergeEndpoints, mergePoiPlan, placeOn, poiPostId, routesWithPoi, splitEndpoint } from "@/lib/poi-sync";
import { estimateMinutes } from "@/lib/sports";
import { bboxOf } from "@/lib/geo";
import { download, safeName } from "@/lib/formats";
import { logisticsMapsPdf, passagePdf, volunteersPdf } from "@/lib/logistics-pdf";
import { volunteersCsv } from "@/lib/volunteers-csv";
import { uid, type Poi } from "@/lib/types";
import { logisticsHref, manageHref } from "@/lib/url";

const inp = "h-10 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm";
export type P = { ev: EventModel; save: (fn: (e: EventModel) => EventModel) => void };

/** Sous-onglets : mêmes pastilles partout. */
export function Tabs<T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: [T, string][]; label: string }) {
  const ref = useScrollFade<HTMLDivElement>();
  return <div ref={ref} role="tablist" aria-label={label} data-seg className="scroll-row flex w-fit max-w-full gap-1 rounded-lg bg-ink-100 p-1">{items.map(([k, l]) => <button key={k} role="tab" type="button" aria-selected={value === k} onClick={() => onChange(k)} className={clsx("shrink-0 rounded-lg px-4 py-2 text-sm font-medium transition-[color,background-color,border-color,opacity,transform]", value === k ? "bg-white text-ink-900 shadow-sm" : "text-ink-600 hover:text-ink-900")}>{l}</button>)}</div>;
}

/**
 * Cohérence des données, quel que soit l'écran ouvert : courses réalignées sur leur parcours s'il a changé,
 * postes réalignés sur les POI partagés du parcours (départ / arrivée compris), fiches bénévoles dont le poste a disparu remises à « non affecté ».
 */
export function Consistency({ ev, save }: P) {
  const routes = routesRepo.useAll();
  const opened = useRef(false);
  const check = () => {
    const stale = ev.races.filter((r) => { const rt = r.routeId ? routes.find((x) => x.id === r.routeId) : null; return rt && raceOutOfSync(r, rt.coords); });
    const orphan = cleanAssignments(ev) !== ev;
    if (stale.length || orphan) save((e) => cleanAssignments({ ...e, races: e.races.map((r) => { const rt = stale.some((x) => x.id === r.id) ? routes.find((x) => x.id === r.routeId) : null; return rt ? { ...r, ...raceFactsFromRoute(rt.coords) } : r; }) }));
    syncEventsWithRoutes(); // idempotent : n'écrit que si un poste doit suivre son POI
  };
  const latest = useRef(check); latest.current = check;
  // Un autre onglet enregistre le parcours puis l'événement : agir entre les deux réécrirait l'ancien événement par-dessus le nouveau.
  // Première vérification immédiate, les suivantes une fois les écritures arrivées.
  useEffect(() => {
    if (!opened.current) { opened.current = true; latest.current(); return; }
    const t = setTimeout(() => latest.current(), 400); return () => clearTimeout(t);
  }, [ev, routes]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export function PostIcon({ kind, size = 28 }: { kind: PostKind; size?: number }) {
  const ic = POST_ICON[kind];
  if (ic === "start" || ic === "finish") { const I = ic === "start" ? FlagTriangleRight : Flag; return <span className="inline-grid shrink-0 place-items-center rounded-[30%] text-white shadow-sm ring-1 ring-black/10" style={{ width: size, height: size, background: POST_COLOR[kind] }} role="img" aria-label={POST_KINDS[kind].label}><I style={{ width: size * 0.58, height: size * 0.58 }} /></span>; }
  return <PoiIcon type={ic} size={size} />;
}
/** Marqueur de carte d'un poste : épingle du site, numéro du poste, bénévoles affectés / nécessaires. */
function postMarkerEl(kind: PostKind, n: number, staff: string, statusColor: string, selected: boolean, auto: boolean, title: string): HTMLButtonElement {
  const ic = POST_ICON[kind], b = document.createElement("button"); b.type = "button"; b.className = "group relative block cursor-pointer bg-transparent p-0 leading-none"; b.title = title; b.setAttribute("aria-label", title); b.dataset.post = kind;
  const inner = document.createElement("span"); inner.className = "block origin-bottom transition-transform duration-150" + (selected ? " scale-110 drop-shadow-[0_0_0_2px_#0a1514]" : "");
  inner.innerHTML = ic === "start" || ic === "finish" ? routeMarkerSvg(ic, 44) : poiPinSvg(ic, 34);
  const num = document.createElement("span"); num.className = "absolute -left-2 -top-1.5 grid min-w-[1.15rem] place-items-center rounded-full border border-white bg-ink-950 px-1 text-[10px] font-medium leading-[1.05rem] text-white shadow"; num.textContent = String(n); num.dataset.num = "1";
  const c = document.createElement("span"); c.className = "absolute -right-3 -top-1.5 rounded-full border border-white px-1 text-[10px] font-medium leading-[1.05rem] text-white shadow"; c.style.background = statusColor; c.textContent = staff; c.dataset.staff = "1";
  b.append(inner, num, c);
  if (auto) { const a = document.createElement("span"); a.className = "absolute -bottom-1 left-1/2 size-2 -translate-x-1/2 rounded-full border border-white bg-sage-400"; a.title = "Poste proposé, à vérifier"; b.append(a); }
  return b;
}

export function Logistics({ ev, save }: P) {
  const space = useDraft(), routes = space.routes;
  const [raceId, setRaceId] = useState(ev.races[0]?.id ?? "");
  const race = ev.races.find((r) => r.id === raceId) ?? ev.races[0];
  const route = race?.routeId ? routes.find((r) => r.id === race.routeId) : undefined;
  const hasRoute = !!route && route.coords.length > 1;
  const palette = (Object.keys(POST_KINDS) as PostKind[]).filter((k) => !hasRoute || !isEndpoint(k));
  const [kind, setKind] = useState<PostKind>("ravito");
  const kindsRef = useScrollFade<HTMLDivElement>(), fullKindsRef = useScrollFade<HTMLDivElement>();
  const kindChips = palette.map((k) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)} className={clsx("inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md border py-1 pl-1 pr-3 text-xs font-medium transition-[color,background-color,border-color,opacity,transform]", kind === k ? "border-pine-700 bg-pine-700 text-white" : "border-ink-200 bg-white text-ink-700 hover:border-ink-400")}><PostIcon kind={k} size={22} />{POST_KINDS[k].label}</button>);
  const [msg, setMsg] = useState<string | null>(null);
  const posts = useMemo(() => (race ? postsOfRace(ev.posts, race.id) : []).sort((a, b) => a.km - b.km), [ev.posts, race]); // y compris les postes communs à plusieurs parcours
  const { el, map, ml, ready } = useMap({ preserveBuffer: true });
  const marks = useRef<Marker[]>([]); const popup = useRef<Popup | null>(null); const markOf = useRef(new Map<string, Marker>());
  const [sel, setSel] = useState<string | null>(null); const [newName, setNewName] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<"tous" | PostStatus>("tous");
  const [editIns, setEditIns] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const clickRef = useRef<(lng: number, lat: number) => void>(() => {});
  const moveRef = useRef<(p: Post, lng: number, lat: number) => void>(() => {});

  const routeOf = (id: string) => space.allRoutes().find((r) => r.id === id);
  const routeNow = () => (race?.routeId ? routeOf(race.routeId) : undefined); // lecture fraîche avant chaque écriture
  /** Écrit les POI du parcours : la logistique de tous les événements qui l'utilisent est réalignée aussitôt (POI partagés). */
  const writeRoute = (routeId: string | undefined, fn: (pois: Poi[]) => Poi[]) => { const rt = routeId ? routeOf(routeId) : undefined; if (!rt) return false; space.setPois(rt.id, fn(rt.pois ?? [])); return true; };
  const writePois = (fn: (pois: Poi[]) => Poi[]) => writeRoute(race?.routeId, fn);
  // parcours distincts de l'événement (deux courses sur le même parcours n'en font qu'un)
  const eventRoutes = useMemo(() => { const m = new Map<string, { routeId: string; name: string; races: string[] }>(); for (const r of ev.races) { const rt = r.routeId ? routes.find((x) => x.id === r.routeId) : undefined; if (!rt || rt.coords.length < 2) continue; const cur = m.get(rt.id) ?? { routeId: rt.id, name: rt.name, races: [] }; cur.races.push(r.label); m.set(rt.id, cur); } return [...m.values()]; }, [ev.races, routes]);
  /** POI commun : ajoute ou retire ce point d'un autre parcours (même fiche, même poste, même équipe). */
  const setOnRoute = (p: Post, routeId: string, on: boolean) => {
    const src = routes.find((r) => r.pois.some((q) => q.id === p.poiId)), poi = src?.pois.find((q) => q.id === p.poiId); if (!poi) return;
    const holders = routesWithPoi(routes, p.poiId!);
    if (on) {
      for (const h of holders) if (!h.pois.find((q) => q.id === poi.id)?.common) writeRoute(h.id, (ps) => ps.map((q) => (q.id === poi.id ? { ...q, common: true } : q)));
      writeRoute(routeId, (ps) => (ps.some((q) => q.id === poi.id) ? ps : [...ps, { ...poi, common: true }]));
      setMsg(`« ${poi.name} » est maintenant commun au parcours « ${routes.find((r) => r.id === routeId)?.name} » : un seul poste, une seule équipe.`);
    } else {
      if (holders.length <= 1) return;
      writeRoute(routeId, (ps) => ps.filter((q) => q.id !== poi.id));
      if (holders.length === 2) { const last = holders.find((h) => h.id !== routeId)!; writeRoute(last.id, (ps) => ps.map((q) => (q.id === poi.id ? { id: q.id, type: q.type, name: q.name, lng: q.lng, lat: q.lat } : q))); }
      setMsg(`« ${poi.name} » retiré du parcours « ${routes.find((r) => r.id === routeId)?.name} » ; il reste sur les autres parcours.`);
    }
  };
  const setCommon = async (p: Post, on: boolean) => {
    const holders = routesWithPoi(routes, p.poiId!);
    if (on) { for (const h of holders) writeRoute(h.id, (ps) => ps.map((q) => (q.id === p.poiId ? { ...q, common: true } : q))); return; }
    const keep = race?.routeId && holders.some((h) => h.id === race.routeId) ? race.routeId : holders[0]?.id;
    if (holders.length > 1 && !(await ask(`Ne plus partager « ${p.name} » ?\n\nIl sera retiré de ${holders.length - 1} autre(s) parcours et restera seulement sur « ${routes.find((r) => r.id === keep)?.name} ».`, { confirm: "Confirmer", danger: false }))) return;
    for (const h of holders) if (h.id !== keep) writeRoute(h.id, (ps) => ps.filter((q) => q.id !== p.poiId));
    writeRoute(keep, (ps) => ps.map((q) => (q.id === p.poiId ? { id: q.id, type: q.type, name: q.name, lng: q.lng, lat: q.lat } : q)));
  };
  const upd = (id: string, patch: Partial<Post>) => save((e) => ({ ...e, posts: e.posts.map((p) => (p.id === id ? { ...p, ...patch } : p)) }));

  // écran tactile : toucher un poste ouvre son panneau ; il ne se déplace qu'avec « Déplacer », puis « Valider »
  const [panelId, setPanelId] = useState<string | null>(null), [panelNote, setPanelNote] = useState<string | null>(null);
  const poiMove = usePoiMove({
    map, ml,
    resolve: (id, lng, lat) => {
      const p = posts.find((x) => x.id === id), rt = routeNow(); if (!p || !rt || rt.coords.length < 2) return { lng: +lng.toFixed(6), lat: +lat.toFixed(6) };
      const at = placeOn(rt.coords, p.kind, lng, lat); return { lng: at.lng, lat: at.lat, info: `km ${at.km.toFixed(1).replace(".", ",")}, ${at.offTrackM ? `à ${at.offTrackM} m du tracé` : "sur le tracé"}` };
    },
    onValidate: (id, lng, lat) => { const p = posts.find((x) => x.id === id); if (!p) return; moveRef.current(p, lng, lat); setPanelNote("Nouvelle position validée. Touchez « Enregistrer » pour la conserver."); },
  });
  const panelPost = panelId ? posts.find((p) => p.id === panelId) : undefined;
  const closePanel = () => { poiMove.cancel(); setPanelId(null); setPanelNote(null); };
  useEffect(() => { if (panelId && !panelPost) closePanel(); }, [panelId, !!panelPost]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { closePanel(); }, [raceId]); // eslint-disable-line react-hooks/exhaustive-deps

  clickRef.current = (lng, lat) => {
    if (poiMove.tap(lng, lat)) return;
    if (panelPost) { closePanel(); return; } // premier appui hors du panneau : il se ferme, sans poser de poste
    if (!race) return;
    const rt = routeNow();
    if (rt && rt.coords.length > 1 && !isEndpoint(kind)) {
      const at = placeOn(rt.coords, kind, lng, lat), id = uid(), n = posts.filter((p) => p.kind === kind).length + 1;
      if (writePois((pois) => [...pois, { id, type: KIND_TO_POI[kind]!, name: `${POST_KINDS[kind].label} ${n}`, lng: at.lng, lat: at.lat }])) {
        setSel(poiPostId(race.id, id));
        setMsg(`${POST_KINDS[kind].label} ${n} placé ${at.offTrackM ? `à ${at.offTrackM} m du tracé` : "sur le tracé"} (km ${at.km.toFixed(1).replace(".", ",")}). Il figure aussi dans les points d'intérêt du parcours « ${rt.name} ». Glissez le marqueur pour l'ajuster.`);
      }
      return;
    }
    // course sans parcours lié : poste seul, kilomètre saisi à la main (ancien fonctionnement)
    const n = posts.filter((p) => p.kind === kind).length + 1;
    save((e) => ({ ...e, posts: [...e.posts, { id: uid(), raceId: race.id, kind, name: `${POST_KINDS[kind].label} ${n}`, km: 0, lng: +lng.toFixed(6), lat: +lat.toFixed(6), staffNeeded: STAFF_DEFAULT[kind], note: "" }] }));
    setMsg("Course sans parcours lié : kilomètre à saisir à la main. Liez un parcours à la course pour partager les postes avec lui.");
  };
  moveRef.current = (p, lng, lat) => {
    const rt = routeNow();
    if (rt && rt.coords.length > 1 && p.poiId) {
      const at = placeOn(rt.coords, p.kind, lng, lat);
      if (writePois((pois) => pois.map((q) => (q.id === p.poiId ? { ...q, lng: at.lng, lat: at.lat } : q)))) setMsg(`« ${p.name} » déplacé ${at.offTrackM ? `à ${at.offTrackM} m du tracé` : "sur le tracé"} (km ${at.km.toFixed(1).replace(".", ",")}) — parcours mis à jour à l'enregistrement.`);
      return;
    }
    if (rt && rt.coords.length > 1 && isEndpoint(p.kind)) {
      const at = placeOn(rt.coords, p.kind, lng, lat);
      upd(p.id, { lng: at.lng, lat: at.lat, km: at.km, offTrackM: at.offTrackM, pinned: true });
      setMsg(`${POST_KINDS[p.kind].label} déplacé à la main : il n'est plus recalé sur le parcours (bouton « Recaler » pour revenir à l'extrémité du tracé).`);
      return;
    }
    upd(p.id, { lng: +lng.toFixed(6), lat: +lat.toFixed(6) });
  };
  const rename = (p: Post) => {
    const v = draft[p.id]; if (v == null) return;
    const n = v.replace(/\s+/g, " ").trim() || POST_KINDS[p.kind].label;
    if (n !== p.name) { if (p.poiId && routeNow()) writePois((pois) => pois.map((q) => (q.id === p.poiId ? { ...q, name: n } : q))); else upd(p.id, { name: n }); }
    setDraft((d) => { const x = { ...d }; delete x[p.id]; return x; });
  };
  const remove = async (p: Post) => {
    const vols = volunteersAt(ev, p.id), rt = routeNow();
    if (p.poiId && rt) {
      const holders = routesWithPoi(space.allRoutes(), p.poiId);
      if (!(await ask(`Supprimer « ${p.name} » ?\n\nCe point est partagé avec ${holders.length > 1 ? `les parcours ${holders.map((h) => `« ${h.name} »`).join(", ")}` : `le parcours « ${rt.name} »`} : il en sera retiré${vols.length ? `, et ${vols.length} bénévole(s) seront remis à « non affecté » (fiches conservées)` : ""}.${holders.length > 1 ? "\n\nPour le retirer d'un seul parcours, décochez ce parcours dans « Commun à plusieurs parcours »." : ""}`, { confirm: "Supprimer", danger: true }))) return;
      for (const h of holders) writeRoute(h.id, (pois) => pois.filter((q) => q.id !== p.poiId));
    } else save((e) => ({ ...e, posts: e.posts.filter((x) => x.id !== p.id), volunteers: e.volunteers.map((v) => (v.postId === p.id ? { ...v, postId: "" } : v)) }));
    if (sel === p.id) setSel(null);
  };
  const focus = (p: Post) => { setSel(p.id); const m = map.current; if (m && p.lng != null && p.lat != null) m.easeTo({ center: [p.lng, p.lat], zoom: Math.max(m.getZoom(), 14), duration: 500 }); };

  useEffect(() => {
    const m = map.current; if (!m || !ready) return;
    const h = (e: { lngLat: { lng: number; lat: number } }) => clickRef.current(e.lngLat.lng, e.lngLat.lat);
    m.on("click", h); return () => { m.off("click", h); };
  }, [ready, map]);

  const fitKey = `${route?.id}:${route?.coords.length}`;
  useEffect(() => {
    const m = map.current, lib = ml.current; if (!m || !lib || !ready) return;
    if (!m.getSource("rt")) {
      m.addSource("rt", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      m.addLayer({ id: "rt-c", type: "line", source: "rt", paint: { "line-color": "#fff", "line-width": 7 }, layout: { "line-cap": "round", "line-join": "round" } });
      m.addLayer({ id: "rt-l", type: "line", source: "rt", paint: { "line-color": "#f0612b", "line-width": 4 }, layout: { "line-cap": "round", "line-join": "round" } });
    }
    (m.getSource("rt") as GeoJSONSource).setData({ type: "FeatureCollection", features: route ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: route.coords.map((c) => [c[0], c[1]]) } }] : [] });
    if (route && route.coords.length > 1) { const b = bboxOf(route.coords); m.fitBounds([[b[0], b[1]], [b[2], b[3]]], { padding: 60, duration: 0, maxZoom: 15 }); }
  }, [fitKey, ready, map, ml]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const m = map.current, lib = ml.current; if (!m || !lib || !ready) return;
    marks.current.forEach((x) => x.remove()); marks.current = []; markOf.current.clear();
    posts.forEach((p, i) => {
      if (p.lng == null || p.lat == null) return;
      const vols = volunteersAt(ev, p.id), need = Math.max(0, p.staffNeeded);
      const b = postMarkerEl(p.kind, postNumbers(ev).get(p.id)?.n ?? i + 1, `${vols.length}/${need}`, POST_STATUS[postStatus(ev, p)].color, sel === p.id, !!p.auto, `Poste ${i + 1} — ${p.name} (km ${p.km})${p.offTrackM ? `, à ${p.offTrackM} m du tracé` : ""} : ${vols.length ? vols.map((v) => v.name).join(", ") : "aucun bénévole"}${p.auto ? " — proposé, à vérifier" : ""}${postRaceIds(ev.posts.find((x) => x.id === p.id) ?? p).length > 1 ? " — commun à plusieurs parcours" : ""}. Glisser pour déplacer.`);
      if (postRaceIds(ev.posts.find((x) => x.id === p.id) ?? p).length > 1) { const ring = document.createElement("span"); ring.className = "absolute -bottom-1.5 -right-2 rounded-full border border-white bg-glacier-600 px-1 text-[9px] font-medium leading-[0.95rem] text-white shadow"; ring.textContent = `×${postRaceIds(ev.posts.find((x) => x.id === p.id) ?? p).length}`; ring.title = "Commun à plusieurs parcours"; b.append(ring); }
      // grand écran : la fiche du poste (à côté de la carte) est amenée en vue ; petit écran : la carte reste en place (la fiche est dessous)
      b.addEventListener("click", (e) => { e.stopPropagation(); setSel(p.id); if (isTouchScreen()) { setPanelNote(null); setPanelId(p.id); requestAnimationFrame(() => requestAnimationFrame(() => revealOnMap(m, p.lng!, p.lat!))); return; } if (window.matchMedia("(min-width: 1024px)").matches) setTimeout(() => document.getElementById(`post-${p.id}`)?.scrollIntoView({ block: "nearest", behavior: scrollBehavior() }), 50); });
      // orientation : le marqueur pivote autour de sa pointe (le point exact du poste), indépendamment de l'orientation de la carte
      b.style.transformOrigin = "50% 100%";
      const mk = new lib.Marker({ element: b, anchor: "bottom", draggable: !isTouchScreen(), rotation: p.rotation ?? 0, rotationAlignment: "viewport" }).setLngLat([p.lng, p.lat]).addTo(m);
      mk.on("dragend", () => { const ll = mk.getLngLat(); moveRef.current(p, ll.lng, ll.lat); });
      marks.current.push(mk); markOf.current.set(p.id, mk);
    });
  }, [posts, ev.volunteers, sel, ready, map, ml]); // eslint-disable-line react-hooks/exhaustive-deps
  // Poignée de rotation du poste sélectionné : la faire glisser autour de l'épingle pour l'orienter (pas de 5°)
  useEffect(() => {
    const m = map.current, lib = ml.current; if (!m || !lib || !ready) return;
    const p = posts.find((x) => x.id === sel), mk = sel ? markOf.current.get(sel) : undefined;
    if (!p || !mk || p.lng == null || p.lat == null) return;
    const R = 54, place = (deg: number) => { const a = ((deg + 62) * Math.PI) / 180; return [R * Math.sin(a), -R * Math.cos(a)] as [number, number]; };
    const el = document.createElement("button"); el.type = "button"; el.dataset.rotate = "1"; el.title = "Faire pivoter le marqueur (glisser) — double-clic pour le redresser"; el.setAttribute("aria-label", `Faire pivoter le marqueur de ${p.name}`);
    el.className = "grid size-8 cursor-grab place-items-center rounded-full border-2 border-white bg-ink-950 text-white shadow-lift active:cursor-grabbing";
    el.style.touchAction = "none"; // au doigt : le geste fait tourner la poignée au lieu de faire défiler la page
    el.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>';
    let deg = p.rotation ?? 0;
    const hm = new lib.Marker({ element: el, anchor: "center", offset: place(deg) }).setLngLat([p.lng, p.lat]).addTo(m);
    const stop = (e: Event) => { e.stopPropagation(); };
    const move = (e: PointerEvent) => {
      const r = m.getCanvas().getBoundingClientRect(), q = m.project(mk.getLngLat()), dx = e.clientX - r.left - q.x, dy = e.clientY - r.top - q.y;
      deg = Math.round(((Math.atan2(dx, -dy) * 180) / Math.PI - 62) / 5) * 5; deg = ((deg + 540) % 360) - 180;
      mk.setRotation(deg); hm.setOffset(place(deg));
    };
    // la bulle du poste est seulement masquée pendant la rotation (la fermer désélectionnerait le poste)
    const bubble = (show: boolean) => { const e = popup.current?.getElement(); if (e) e.style.visibility = show ? "" : "hidden"; };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); m.dragPan.enable(); bubble(true); if (deg !== (p.rotation ?? 0)) upd(p.id, { rotation: deg || undefined }); };
    el.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); m.dragPan.disable(); bubble(false); window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up, { once: true }); });
    for (const t of ["mousedown", "touchstart", "click"]) el.addEventListener(t, stop);
    el.addEventListener("dblclick", (e) => { e.stopPropagation(); mk.setRotation(0); hm.setOffset(place(0)); deg = 0; upd(p.id, { rotation: undefined }); });
    return () => { hm.remove(); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); m.dragPan.enable(); };
  }, [sel, posts, ready, map, ml]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const m = map.current, lib = ml.current; if (!m || !lib || !ready) return;
    popup.current?.remove(); popup.current = null;
    if (panelId) return; // le panneau remplace la bulle
    const idx = posts.findIndex((x) => x.id === sel), p = posts[idx]; if (!p || p.lng == null || p.lat == null) return;
    const vols = volunteersAt(ev, p.id), box = document.createElement("div"); box.className = "text-sm";
    const h = document.createElement("div"); h.className = "font-medium"; h.textContent = `Poste ${idx + 1} — ${p.name}`;
    const k = document.createElement("div"); k.className = "text-xs text-gray-600"; k.textContent = `${POST_KINDS[p.kind].label} · km ${p.km}${p.offTrackM ? ` · ${p.offTrackM} m du tracé` : ""} · ${vols.length}/${p.staffNeeded} bénévole(s)`;
    const l = document.createElement("div"); l.className = "mt-1 text-xs"; l.textContent = vols.length ? vols.map((v) => v.name).join(", ") : "Aucun bénévole affecté";
    box.append(h, k, l);
    popup.current = new lib.Popup({ closeButton: true, closeOnClick: false, offset: 40 }).setLngLat([p.lng, p.lat]).setDOMContent(box).addTo(m);
    popup.current.on("close", () => setSel((x) => (x === p.id ? null : x)));
  }, [sel, posts, ev.volunteers, ready, map, ml, panelId]); // eslint-disable-line react-hooks/exhaustive-deps
  const autoN = posts.filter((p) => p.auto).length;
  const geo = () => space.allRoutes().map((r) => ({ id: r.id, name: r.name, coords: r.coords }));
  /** Cartes PDF cadrées sur chaque parcours et tous ses postes, même fond que la carte affichée. */
  const exportMaps = async (all: boolean) => {
    if (!race || busy) return; setBusy("Préparation de la carte…");
    try { download(`${safeName(ev.name)}-${all ? "cartes-logistique" : `${safeName(race.label)}-carte`}.pdf`, await logisticsMapsPdf(space.event(), all ? ev.races.filter((r) => r.routeId) : [race], geo(), { style: map.current?.getStyle(), progress: setBusy }), "application/pdf"); setMsg("Carte PDF téléchargée."); }
    catch { setMsg("Export de la carte impossible : le fond de carte n'a pas pu être chargé. Réessayez dans un instant."); } finally { setBusy(null); }
  };
  const exportVolunteers = async () => {
    if (busy) return; const cur = space.event(); setBusy("Préparation des fiches…");
    try { download(`${safeName(ev.name)}-benevoles.pdf`, await volunteersPdf(cur, cur.volunteers, geo(), { style: map.current?.getStyle(), progress: setBusy }), "application/pdf"); setMsg("Tableau d'affectation et fiches bénévoles téléchargés."); }
    catch { setMsg("Export des fiches impossible."); } finally { setBusy(null); }
  };

  // postes au même endroit sur plusieurs courses : proposés à la mutualisation (une seule équipe)
  const candidates = commonCandidates(ev);
  const onTrack = useMemo(() => trackCandidates(ev, routes), [ev, routes]);
  /** Rend un poste commun aux courses dont il est sur le tracé (même POI, même équipe). */
  const shareOnTracks = (c: { post: Post; raceIds: string[]; routeIds: string[] }) => {
    const p = c.post, labels = c.raceIds.map((id) => ev.races.find((r) => r.id === id)?.label).join(", ");
    for (const rid of c.routeIds) setOnRoute(p, rid, true);
    setMsg(`« ${p.name} » est maintenant commun à ${labels} : visible sur chaque parcours, une seule équipe.`);
  };
  const mutualise = async (g: Post[]) => {
    const vols = groupVolunteers(ev, g), labels = [...new Set(g.flatMap(postRaceIds).map((id) => ev.races.find((r) => r.id === id)?.label))].join(", ");
    if (!(await ask(`Mutualiser « ${g[0].name} » pour ${labels} ?\n\nUn seul poste, une seule équipe : effectif retenu ${Math.max(...g.map((p) => p.staffNeeded))} bénévole(s) au lieu de ${g.reduce((s2, p) => s2 + p.staffNeeded, 0)}.${vols.length ? `\nLes ${vols.length} bénévole(s) déjà affecté(s) rejoignent le poste commun.` : ""}\nUne course peut être séparée ensuite.`, { confirm: "Mutualiser", danger: false }))) return;
    if (isEndpoint(g[0].kind)) { save((e) => mergeEndpoints(e, g.map((p) => p.id))); setTimeout(() => space.realign(), 0); }
    else { const plan = mergePoiPlan(space.event(), space.allRoutes(), g.map((p) => p.id)); if (!plan) return; save(() => plan.ev); for (const [rid, pois] of plan.writes) writeRoute(rid, () => pois); }
    setMsg(`« ${g[0].name} » est maintenant un poste commun à ${labels} : une seule équipe, comptée une fois.`);
  };
  if (!ev.races.length) return <p className="rounded-xl border border-dashed border-ink-200 p-6 text-sm text-ink-500">Ajoutez d&apos;abord une course dans l&apos;étape « Votre trail ».</p>;
  const counts = (Object.keys(POST_KINDS) as PostKind[]).map((k) => [k, posts.filter((p) => p.kind === k).length] as const).filter(([, n]) => n > 0);
  const tools = (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <select aria-label="Course" className="h-10 rounded-lg border border-ink-200 bg-white px-3 text-sm font-medium" value={race?.id} onChange={(e) => { setRaceId(e.target.value); setSel(null); }}>{ev.races.map((r) => <option key={r.id} value={r.id}>{r.label}{r.participants ? ` · ${r.participants} coureurs` : ""}</option>)}</select>
      <div ref={kindsRef} role="group" aria-label="Type de poste à placer" className="scroll-row -mx-1 flex w-full min-w-0 gap-2 px-1 pb-1 sm:mx-0 sm:w-auto sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0 sm:[mask-image:none] sm:[-webkit-mask-image:none]">{kindChips}</div>
    </div>
  );
  const actions = (
    <div className="flex flex-wrap gap-2">
      {autoN > 0 && <Button size="sm" variant="secondary" onClick={() => save((e) => ({ ...e, posts: e.posts.map((p) => (p.raceId === race?.id ? { ...p, auto: undefined } : p)) }))}><Check className="size-4" />Confirmer les {autoN} postes proposés</Button>}
      <Button size="sm" variant="secondary" onClick={() => exportMaps(false)} disabled={!posts.length || !!busy} data-action="pdf-carte"><FileDown className="size-4" />Carte PDF</Button>
      {ev.races.filter((r) => r.routeId).length > 1 && <Button size="sm" variant="secondary" onClick={() => exportMaps(true)} disabled={!!busy} data-action="pdf-cartes"><FileDown className="size-4" />Cartes de toutes les courses</Button>}
      <Button size="sm" variant="secondary" onClick={exportVolunteers} disabled={!ev.volunteers.length || !!busy} data-action="pdf-benevoles"><FileDown className="size-4" />Fiches bénévoles PDF</Button>
      <Button size="sm" variant="secondary" onClick={() => download(`${safeName(ev.name)}-benevoles.csv`, volunteersCsv(space.event()), "text/csv;charset=utf-8")} disabled={!ev.volunteers.length} data-action="csv-benevoles"><Sheet className="size-4" />Bénévoles CSV</Button>
      <Button size="sm" variant="secondary" onClick={() => window.print()}><Printer className="size-4" />Imprimer</Button>
    </div>
  );
  const st = staffing(ev, race?.id), stAll = staffing(ev);
  const shown = posts.filter((p) => filter === "tous" || postStatus(ev, p) === filter);
  const nums = postNumbers(ev);
  const badge = (s: PostStatus, n: number, need: number) => <span className={clsx("inline-flex shrink-0 items-center gap-1 text-xs font-medium", s === "complet" ? "text-pine-700" : s === "partiel" ? "text-[#8a5a00]" : s === "vide" ? "text-danger" : "text-ink-500")} data-status={s}>{s === "complet" ? <Check className="size-4" /> : s === "vide" ? <CircleAlert className="size-4" /> : s === "partiel" ? <CircleDashed className="size-4" /> : null}{POST_STATUS[s].label}{need > 0 ? ` ${n}/${need}` : ""}</span>;
  const seg = (by: Record<PostStatus, number>) => { const tot = by.complet + by.partiel + by.vide || 1; return <div className="flex h-2 overflow-hidden rounded-full bg-ink-100" aria-hidden="true"><span className="bg-pine-600" style={{ width: `${(100 * by.complet) / tot}%` }} /><span className="bg-warn" style={{ width: `${(100 * by.partiel) / tot}%` }} /><span className="bg-danger" style={{ width: `${(100 * by.vide) / tot}%` }} /></div>; };
  const panel = (
    <div className="grid min-w-0 content-start gap-3">
      <section aria-label="État de la logistique" className="rounded-2xl bg-white p-3 shadow-card ring-1 ring-ink-900/8" data-staffing>
        <div className="flex items-end justify-between gap-2"><div><p className="text-xs font-medium text-ink-400">{race?.label ?? "Course"}{race?.participants ? ` · ${race.participants} coureurs` : ""}</p><p className="font-display text-2xl font-medium leading-none">{st.covered}<span className="text-base text-ink-400">/{st.need}</span> <span className="text-sm font-medium text-ink-600">bénévoles</span></p></div>
          <p className="text-right text-xs text-ink-500">{st.posts} postes<br />{st.missing ? <b className="text-danger">{st.missing} place(s) à pourvoir</b> : <b className="text-pine-700">Effectif complet</b>}</p></div>
        <div className="mt-2">{seg(st.by)}</div>
        <div role="group" aria-label="Filtrer les postes" className="mt-2 flex flex-wrap gap-1">{(["tous", "vide", "partiel", "complet"] as const).map((f) => { const n = f === "tous" ? posts.length : st.by[f]; return <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={clsx("rounded-md px-3 py-1 text-xs font-medium ring-1 transition-[color,background-color,border-color,opacity,transform]", filter === f ? "bg-pine-700 text-white ring-pine-700" : "bg-white text-ink-700 ring-ink-900/8 hover:ring-ink-400")}>{f === "tous" ? "Tous" : POST_STATUS[f].label} · {n}</button>; })}</div>
        {ev.races.length > 1 && <p className="mt-2 border-t border-ink-900/8 pt-2 text-xs text-ink-600" data-staffing-all>Événement : <b>{stAll.covered}/{stAll.need}</b> bénévoles · {stAll.posts} postes{stAll.common ? <> · <b className="text-glacier-600">{stAll.common} commun(s)</b>, {stAll.mutualised} bénévole(s) mutualisé(s)</> : ""}{stAll.unassigned ? ` · ${stAll.unassigned} non affecté(s)` : ""}. Chaque bénévole compté une fois.</p>}
      </section>
      <ul className="flex max-h-[44rem] flex-col gap-3 overflow-y-auto p-1" aria-label="Postes de la course">
      {shown.map((p) => { const i = posts.indexOf(p), linked = !!p.poiId && hasRoute, endpoint = isEndpoint(p.kind) && hasRoute, vols = volunteersAt(ev, p.id), s = postStatus(ev, p), full = ev.posts.find((x) => x.id === p.id) ?? p, on = postRaceIds(full); return (
        <li key={p.id} id={`post-${p.id}`} aria-label={`Poste ${i + 1} — ${p.name}`} data-post-status={s} className={clsx("shrink-0 overflow-hidden rounded-2xl border-l-[5px] bg-white p-3 shadow-card ring-1", sel === p.id ? "ring-2 ring-pine-600" : "ring-ink-900/8", s === "complet" ? "border-l-pine-600" : s === "partiel" ? "border-l-warn" : s === "vide" ? "border-l-danger" : "border-l-ink-200")}>
          <div className="flex items-center gap-2"><button type="button" onClick={() => focus(p)} title="Voir sur la carte" aria-label={`Voir le poste ${i + 1} sur la carte`} className="relative shrink-0"><PostIcon kind={p.kind} size={30} /><span className="absolute -left-1.5 -top-1.5 grid min-w-[1.1rem] place-items-center rounded-full border border-white bg-ink-950 px-1 text-xs font-medium leading-4 text-white">{i + 1}</span></button>
            <input data-validation-sortie aria-label="Nom du poste" className="min-w-0 flex-1 rounded border border-transparent px-1 text-sm font-medium hover:border-ink-200" value={draft[p.id] ?? p.name} onFocus={() => setSel(p.id)} onChange={(e) => setDraft((d) => ({ ...d, [p.id]: e.target.value }))} onBlur={() => rename(p)} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />
            {badge(s, vols.length, p.staffNeeded)}
            {endpoint ? (p.pinned ? <button type="button" className="shrink-0 rounded-lg px-2 py-1 text-xs font-medium text-pine-700 underline" onClick={() => { upd(p.id, { pinned: undefined }); space.realign(); setMsg(`${POST_KINDS[p.kind].label} recalé sur l'extrémité du parcours.`); }}>Recaler</button> : null)
              : <button aria-label="Supprimer le poste" className="grid size-7 shrink-0 place-items-center rounded hover:bg-ink-100" onClick={() => remove(p)}><Trash2 className="size-4" /></button>}</div>
          <p className="mt-1 flex flex-wrap items-center gap-2 pl-10 text-xs text-ink-500">{POST_KINDS[p.kind].label} · km {p.km.toFixed(1).replace(".", ",")}
            {p.offTrackM ? <span className="rounded-lg bg-glacier-100 px-2 py-1 font-medium text-glacier-600">Hors tracé · {p.offTrackM} m</span> : null}
            {(() => { const n = runnersAt(ev, ev.posts.find((x) => x.id === p.id) ?? p); return n ? <span className="rounded-lg bg-ember-500/10 px-2 py-1 font-medium text-ember-600" data-runners title="Somme des participants prévus des courses qui passent à ce poste">≈ {n} coureurs</span> : null; })()}{linked && <span className="rounded-lg bg-pine-50 px-2 py-1 font-medium text-pine-700" title="Nom, type et position partagés avec les points d'intérêt du parcours : une seule saisie">Partagé avec le parcours</span>}
            {endpoint && <span className="rounded-lg bg-ink-50 px-2 py-1 font-medium text-ink-600">{p.pinned ? "Déplacé à la main" : "Extrémité du parcours"}</span>}
            {p.auto && <><span className="rounded-lg bg-sage-100 px-2 py-1 font-medium text-sage-600">Proposé — à vérifier</span><button type="button" className="font-medium text-pine-700 underline" onClick={() => upd(p.id, { auto: undefined })}>Confirmer</button></>}</p>
          {on.length > 1 && <div className="mt-2 ml-10 rounded-lg bg-glacier-100/60 px-2 py-2 text-xs text-glacier-600" data-common-races><b>Poste commun</b> — une seule équipe pour : {on.map((rid, k) => { const r = ev.races.find((x) => x.id === rid), km = rid === full.raceId ? full.km : full.shared?.find((x) => x.raceId === rid)?.km; return <span key={rid}>{k ? " · " : ""}<span className="whitespace-nowrap">{r?.label ?? "?"} (km {km != null ? km.toFixed(1).replace(".", ",") : "?"}){isEndpoint(full.kind) && rid !== full.raceId ? <button type="button" className="ml-1 font-medium underline" onClick={() => { save((e) => splitEndpoint(e, full.id, rid)); setTimeout(() => space.realign(), 0); setMsg(`${r?.label} a de nouveau son propre ${POST_KINDS[full.kind].label.toLowerCase()} ; l'équipe reste sur le poste commun.`); }} aria-label={`Séparer ${r?.label} de ce poste commun`}>séparer</button> : null}</span></span>; })}</div>}
          {linked && eventRoutes.length > 1 && (() => { const holders = routesWithPoi(routes, p.poiId!), isCommon = holders.length > 1 || !!holders[0]?.pois.find((q) => q.id === p.poiId)?.common; return (
            <div className="mt-2 rounded-xl bg-ink-50 p-2 text-xs">
              <label className="flex items-center gap-2 font-medium"><input type="checkbox" className="size-4 accent-[var(--color-pine-600)]" checked={isCommon} onChange={(e) => setCommon(p, e.target.checked)} data-action="commun" />Commun à plusieurs parcours</label>
              {isCommon && <div className="mt-2 grid gap-1 pl-6" role="group" aria-label={`Parcours où figure « ${p.name} »`}>{eventRoutes.map((er) => { const has = holders.some((h) => h.id === er.routeId), only = has && holders.length === 1; return (
                <label key={er.routeId} className={clsx("flex items-center gap-2", only && "text-ink-500")} title={only ? "Dernier parcours de ce point : supprimez le poste pour le retirer" : undefined}><input type="checkbox" className="size-4 accent-[var(--color-pine-600)]" checked={has} disabled={only} onChange={(e) => setOnRoute(p, er.routeId, e.target.checked)} data-route={er.routeId} />{er.races.join(", ")} <span className="text-ink-500">· {er.name}</span></label>); })}</div>}
            </div>); })()}
          {/* équipe : qui est affecté, coordonnées, horaires, consignes ; places libres visibles */}
          <div className="mt-2 border-t border-ink-900/8 pt-2">
            <p className="text-xs font-medium text-ink-400">Équipe {p.staffNeeded > 0 ? `· ${vols.length}/${p.staffNeeded}` : ""}</p>
            {vols.length > 0 && <ul className="mt-1 grid gap-2">{vols.map((v) => <li key={v.id} className="rounded-xl bg-pine-50/70 p-2 text-xs ring-1 ring-pine-100" data-volunteer={v.name}>
              <div className="flex items-start gap-2"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-pine-600 text-[11px] font-medium text-white" aria-hidden="true">{v.name.trim().slice(0, 1).toUpperCase()}</span>
                <div className="min-w-0 flex-1"><p className="font-medium text-ink-900">{v.name}</p><p className="text-ink-600">{v.phone ? <a className="underline" href={`tel:${v.phone.replace(/\s/g, "")}`}>{v.phone}</a> : "pas de téléphone"}{v.from || v.to ? ` · ${v.from || "?"}–${v.to || "?"}` : ""}</p>
                  <p className="mt-1 text-ink-500">{POST_KINDS[p.kind].label} · {on.map((rid) => ev.races.find((x) => x.id === rid)?.label).join(" + ")}</p></div>
                <button type="button" aria-label={`Retirer ${v.name} de ce poste`} title="Retirer de ce poste (la fiche est conservée)" className="grid size-6 shrink-0 place-items-center rounded-lg hover:bg-pine-100" onClick={() => save((e) => assignVolunteer(e, v.id, ""))}><X className="size-4" /></button></div>
              {editIns === v.id ? <textarea autoFocus data-validation-sortie aria-label={`Consignes de ${v.name}`} rows={2} defaultValue={v.instructions} className="mt-2 w-full rounded-lg border border-ink-200 bg-white p-2 text-xs" onBlur={(e) => { const t = e.target.value; save((x) => ({ ...x, volunteers: x.volunteers.map((y) => (y.id === v.id ? { ...y, instructions: t } : y)) })); setEditIns(null); }} />
                : <button type="button" onClick={() => setEditIns(v.id)} className={clsx("mt-2 block w-full rounded-lg px-2 py-1 text-left", v.instructions ? "bg-white text-ink-700 ring-1 ring-ink-900/8" : "border border-dashed border-ink-200 text-ink-400")} aria-label={`Modifier les consignes de ${v.name}`}>{v.instructions ? <><b className="text-ink-500">Consignes : </b>{v.instructions}</> : "+ Ajouter des consignes"}</button>}
            </li>)}</ul>}
            {p.staffNeeded > vols.length && <div className="mt-2 flex flex-wrap gap-1" aria-label={`${p.staffNeeded - vols.length} place(s) libre(s)`}>{Array.from({ length: Math.min(8, p.staffNeeded - vols.length) }, (_, k) => <span key={k} className={clsx("rounded-lg border border-dashed px-2 py-1 text-xs font-medium", s === "vide" ? "border-danger/50 text-danger" : "border-warn/60 text-[#8a5a00]")}>Place libre</span>)}{p.staffNeeded - vols.length > 8 ? <span className="text-xs text-ink-500">+{p.staffNeeded - vols.length - 8}</span> : null}</div>}
            {(() => { const others = ev.volunteers.filter((v) => v.postId !== p.id); return (
              <div className="mt-2 grid gap-2">
                {others.length > 0 && <select aria-label={`Affecter un bénévole existant au poste ${i + 1}`} className="h-8 w-full rounded border border-ink-200 bg-white px-1 text-xs" value="" onChange={(e) => { if (e.target.value) save((x) => assignVolunteer(x, e.target.value, p.id)); }}><option value="">Affecter un bénévole existant…</option>{others.map((v) => { const cur = v.postId ? nums.get(v.postId) : null; return <option key={v.id} value={v.id}>{v.name}{cur ? ` (actuellement poste ${cur.n}${ev.races.length > 1 && cur.race ? `, ${cur.race.label}` : ""})` : " (non affecté)"}</option>; })}</select>}
                <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); const n = (newName[p.id] ?? "").trim(); if (!n) return; save((x) => addVolunteerAt(x, n, p.id, uid())); setNewName((q) => ({ ...q, [p.id]: "" })); }}>
                  <input aria-label={`Nom d'un nouveau bénévole pour le poste ${i + 1}`} placeholder="Nouveau bénévole (nom)" className="h-8 min-w-0 flex-1 rounded border border-ink-200 px-2 text-xs" value={newName[p.id] ?? ""} onChange={(e) => setNewName((q) => ({ ...q, [p.id]: e.target.value }))} />
                  <button type="submit" aria-label={`Ajouter ce bénévole au poste ${i + 1}`} className="grid size-8 shrink-0 place-items-center rounded border border-ink-200 hover:bg-ink-50 disabled:opacity-40" disabled={!(newName[p.id] ?? "").trim()}><UserPlus className="size-4" /></button></form>
              </div>); })()}
          </div>
          {/* réglages courants, toujours visibles : un clic suffit (pas besoin de déplier) */}
          <div className="mt-2 grid gap-2 rounded-xl bg-white p-2 text-xs ring-1 ring-ink-900/8" data-quick-settings>
            <div className="grid grid-cols-2 gap-2">
              <label className="grid gap-1 font-medium text-ink-600">Barrière horaire (h après le départ)<input type="number" step="0.25" min={0} placeholder="aucune" className="h-9 w-full rounded-lg border border-ink-200 px-2 text-sm font-medium text-ink-900" value={p.cutoffH ?? ""} onChange={(e) => upd(p.id, { cutoffH: e.target.value === "" ? undefined : +e.target.value })} /></label>
              <div className="grid gap-1 font-medium text-ink-600"><span id={`staff-${p.id}`}>Bénévoles requis</span>
                <div className="flex h-9 items-center overflow-hidden rounded-lg border border-ink-200" role="group" aria-labelledby={`staff-${p.id}`}>
                  <button type="button" aria-label={`Un bénévole de moins au poste ${p.name}`} className="grid h-full w-9 place-items-center text-base font-medium text-ink-700 hover:bg-ink-50 disabled:opacity-30" disabled={p.staffNeeded <= 0} onClick={() => upd(p.id, { staffNeeded: Math.max(0, p.staffNeeded - 1) })}>−</button>
                  <input type="number" min={0} aria-label={`Bénévoles requis au poste ${p.name}`} className="h-full min-w-0 flex-1 border-x border-ink-200 text-center text-sm font-medium text-ink-900" value={p.staffNeeded} onChange={(e) => upd(p.id, { staffNeeded: Math.max(0, +e.target.value || 0) })} />
                  <button type="button" aria-label={`Un bénévole de plus au poste ${p.name}`} className="grid h-full w-9 place-items-center text-base font-medium text-ink-700 hover:bg-ink-50" onClick={() => upd(p.id, { staffNeeded: p.staffNeeded + 1 })}>+</button>
                </div></div>
            </div>
            <input aria-label="Consignes du poste" placeholder="Consignes du poste, matériel…" className="h-9 w-full rounded-lg border border-ink-200 px-2 text-sm" value={p.note} onChange={(e) => upd(p.id, { note: e.target.value })} />
          </div>
          <details className="group mt-2 rounded-xl bg-ink-50/70 px-2 py-2 text-xs">
            <summary className="flex cursor-pointer list-none items-center gap-2 font-medium text-ink-600"><ChevronDown className="size-4 transition-[color,background-color,border-color,opacity,transform] group-open:rotate-180" />Réglages du poste<span className="truncate font-normal text-ink-500">km {p.km.toFixed(2).replace(".", ",")}{p.rotation ? ` · orienté ${p.rotation}°` : ""}</span></summary>
            <div className="mt-2 grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)] items-end gap-3">{hasRoute ? <span className="grid content-start gap-1"><span>Km</span><span className="flex h-8 items-center rounded bg-white px-2 font-medium" title="Calculé sur le parcours">{p.km.toFixed(2).replace(".", ",")}</span></span> : <label>Km<input type="number" step="0.1" className="h-8 w-full rounded border border-ink-200 px-1" value={p.km} onChange={(e) => upd(p.id, { km: +e.target.value || 0 })} /></label>}
              <div className="flex flex-wrap items-center gap-2"><label className="flex min-w-0 flex-1 items-center gap-2">Orientation sur la carte<input type="range" min={-180} max={180} step={5} aria-label={`Orientation du marqueur de ${p.name}`} className="min-w-0 flex-1 accent-[var(--color-pine-600)]" value={p.rotation ?? 0} onChange={(e) => upd(p.id, { rotation: +e.target.value || undefined })} /><span className="w-10 text-right font-medium tabular-nums">{p.rotation ?? 0}°</span></label>
                {p.rotation ? <button type="button" className="rounded-lg px-2 py-1 font-medium text-pine-700 underline" onClick={() => upd(p.id, { rotation: undefined })}>Redresser</button> : null}</div></div>
          </details>
        </li>); })}
      {!posts.length && <li className="rounded-xl border border-dashed border-ink-200 p-4 text-sm text-ink-500">Aucun poste pour cette course.</li>}
      {posts.length > 0 && !shown.length && <li className="rounded-xl border border-dashed border-ink-200 p-4 text-sm text-ink-500">Aucun poste « {filter !== "tous" ? POST_STATUS[filter].label : ""} » sur cette course.</li>}
      </ul>
    </div>
  );
  const hint = msg ?? (hasRoute ? `Choisissez un type puis cliquez sur la carte : près du tracé, le poste s'aimante sur la trace ; plus loin (parking, secours sur accès véhicule…), il reste où vous cliquez. Glissez un marqueur pour l'ajuster. Chaque poste est aussi un point d'intérêt du parcours « ${route!.name} » : une seule saisie, visible des deux côtés.` : "Liez un parcours à cette course pour placer les postes sur le tracé et les partager avec lui.");
  const poiPanel = (() => {
    const p = panelPost; if (!p || p.lng == null || p.lat == null) return null;
    const vols = volunteersAt(ev, p.id), on = postRaceIds(ev.posts.find((x) => x.id === p.id) ?? p), fixed = isEndpoint(p.kind) && hasRoute, full = !!map.current?.getContainer().closest('[data-fullscreen="true"], :fullscreen'), ic = POST_ICON[p.kind];
    const actions: PanelAction[] = [];
    if (!full) actions.push({ id: "fiche", label: "Fiche", icon: <Pencil className="size-4" />, onClick: () => { setFilter("tous"); closePanel(); setTimeout(() => document.getElementById(`post-${p.id}`)?.scrollIntoView({ block: "center", behavior: scrollBehavior() }), 60); } });
    if (!fixed) actions.push({ id: "supprimer", label: "Supprimer", icon: <Trash2 className="size-4" />, danger: true, onClick: () => { if (document.fullscreenElement) void document.exitFullscreen().catch(() => {}); void remove(p); } });
    return <PoiPanel icon={<PostIcon kind={p.kind} size={36} />} name={p.name} category={`${POST_KINDS[p.kind].label} · poste ${postNumbers(ev).get(p.id)?.n ?? ""}`} note={panelNote} move={poiMove} onClose={closePanel} actions={actions}
      onMove={() => { setPanelNote(null); poiMove.start({ id: p.id, name: p.name, lng: p.lng!, lat: p.lat!, svg: ic === "start" || ic === "finish" ? routeMarkerSvg(ic, 48) : poiPinSvg(ic, 44) }); }}
      rows={[["Coordonnées", fmtCoords(p.lng, p.lat)], ["Position", `km ${p.km.toFixed(1).replace(".", ",")}${p.offTrackM ? `, à ${p.offTrackM} m du tracé` : hasRoute ? ", sur le tracé" : ""}`], ["Bénévoles", `${vols.length}/${p.staffNeeded}${vols.length ? ` · ${vols.map((v) => v.name).join(", ")}` : ""}`],
        ...(on.length > 1 ? [["Commun à", on.map((id) => ev.races.find((r) => r.id === id)?.label).join(", ")] as [string, string]] : []), ...(p.cutoffH != null ? [["Barrière", `${String(p.cutoffH).replace(".", ",")} h après le départ`] as [string, string]] : []), ...(p.note ? [["Consignes", p.note] as [string, string]] : [])]} />;
  })();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
      {poiPanel}
      {tools}
      {counts.length > 0 && <ul aria-label="Équipements et postes sur la carte" className="flex flex-wrap gap-2 text-xs">{counts.map(([k, n]) => <li key={k} className="inline-flex items-center gap-1 rounded-lg bg-white py-1 pl-1 pr-3 font-medium text-ink-700 ring-1 ring-ink-900/8"><PostIcon kind={k} size={18} />{POST_KINDS[k].label} · {n}</li>)}</ul>}
      {(candidates.length > 0 || onTrack.length > 0) && <section aria-label="Postes communs détectés" className="rounded-2xl border border-glacier-500/40 bg-glacier-100/60 p-3" data-candidates>
        <p className="flex items-center gap-2 text-sm font-medium text-ink-900"><Users className="size-4 text-glacier-600" />{candidates.length + onTrack.length} poste(s) commun(s) possible(s) entre vos courses</p>
        <p className="text-xs text-ink-600">Mutualisez-les : une seule équipe de bénévoles, comptée une fois dans les effectifs, visible sur chaque parcours.</p>
        <ul className="mt-2 grid gap-2">{candidates.map((g) => <li key={g.map((p) => p.id).join()} className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs ring-1 ring-ink-900/8"><PostIcon kind={g[0].kind} size={22} /><span className="min-w-0 flex-1 basis-48"><b>{g[0].name}</b> — {g.map((p) => `${ev.races.find((r) => r.id === p.raceId)?.label} (${p.staffNeeded})`).join(" · ")} <span className="text-ink-500">= {g.reduce((s2, p) => s2 + p.staffNeeded, 0)} bénévoles comptés</span></span><Button size="sm" onClick={() => mutualise(g)} data-action="mutualiser">Mutualiser · {Math.max(...g.map((p) => p.staffNeeded))} bénévoles</Button></li>)}
          {onTrack.map((c) => <li key={c.post.id} className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs ring-1 ring-ink-900/8"><PostIcon kind={c.post.kind} size={22} /><span className="min-w-0 flex-1 basis-48"><b>{c.post.name}</b> ({postRaceIds(c.post).map((id) => ev.races.find((r) => r.id === id)?.label).join(", ")}) est aussi sur le tracé de <b>{c.raceIds.map((id) => ev.races.find((r) => r.id === id)?.label).join(", ")}</b></span><Button size="sm" variant="secondary" onClick={() => shareOnTracks(c)} data-action="rendre-commun">Rendre commun</Button></li>)}</ul>
      </section>}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="min-w-0">
          {/* carte de travail : la molette zoome directement (sans clic) ; sur écran tactile, deux doigts pour la déplacer, la page reste défilable */}
          <div data-workspace="touch" className="group/carte relative flex h-[min(72vh,44rem)] min-h-[22rem] flex-col overflow-hidden rounded-2xl shadow-card ring-1 ring-ink-900/8 data-[fullscreen=true]:rounded-none">
            <MapFrame className="min-h-0 flex-1"><div className="absolute inset-0"><div ref={el} className="size-full" role="application" aria-label="Carte logistique : molette pour zoomer, cliquez pour placer un poste, glissez un poste pour le déplacer" /></div><LayerControl map={map} ready={ready} /></MapFrame>
            {/* en plein écran seulement : le type de poste à placer et le dernier message restent sous la main */}
            <div data-full-tools className="hidden shrink-0 grid-cols-[minmax(0,1fr)] gap-1 border-t border-ink-900/8 bg-white px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 [@media(max-height:480px)]:pb-1 [@media(max-height:480px)]:pt-2 group-data-[fullscreen=true]/carte:grid">
              <div className="flex items-center gap-3"><div ref={fullKindsRef} role="group" aria-label="Type de poste à placer" className="scroll-row flex min-w-0 flex-1 gap-2 pb-1">{kindChips}</div><SaveButton d={space} /></div>
              <p className="line-clamp-2 text-xs text-ink-600 [@media(max-height:480px)]:line-clamp-1" aria-live="polite">{(space.status === "error" && `${space.error} Vos modifications sont conservées.`) || msg || "Choisissez un type, puis touchez la carte pour placer le poste. Glissez un marqueur pour l'ajuster."}</p>
            </div>
          </div>
          <p className="mt-2 text-xs text-ink-500"><span className="hidden [@media(pointer:fine)]:inline">Molette : zoom · glisser : déplacer · clic droit + glisser : tourner · boussole : nord · poignée ⟳ : orienter le poste.</span><span className="[@media(pointer:fine)]:hidden">Toucher un poste : ses informations et « Déplacer » · deux doigts : déplacer la carte, zoomer, tourner · boussole : nord · poignée ⟳ : orienter le poste.</span></p>
          <p className="mt-1 text-xs text-ink-500" aria-live="polite">{busy ? <span className="inline-flex items-center gap-2 font-medium text-pine-700"><Loader2 className="size-4 animate-spin" />{busy}</span> : hint}</p>
          <div className="mt-2">{actions}</div>
        </div>
        {panel}
      </div>
    </div>
  );
}

export function Volunteers({ ev, save }: P) {
  const space = useDraft();
  const empty = { name: "", phone: "", email: "", postId: "", from: "", to: "", instructions: "" };
  const [f, setF] = useState(empty);
  const [nameErr, setNameErr] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [editIns, setEditIns] = useState<string | null>(null);
  const add = (e: React.FormEvent) => { e.preventDefault(); if (!filled(f.name)) { setNameErr(true); return; } setNameErr(false); save((x) => ({ ...x, volunteers: [...x.volunteers, { id: uid(), ...f, name: f.name.trim(), email: f.email.trim() || undefined }] })); setF(empty); };
  const geo = () => space.allRoutes().map((r) => ({ id: r.id, name: r.name, coords: r.coords }));
  const pdf = async (vols: Volunteer[], name: string) => { if (busy) return; setBusy("Préparation…"); try { download(`${safeName(ev.name)}-${name}.pdf`, await volunteersPdf(space.event(), vols, geo(), { progress: setBusy }), "application/pdf"); } finally { setBusy(null); } };
  const nums = postNumbers(ev), sorted = [...ev.posts].sort((a, b) => (ev.races.findIndex((r) => r.id === a.raceId) - ev.races.findIndex((r) => r.id === b.raceId)) || ((nums.get(a.id)?.n ?? 0) - (nums.get(b.id)?.n ?? 0)));
  const st = staffing(ev), raceNames = (p: Post) => postRaceIds(p).map((id) => ev.races.find((r) => r.id === id)?.label).filter(Boolean).join(" + ");
  const list = ev.volunteers.filter((v) => !q.trim() || `${v.name} ${v.phone} ${v.email ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <form onSubmit={add} noValidate className="grid content-start gap-3 rounded-2xl bg-white p-4 ring-1 ring-ink-900/8"><h2 className="font-medium">Nouvelle fiche bénévole</h2><RequiredLegend />
        <Field l="Nom" required error={nameErr && !filled(f.name) ? "Le nom du bénévole est obligatoire." : null}><input required aria-invalid={nameErr && !filled(f.name)} className={inp} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <div className="grid grid-cols-2 gap-2"><Field l="Téléphone"><input type="tel" className={inp} value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field><Field l="E-mail"><input type="email" className={inp} value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field></div>
        <Field l="Poste"><select className={inp} value={f.postId} onChange={(e) => setF({ ...f, postId: e.target.value })}><option value="">Non affecté</option>{sorted.map((p) => <option key={p.id} value={p.id}>{postLabel(ev, p)}</option>)}</select></Field>
        <div className="grid grid-cols-2 gap-2"><Field l="De"><input type="time" className={inp} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field><Field l="À"><input type="time" className={inp} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field></div>
        <Field l="Consignes"><textarea rows={3} className="rounded-lg border border-ink-200 p-2 text-sm" value={f.instructions} onChange={(e) => setF({ ...f, instructions: e.target.value })} /></Field>
        <Button type="submit" variant="brand"><Plus className="size-4" />Ajouter</Button>
        <p className="text-xs leading-relaxed text-ink-500" data-privacy-note>Vous êtes responsable de ces coordonnées : prévenez la personne de leur enregistrement, utilisé uniquement pour organiser l&apos;événement. Elles restent sur votre appareil (et dans votre compte si vous en avez un), ne sont jamais publiées ; supprimez-les après l&apos;événement. <Link href="/confidentialite" className="underline">En savoir plus</Link></p></form>
      <div className="min-w-0">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 font-medium"><Users className="size-4" />{ev.volunteers.length} bénévole(s)</h2>
          <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" disabled={!ev.volunteers.length || !!busy} onClick={() => pdf(ev.volunteers, "benevoles")} data-action="pdf-benevoles">{busy ? <Loader2 className="size-4 animate-spin" /> : <FileDown className="size-4" />}{busy ?? "Affectations et fiches (PDF)"}</Button>
            <Button size="sm" variant="secondary" disabled={!ev.volunteers.length} onClick={() => download(`${safeName(ev.name)}-benevoles.csv`, volunteersCsv(space.event()), "text/csv;charset=utf-8")} data-action="csv-benevoles"><Sheet className="size-4" />Exporter (CSV)</Button></div></div>
        <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Effectifs de l'événement" data-staffing-all>{([[`${st.covered}/${st.need}`, "places pourvues", st.missing ? "text-danger" : "text-pine-700"], [String(st.missing), "à trouver", st.missing ? "text-danger" : "text-pine-700"], [String(st.unassigned), "non affecté(s)", st.unassigned ? "text-[#8a5a00]" : "text-ink-500"], [String(st.mutualised), "mutualisé(s) (postes communs)", "text-glacier-600"]] as const).map(([n, l, c]) => <div key={l} className="rounded-xl bg-white p-3 ring-1 ring-ink-900/8"><p className={clsx("font-display text-xl font-medium", c)}>{n}</p><p className="text-xs text-ink-500">{l}</p></div>)}</div>
        {ev.volunteers.length > 4 && <input type="search" aria-label="Rechercher un bénévole" placeholder="Rechercher (nom, téléphone, e-mail)…" className={clsx(inp, "mb-3")} value={q} onChange={(e) => setQ(e.target.value)} />}
        <ul className="grid gap-2">{list.map((v) => { const p = ev.posts.find((x) => x.id === v.postId), s = p ? postStatus(ev, p) : null; return (
          <li key={v.id} data-volunteer-card={v.name} className={clsx("rounded-xl border-l-[5px] bg-white p-3 ring-1 ring-ink-900/8", !p ? "border-l-warn" : s === "complet" ? "border-l-pine-600" : s === "partiel" ? "border-l-warn" : "border-l-danger")}>
            <div className="flex flex-wrap items-start gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-pine-600 text-sm font-medium text-white" aria-hidden="true">{v.name.trim().slice(0, 1).toUpperCase()}</span>
              <div className="min-w-0 flex-1"><p className="font-medium">{v.name}</p><p className="text-xs text-ink-500">{v.phone ? <a className="underline" href={`tel:${v.phone.replace(/\s/g, "")}`}>{v.phone}</a> : "pas de téléphone"}{v.email ? <> · <a className="underline" href={`mailto:${v.email}`}>{v.email}</a></> : ""} · {v.from || "?"}–{v.to || "?"}</p>
                {p ? <p className="mt-1 flex flex-wrap items-center gap-2 text-sm"><PostIcon kind={p.kind} size={20} /><b>Poste {nums.get(p.id)?.n} — {p.name}</b><span className="text-xs text-ink-500">{POST_KINDS[p.kind].label} · {raceNames(p)}</span>{s && <span className={clsx("rounded-md px-2 py-1 text-xs font-medium", s === "complet" ? "bg-pine-50 text-pine-700" : s === "partiel" ? "bg-warn/15 text-[#8a5a00]" : "bg-danger/10 text-danger")}>{POST_STATUS[s].label} {volunteersAt(ev, p.id).length}/{p.staffNeeded}</span>}</p>
                  : <p className="mt-1 text-sm font-medium text-[#8a5a00]">Non affecté</p>}</div>
              <div className="flex flex-wrap items-center gap-1">
                <label className="flex items-center gap-2 text-xs font-medium"><span className="sr-only">Poste</span><select aria-label={`Poste de ${v.name}`} className={clsx("h-9 max-w-[15rem] rounded-lg border bg-white px-2 text-sm", p ? "border-ink-200" : "border-warn/60")} value={p ? v.postId : ""} onChange={(e) => save((x) => assignVolunteer(x, v.id, e.target.value))}><option value="">Non affecté</option>{sorted.map((qq) => <option key={qq.id} value={qq.id}>{postLabel(ev, qq)}</option>)}</select></label>
                <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => pdf([v], safeName(v.name))}><FileDown className="size-4" />Fiche</Button><Button size="sm" variant="ghost" aria-label={`Supprimer la fiche de ${v.name}`} onClick={async () => (await ask(`Supprimer la fiche de ${v.name} ?`, { confirm: "Supprimer", danger: true })) && save((x) => ({ ...x, volunteers: x.volunteers.filter((y) => y.id !== v.id) }))}><Trash2 className="size-4" /></Button></div>
            </div>
            {editIns === v.id ? <textarea autoFocus data-validation-sortie aria-label={`Consignes de ${v.name}`} rows={2} defaultValue={v.instructions} className="mt-2 w-full rounded-lg border border-ink-200 p-2 text-sm" onBlur={(e) => { const t = e.target.value; save((x) => ({ ...x, volunteers: x.volunteers.map((y) => (y.id === v.id ? { ...y, instructions: t } : y)) })); setEditIns(null); }} />
              : <button type="button" onClick={() => setEditIns(v.id)} aria-label={`Modifier les consignes de ${v.name}`} className={clsx("mt-2 block w-full rounded-lg px-3 py-2 text-left text-sm", v.instructions || p?.note ? "bg-sage-100/50 text-ink-800" : "border border-dashed border-ink-200 text-ink-400")}>{v.instructions ? <><b className="text-ink-600">Consignes : </b>{v.instructions}</> : "+ Ajouter des consignes"}{p?.note ? <span className="mt-1 block text-xs text-ink-600"><b>Poste : </b>{p.note}</span> : null}</button>}
          </li>); })}</ul>
        {ev.posts.length > 0 && <CoverageSummary ev={ev} />}
      </div>
    </div>
  );
}

/**
 * Couverture des postes : synthèse de toutes les places, chaque poste une seule fois.
 * Un poste commun à plusieurs parcours apparaît une fois, avec la liste distincte des courses qui le partagent.
 */
function CoverageSummary({ ev }: { ev: EventModel }) {
  const st = staffing(ev), raceIdx = (id: string) => ev.races.findIndex((r) => r.id === id);
  const rows = [...ev.posts].sort((a, b) => raceIdx(a.raceId) - raceIdx(b.raceId) || a.km - b.km);
  return (
    <section className="mt-5 rounded-2xl bg-white p-4 ring-1 ring-ink-900/8" aria-labelledby="couverture" data-coverage>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h3 id="couverture" className="text-base font-semibold">Couverture des postes</h3>
        <p className="text-sm text-ink-600"><b className="font-display text-lg text-ink-900">{st.covered}/{st.need}</b> places pourvues · {st.posts} poste(s){st.common ? ` dont ${st.common} commun(s)` : ""}</p>
      </div>
      <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-ink-100" aria-hidden="true"><span className="bg-pine-600" style={{ width: `${st.need ? (100 * st.covered) / st.need : 0}%` }} /></div>
      <ul className="mt-3 flex flex-wrap gap-2 text-xs" aria-label="Répartition">{(["complet", "partiel", "vide"] as const).map((k) => <li key={k} className="flex items-center gap-2 rounded-lg bg-ink-50 px-3 py-1 font-medium text-ink-700"><span className="size-2.5 rounded-full" style={{ background: POST_STATUS[k].color }} />{POST_STATUS[k].label} : {st.by[k]}</li>)}{st.missing > 0 && <li className="rounded-lg bg-danger/10 px-3 py-1 font-medium text-danger">{st.missing} place(s) à pourvoir</li>}</ul>
      <ul className="mt-3 grid gap-2" aria-label="Postes">{rows.map((p) => {
        const s = postStatus(ev, p), n = volunteersAt(ev, p.id).length, races = postRaceIds(p), common = races.length > 1;
        const kmOf = (rid: string) => (rid === p.raceId ? p.km : p.shared?.find((x) => x.raceId === rid)?.km ?? p.km);
        return (
          <li key={p.id} data-coverage-post={p.name} data-common={common ? "1" : undefined} className={clsx("grid gap-2 rounded-xl border-l-4 bg-paper/60 p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center", s === "complet" ? "border-l-pine-600" : s === "partiel" ? "border-l-warn" : s === "vide" ? "border-l-danger" : "border-l-ink-200")}>
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2"><PostIcon kind={p.kind} size={22} /><b className="text-sm">{p.name}</b><span className="text-xs text-ink-500">{POST_KINDS[p.kind].label}</span>{runnersAt(ev, p) ? <span className="text-xs font-medium text-ember-600">≈ {runnersAt(ev, p)} coureurs</span> : null}{common && <span className="rounded-md bg-glacier-600 px-2 py-1 text-xs font-medium text-white">Commun à {races.length} parcours</span>}</p>
              <ul className="mt-2 flex flex-wrap gap-1" aria-label={common ? "Parcours qui partagent ce poste" : "Parcours"}>{races.map((rid) => <li key={rid} className={clsx("rounded-md px-2 py-1 text-xs font-medium", common ? "bg-glacier-100 text-glacier-600 ring-1 ring-glacier-500/30" : "bg-ink-100 text-ink-700")}>{ev.races.find((r) => r.id === rid)?.label ?? "?"} · km {kmOf(rid).toFixed(1).replace(".", ",")}</li>)}</ul>
            </div>
            <div className="flex items-center gap-3 sm:justify-end">
              {p.staffNeeded > 0 ? <span className="flex flex-wrap gap-1" aria-hidden="true">{Array.from({ length: Math.min(12, p.staffNeeded) }, (_, k) => <span key={k} className={clsx("size-3 rounded-sm", k < n ? "bg-pine-600" : "bg-white ring-1 ring-ink-300")} />)}{p.staffNeeded > 12 && <span className="text-xs text-ink-500">+{p.staffNeeded - 12}</span>}</span> : null}
              <span className={clsx("min-w-[4.5rem] text-right text-sm font-medium", s === "complet" ? "text-pine-700" : s === "partiel" ? "text-[#8a5a00]" : s === "vide" ? "text-danger" : "text-ink-400")} aria-label={`${n} sur ${p.staffNeeded} places pourvues`}>{p.staffNeeded > 0 ? `${n} / ${p.staffNeeded}` : "—"}</span>
            </div>
          </li>); })}</ul>
      <p className="mt-2 text-xs text-ink-500">Un poste commun à plusieurs parcours n&apos;apparaît qu&apos;une fois : une seule équipe, comptée une fois.</p>
    </section>
  );
}

export function Passages({ ev }: { ev: EventModel }) {
  const routes = routesRepo.useAll();
  const [raceId, setRaceId] = useState(ev.races[0]?.id ?? "");
  const race = ev.races.find((r) => r.id === raceId) ?? ev.races[0];
  const est = race ? estimateMinutes(race.sport, race.distanceKm * 1000, race.gainM) / 60 : 1;
  const [hours, setHours] = useState<[number, number, number] | null>(null);
  const fin: [number, number, number] = hours ?? [+(est * 0.8).toFixed(2), +est.toFixed(2), +(est * 1.35).toFixed(2)];
  const labels = ["Rapide", "Médian", "Lent"];
  const coords = race?.routeId ? routes.find((r) => r.id === race.routeId)?.coords ?? null : null;
  const rows = useMemo(() => (race ? passageTable(race, ev.posts, coords, fin) : []), [race, ev.posts, coords, fin[0], fin[1], fin[2]]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!race) return <p className="rounded-xl border border-dashed border-ink-200 p-6 text-sm text-ink-500">Ajoutez une course et des postes pour calculer les temps de passage.</p>;
  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <Field l="Course"><select className={inp} value={race.id} onChange={(e) => { setRaceId(e.target.value); setHours(null); }}>{ev.races.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select></Field>
        {labels.map((l, i) => <Field key={l} l={`${l} : durée totale (h)`}><input type="number" min={0.1} step="0.05" className={inp} value={fin[i]} onChange={(e) => { const v = [...fin] as [number, number, number]; v[i] = +e.target.value || 0.1; setHours(v); }} /></Field>)}
        <Button variant="secondary" disabled={!rows.length} onClick={async () => download(`${safeName(ev.name)}-${safeName(race.label)}-passages.pdf`, await passagePdf(ev, race, rows, labels, fin), "application/pdf")}><FileDown className="size-4" />PDF</Button>
      </div>
      <p className="mt-2 text-xs text-ink-500">Départ {race.startTime}. {coords ? "Répartition selon l'effort (km + D+/100) calculé sur le parcours lié." : "Aucun parcours lié : répartition proportionnelle aux kilomètres."} Les durées sont des scénarios saisis par vous, non des prévisions.</p>
      <div className="mt-4 overflow-x-auto rounded-2xl bg-white ring-1 ring-ink-900/8"><table className="w-full min-w-[40rem] text-sm"><thead><tr className="border-b border-ink-900/8 text-left text-ink-500"><th className="p-3">Km</th><th>Poste</th><th>Barrière</th>{labels.map((l) => <th key={l}>{l}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r.post.id} className="border-b border-ink-50 last:border-0"><td className="p-3 font-medium">{r.km.toFixed(1)}</td><td>{r.post.name}</td><td>{r.post.cutoffH != null ? `${r.post.cutoffH} h` : "—"}</td>{r.times.map((t, i) => <td key={i} className={r.late[i] ? "font-medium text-danger" : ""}>{t.clock}{r.late[i] && " ⚠"}</td>)}</tr>)}
          {!rows.length && <tr><td colSpan={6} className="p-4 text-ink-500">Aucun poste sur cette course : placez-en dans l'onglet Logistique.</td></tr>}</tbody></table></div>
      <p className="mt-2 text-xs text-ink-500">⚠ : le coureur de ce scénario passerait après la barrière horaire.</p>
    </div>
  );
}


/** Résumé de la logistique dans le parcours guidé : ce qui est placé, ce qui manque, accès à la page dédiée. */
export function LogisticsSummary({ ev }: { ev: EventModel }) {
  const routes = routesRepo.useAll();
  return (
    <div className="rounded-2xl bg-white p-5 text-ink-950 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-4"><div className="min-w-0"><p className="eyebrow">Page dédiée</p><h3 className="mt-1 text-xl font-semibold">Préparation logistique</h3>
        <p className="mt-1 max-w-xl text-sm text-ink-600">Grande carte, placement au clic, glisser-déposer, bénévoles et temps de passage. Les POI des parcours y sont repris, et inversement.</p></div>
        <div className="flex flex-wrap gap-2"><ButtonLink href={logisticsHref(ev.id)} size="lg" data-action="ouvrir-logistique"><MapPinned className="size-4" />Ouvrir la logistique<ArrowRight className="size-4" /></ButtonLink>
          <Link href={`${logisticsHref(ev.id)}#carte-coureurs`} className="inline-flex h-12 items-center gap-2 rounded-xl bg-ink-900/[0.05] px-4 text-sm font-medium hover:bg-ink-900/[0.05]" data-action="ouvrir-carte-coureurs"><Eye className="size-4" />Carte des coureurs</Link></div></div>
      <ul className="mt-4 grid gap-2 sm:grid-cols-2">{ev.races.map((r) => { const ps = postsOfRace(ev.posts, r.id), rt = routes.find((x) => x.id === r.routeId), need = ps.reduce((s, p) => s + p.staffNeeded, 0), got = ps.reduce((s, p) => s + Math.min(p.staffNeeded, volunteersAt(ev, p.id).length), 0), auto = ps.filter((p) => p.auto).length; return (
        <li key={r.id} className="rounded-xl bg-ink-900/[0.05] p-3 text-sm"><p className="font-medium">{r.label}{r.participants ? <span className="font-normal text-ink-600"> · {r.participants} coureurs</span> : null}{rt ? <span className="font-normal text-ink-500"> · {rt.name}</span> : <span className="text-warn"> · sans parcours</span>}</p>
          <p className="mt-1 flex flex-wrap gap-2">{(Object.keys(POST_KINDS) as PostKind[]).map((k) => [k, ps.filter((p) => p.kind === k).length] as const).filter(([, n]) => n).map(([k, n]) => <span key={k} className="inline-flex items-center gap-1 rounded-md bg-ink-900/[0.05] py-1 pl-1 pr-2 text-xs font-medium text-ink-800"><PostIcon kind={k} size={16} />{n}</span>)}</p>
          <p className="mt-1 text-xs text-ink-600">{ps.length} poste(s) · bénévoles {got}/{need}{auto ? ` · ${auto} proposé(s) à vérifier` : ""}</p></li>); })}</ul>
      {(() => { const st = staffing(ev); return <p className="mt-3 rounded-xl bg-ink-900/[0.05] px-3 py-2 text-sm" data-staffing-all>Total de l&apos;événement : <b>{st.covered}/{st.need}</b> bénévoles · {st.posts} postes{st.common ? <> · <b className="text-pine-700">{st.common} poste(s) commun(s)</b> ({st.mutualised} bénévole(s) mutualisé(s))</> : ""}{st.unassigned ? ` · ${st.unassigned} non affecté(s)` : ""}. Les postes communs à plusieurs courses et chaque bénévole sont comptés une seule fois.</p>; })()}
    </div>
  );
}

/** Page dédiée à la préparation logistique d'un événement. */
export function LogisticsPage({ id }: { id: string }) {
  const ev = eventsRepo.useAll().find((e) => e.id === id);
  if (!ev) return <div className="mx-auto max-w-xl px-4 py-24 text-center"><h1 className="page-title">Événement introuvable</h1><p className="mt-2 text-ink-600">Les événements sont enregistrés sur cet appareil.</p><Link href="/organisateurs" className="mt-6 inline-block font-medium text-pine-700 underline">Retour</Link></div>;
  return <LogisticsWorkspace key={ev.id} saved={ev} />;
}

function LogisticsWorkspace({ saved }: { saved: EventModel }) {
  const d = useSectionDraft(saved, SECTIONS.logistique), { ev, save, routes, realign } = d;
  // brouillon en cours : postes tenus d'accord avec les points des parcours, comme pour l'événement enregistré
  useEffect(() => { realign(); }, [ev, routes, realign]);
  const [sub, setSub] = useState<"postes" | "benevoles" | "passages" | "coureurs">(() => (typeof window !== "undefined" && location.hash === "#carte-coureurs" ? "coureurs" : "postes"));
  const init = (fn: (e: EventModel) => EventModel) => { eventsRepo.upsert(fn(eventsRepo.get(saved.id) ?? saved)); };
  return (
    <div className="mx-auto max-w-[96rem] px-3 py-5 sm:px-6">
      <Consistency ev={saved} save={init} />
      <Link href={`${manageHref(ev.id)}#rubrique-logistique`} className="inline-flex items-center gap-2 text-sm text-ink-500 hover:text-ink-900"><ArrowLeft className="size-4" />{ev.name} — organisation</Link>
      <header className="mt-2 flex flex-wrap items-end justify-between gap-3"><div className="min-w-0"><p className="eyebrow">Organisation Trail · Logistique</p><h1 className="page-title">Préparation logistique</h1>
        <p className="mt-1 max-w-3xl text-sm text-ink-600">Départ et arrivée : extrémités des parcours. Les POI des parcours sont repris ; les modifications enregistrées ici mettent le parcours à jour.</p></div>
        <Tabs label="Logistique" value={sub} onChange={setSub} items={[["postes", `Carte et postes (${ev.posts.length})`], ["benevoles", `Bénévoles (${ev.volunteers.length})`], ["passages", "Temps de passage"], ["coureurs", "Carte des coureurs"]]} /></header>
      <SaveBar d={d} />
      <DraftProvider value={d}><div className="mt-4">
        {sub === "postes" && <Logistics ev={ev} save={save} />}
        {sub === "benevoles" && <Volunteers ev={ev} save={save} />}
        {sub === "passages" && <Passages ev={ev} />}
        {sub === "coureurs" && <RunnerMapPanel ev={ev} save={save} />}
      </div></DraftProvider>
    </div>
  );
}
