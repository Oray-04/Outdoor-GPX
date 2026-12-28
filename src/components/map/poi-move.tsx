"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { Map as MLMap, Marker } from "maplibre-gl";
import { Check, LocateFixed, Move, X } from "lucide-react";
import clsx from "clsx";
import { Button } from "@/components/ui/button";
import { haptic } from "@/lib/haptic";
import { syncCooperative, type ML } from "./use-map";

/**
 * Points d'intérêt au doigt : panneau d'actions et mode « Déplacer », communs à l'éditeur de parcours et à la logistique.
 * Le point enregistré n'est jamais touché pendant le geste : un repère provisoire suit le doigt, et `onValidate` n'est appelé qu'à la validation.
 */
export const isTouchScreen = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
/** Coordonnées GPS lisibles : latitude puis longitude, comme dans les applications de cartes. */
export const fmtCoords = (lng: number, lat: number) => `${lat.toFixed(5)}, ${lng.toFixed(5)}`;

export interface MoveTarget { id: string; name: string; lng: number; lat: number; /** dessin du repère (pointe en bas au centre) */ svg: string }
/** Position retenue pour un endroit de la carte (aimantation au tracé, arrondi) et précision à afficher. */
export type Resolve = (id: string, lng: number, lat: number) => { lng: number; lat: number; info?: string };
export interface Moving extends MoveTarget { at: { lng: number; lat: number; info?: string }; moved: boolean; dragging: boolean }

/** Partie de la carte réellement visible : sous l'en-tête et la barre d'enregistrement, au-dessus (ou à gauche) du panneau. */
function visibleArea(m: MLMap) {
  const c = m.getCanvas().getBoundingClientRect(), full = !!m.getContainer().closest('[data-fullscreen="true"], :fullscreen');
  const bars = full ? 0 : Math.max(0, ...[...document.querySelectorAll("body header.sticky, [data-save-bar]")].map((e) => e.getBoundingClientRect().bottom).filter((b) => b < innerHeight / 2));
  const p = document.querySelector("[data-poi-panel]")?.getBoundingClientRect(), side = !!p && p.top < innerHeight * 0.2;
  const w = m.getContainer().closest("[data-workspace]")?.getBoundingClientRect(), floor = Math.min(innerHeight, w?.bottom ?? innerHeight); // l'espace de travail peut couper le bas de la carte
  return { left: Math.max(c.left, 0) - c.left, right: Math.min(c.right, side ? p!.left : innerWidth) - c.left, top: Math.max(c.top, bars) - c.top, bottom: Math.min(c.bottom, p && !side ? p.top : innerHeight, floor) - c.top };
}
/** Amène un point dans la partie visible de la carte (fait défiler la page si la carte est presque hors de l'écran). */
export function revealOnMap(m: MLMap, lng: number, lat: number) {
  let a = visibleArea(m);
  if (a.bottom - a.top < 200) { window.scrollBy({ top: m.getCanvas().getBoundingClientRect().top - 140, behavior: "instant" }); a = visibleArea(m); }
  const q = m.project([lng, lat]), padX = 40, x = Math.min(Math.max(q.x, a.left + padX), a.right - padX - 40), y = Math.min(Math.max(q.y, a.top + Math.min(160, (a.bottom - a.top) / 2)), a.bottom - 76);
  if (Math.abs(x - q.x) > 1 || Math.abs(y - q.y) > 1) m.panBy([q.x - x, q.y - y], { duration: 250 });
}

export function usePoiMove({ map, ml, resolve, onValidate }: { map: RefObject<MLMap | null>; ml: RefObject<ML | null>; resolve: Resolve; onValidate: (id: string, lng: number, lat: number) => void }) {
  const [moving, setMoving] = useState<Moving | null>(null);
  const cur = useRef<Moving | null>(null), end = useRef<() => void>(() => {}), mark = useRef<Marker | null>(null);
  const fns = useRef({ resolve, onValidate }); fns.current = { resolve, onValidate };
  const put = (v: Moving | null) => { cur.current = v; setMoving(v); };

  /** Place le repère provisoire ; `settle` : fin du geste, le repère prend exactement la position qui sera validée. */
  const place = useCallback((lng: number, lat: number, settle: boolean) => {
    const c = cur.current; if (!c || !mark.current) return;
    const at = fns.current.resolve(c.id, lng, lat); mark.current.setLngLat(settle ? [at.lng, at.lat] : [lng, lat]);
    put({ ...c, at, moved: at.lng !== c.lng || at.lat !== c.lat, dragging: !settle });
  }, []);

  const start = useCallback((t: MoveTarget) => {
    const m = map.current, lib = ml.current; if (!m || !lib) return; end.current();
    const box = m.getContainer(), el = document.createElement("div"), pin = document.createElement("span"), grip = document.createElement("span");
    el.dataset.poiMove = ""; el.className = "cursor-grab"; el.style.touchAction = "none"; el.style.zIndex = "5";
    el.setAttribute("role", "img"); el.setAttribute("aria-label", `Repère à déplacer : ${t.name}`);
    pin.className = "poi-move-pin"; pin.innerHTML = t.svg;
    // poignée sous la pointe : le doigt ne cache pas l'endroit visé
    grip.className = "poi-move-grip"; grip.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v18M3 12h18M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/></svg>';
    el.append(pin, grip);
    mark.current = new lib.Marker({ element: el, anchor: "bottom" }).setLngLat([t.lng, t.lat]).addTo(m);
    box.dataset.poiMoving = ""; syncCooperative(m, box); // pendant ce mode, un doigt déplace la carte et deux doigts zooment

    let drag: { id: number; dx: number; dy: number; x: number; y: number } | null = null, raf = 0;
    const follow = (settle = false) => { if (!drag) return; const c = m.getCanvas().getBoundingClientRect(), p = m.unproject([drag.x - c.left - drag.dx, drag.y - c.top - drag.dy]); place(p.lng, p.lat, settle); };
    // près du bord visible, la carte avance toute seule
    const edge = () => {
      if (!drag) return; const a = visibleArea(m), c = m.getCanvas().getBoundingClientRect(), x = drag.x - c.left, y = drag.y - c.top, E = 28, push = (lo: number, hi: number, v: number) => (v < lo + E ? v - lo - E : v > hi - E ? v - hi + E : 0) / 4;
      const px = Math.max(-9, Math.min(9, push(a.left, a.right, x))), py = Math.max(-9, Math.min(9, push(a.top, a.bottom, y)));
      if (px || py) { m.panBy([px, py], { duration: 0 }); follow(); } raf = requestAnimationFrame(edge);
    };
    const down = (e: PointerEvent) => {
      if (drag || e.button !== 0) return; e.preventDefault(); e.stopPropagation(); m.stop();
      const c = m.getCanvas().getBoundingClientRect(), q = m.project(mark.current!.getLngLat());
      drag = { id: e.pointerId, dx: e.clientX - c.left - q.x, dy: e.clientY - c.top - q.y, x: e.clientX, y: e.clientY };
      el.dataset.grabbed = ""; haptic(8); raf = requestAnimationFrame(edge);
      addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    };
    const move = (e: PointerEvent) => { if (drag?.id !== e.pointerId) return; drag.x = e.clientX; drag.y = e.clientY; follow(); };
    const release = () => { cancelAnimationFrame(raf); drag = null; delete el.dataset.grabbed; removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); };
    const up = (e: PointerEvent) => { if (drag?.id !== e.pointerId) return; const c = cur.current; release(); if (c?.dragging) place(c.at.lng, c.at.lat, true); };
    el.addEventListener("pointerdown", down);
    for (const k of ["mousedown", "touchstart", "click", "dblclick"]) el.addEventListener(k, (e) => e.stopPropagation());
    // la carte bouge sous le doigt (zoom à deux doigts) : le repère reste sous le doigt
    const onMap = () => { if (drag) follow(); }; m.on("zoom", onMap);
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); end.current(); } }; addEventListener("keydown", key, true);
    end.current = () => { end.current = () => {}; release(); m.off("zoom", onMap); removeEventListener("keydown", key, true); mark.current?.remove(); mark.current = null; delete box.dataset.poiMoving; syncCooperative(m, box); put(null); };
    put({ ...t, at: { ...fns.current.resolve(t.id, t.lng, t.lat), lng: t.lng, lat: t.lat }, moved: false, dragging: false });
    requestAnimationFrame(() => revealOnMap(m, t.lng, t.lat));
  }, [map, ml, place]);

  const cancel = useCallback(() => end.current(), []);
  const validate = useCallback(() => {
    const c = cur.current; if (!c || c.dragging) return; end.current(); if (!c.moved) return;
    haptic(12); fns.current.onValidate(c.id, c.at.lng, c.at.lat);
    setTimeout(() => { if (map.current && document.querySelector("[data-poi-panel]")) revealOnMap(map.current, c.at.lng, c.at.lat); }, 80); // le panneau change de hauteur : le point reste visible
  }, [map]);
  /** Appui sur la carte pendant le mode : place le repère à cet endroit. Rend vrai si l'appui a été utilisé. */
  const tap = useCallback((lng: number, lat: number) => { if (!cur.current) return false; place(lng, lat, true); return true; }, [place]);
  const recenter = useCallback(() => { const c = cur.current, m = map.current; if (c && m) { m.jumpTo({ center: [c.at.lng, c.at.lat] }); revealOnMap(m, c.at.lng, c.at.lat); } }, [map]);
  useEffect(() => () => { try { end.current(); } catch { /* carte déjà détruite */ } }, []);
  return { moving, start, cancel, validate, tap, recenter };
}
export type PoiMove = ReturnType<typeof usePoiMove>;

export interface PanelAction { id: string; label: string; icon: ReactNode; onClick: () => void; danger?: boolean }
/**
 * Panneau d'un point : en bas de l'écran (sur le côté si l'écran est couché). Deux états : informations et actions, ou déplacement en cours.
 */
export function PoiPanel({ icon, name, category, rows, note, actions, onMove, onClose, move }: { icon: ReactNode; name: string; category: string; rows: [string, ReactNode][]; note?: string | null; actions: PanelAction[]; onMove: () => void; onClose: () => void; move: PoiMove }) {
  const [host, setHost] = useState<Element | null>(null); const box = useRef<HTMLElement>(null), title = useRef<HTMLHeadingElement>(null), mv = move.moving;
  // plein écran du navigateur : seul son contenu est affiché, le panneau doit y être
  useEffect(() => { const f = () => setHost(document.fullscreenElement ?? document.body); f(); document.addEventListener("fullscreenchange", f); return () => document.removeEventListener("fullscreenchange", f); }, []);
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, [host, name, !!mv]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !mv) onClose(); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [mv, onClose]);
  if (!host) return null;
  const at = mv?.at;
  return createPortal(
    <section ref={box} data-poi-panel={mv ? "move" : "info"} aria-label={mv ? `Déplacement de ${name}` : `Point : ${name}`}
      className="fixed inset-x-0 bottom-0 z-[90] flex max-h-[60dvh] flex-col rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)] text-ink-900 shadow-lift ring-1 ring-ink-900/8 [@media(orientation:landscape)_and_(max-height:560px)]:inset-y-0 [@media(orientation:landscape)_and_(max-height:560px)]:left-auto [@media(orientation:landscape)_and_(max-height:560px)]:w-80 [@media(orientation:landscape)_and_(max-height:560px)]:max-h-none [@media(orientation:landscape)_and_(max-height:560px)]:rounded-none md:mx-auto md:max-w-xl">
      <header className="flex shrink-0 items-center gap-3 pb-2 pl-4 pr-2 pt-3">
        <span className="shrink-0">{icon}</span>
        <div className="min-w-0 flex-1"><h2 ref={title} tabIndex={-1} className="truncate font-display text-lg font-medium leading-tight outline-none!">{name}</h2>
          <p className={clsx("text-sm", mv ? "font-medium text-ember-700" : "text-ink-600")}>{mv ? "Déplacement en cours" : category}</p></div>
        {mv ? <button type="button" onClick={move.recenter} aria-label="Voir le repère sur la carte" className="grid size-11 shrink-0 place-items-center rounded-lg text-ink-700 hover:bg-ink-50 active:bg-ink-100"><LocateFixed className="size-5" /></button>
          : <button type="button" onClick={onClose} aria-label="Fermer le panneau" className="grid size-11 shrink-0 place-items-center rounded-lg text-ink-700 hover:bg-ink-50 active:bg-ink-100"><X className="size-5" /></button>}
      </header>
      <div className="min-h-0 overflow-y-auto overscroll-contain px-4">
        {mv ? <>
          <p className="text-sm text-ink-600">Faites glisser le repère ou sa poignée, ou touchez l&apos;endroit voulu.</p>
          <p className="mt-1 text-sm font-medium tabular-nums" data-live-coords>{fmtCoords(at!.lng, at!.lat)}{at!.info ? <span className="font-normal text-ink-600"> · {at!.info}</span> : null}</p>
        </> : <>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">{rows.map(([l, v]) => <div key={l} className="contents"><dt className="text-ink-500">{l}</dt><dd className="font-medium tabular-nums">{v}</dd></div>)}</dl>
          {note && <p role="status" className="mt-2 rounded-lg bg-pine-50 px-3 py-2 text-sm text-pine-900">{note}</p>}
        </>}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2 p-4 pt-3">
        {mv ? <><Button variant="secondary" className="flex-1" onClick={move.cancel} data-poi-action="annuler"><X className="size-4" />Annuler</Button><Button variant="brand" className="flex-1" disabled={!mv.moved || mv.dragging} onClick={move.validate} data-poi-action="valider"><Check className="size-4" />Valider</Button></>
          : <><Button variant="brand" className="flex-1 px-3!" onClick={onMove} data-poi-action="deplacer"><Move className="size-4" />Déplacer</Button>
            {actions.map((a) => <Button key={a.id} variant="secondary" className={a.danger ? "w-11 shrink-0 px-0! text-danger!" : "flex-1 px-3!"} aria-label={a.label} title={a.label} onClick={a.onClick} data-poi-action={a.id}>{a.icon}{a.danger ? null : a.label}</Button>)}</>}
      </div>
    </section>, host);
}
