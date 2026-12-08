"use client";
import { haptic } from "@/lib/haptic";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { project, prefersReducedMotion, rubberband, spring, velocityOf } from "@/lib/spring";
import clsx from "clsx";

export type SheetState = "peek" | "half" | "full";
const ORDER: SheetState[] = ["peek", "half", "full"];
/** Hauteur de la partie toujours visible du panneau (poignée + en-tête). La carte s'arrête au-dessus. */
export const PEEK = "8rem";

export const isMobileViewport = () => typeof window !== "undefined" && window.matchMedia("(max-width: 1023px)").matches;

/**
 * Panneau latéral sur ordinateur ; sur mobile, feuille coulissante en bas de l'écran à trois hauteurs
 * (glisser la poignée ou l'en-tête, ou toucher la poignée). Le panneau suit le doigt, l'élan au lâcher choisit la hauteur,
 * un ressort le cale et il résiste au-delà des bords. L'en-tête reste toujours visible, le contenu défile.
 */
export function Sheet({ state, onState, header, children, className, label = "Panneau", side = "left", floating = false }: { state: SheetState; onState: (s: SheetState) => void; header: ReactNode; children: ReactNode; className?: string; label?: string; side?: "left" | "right"; floating?: boolean }) {
  const el = useRef<HTMLElement>(null);
  const [mobile, setMobile] = useState(false);
  const [box, setBox] = useState(0); // hauteur de la zone qui contient le panneau
  const cur = useRef<number | null>(null), target = useRef<number | null>(null), stop = useRef<() => void>(() => {});
  const drag = useRef<{ id: number; x0: number; y0: number; from: number; on: boolean; hist: { t: number; v: number }[] } | null>(null);
  const swallowClick = useRef(false);
  const step = (dir: 1 | -1) => onState(ORDER[Math.min(2, Math.max(0, ORDER.indexOf(state) + dir))]);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)"), up = () => setMobile(mq.matches); up();
    mq.addEventListener("change", up); return () => mq.removeEventListener("change", up);
  }, []);
  useEffect(() => {
    const parent = el.current?.parentElement; if (!parent) return;
    const ro = new ResizeObserver(() => setBox(parent.clientHeight)); ro.observe(parent); setBox(parent.clientHeight);
    return () => ro.disconnect();
  }, []);

  // hauteurs visibles : aperçu (poignée + en-tête), moitié, plein ; le panneau garde toujours sa pleine hauteur et se décale
  const rem = typeof window !== "undefined" ? parseFloat(getComputedStyle(document.documentElement).fontSize) || 16 : 16;
  const full = Math.max(0, box - 0.75 * rem);
  const offsetOf = useCallback((s: SheetState) => Math.max(0, full - (s === "peek" ? 8 * rem : s === "half" ? 0.52 * box : full)), [full, box, rem]);
  const apply = (y: number) => { cur.current = y; if (el.current) el.current.style.transform = `translate3d(0, ${y}px, 0)`; };
  const settle = useCallback((to: number, velocity = 0, damping = 1) => {
    stop.current(); target.current = to;
    if (cur.current == null || prefersReducedMotion()) { apply(to); return; }
    stop.current = spring({ from: cur.current, to, velocity, damping, response: 0.32, onUpdate: (v) => apply(v) });
  }, []);

  useLayoutEffect(() => {
    if (!mobile || !box) { stop.current(); cur.current = null; target.current = null; if (el.current) el.current.style.transform = ""; return; }
    if (drag.current?.on) return;
    const to = offsetOf(state);
    if (target.current != null && Math.abs(target.current - to) < 1) return;
    if (cur.current == null) { apply(to); target.current = to; } else settle(to);
  }, [state, mobile, box, offsetOf, settle]);
  useEffect(() => () => stop.current(), []);

  // geste suivi sur toute la fenêtre dès l'appui : le doigt peut quitter la poignée sans perdre le panneau
  const onPointerDown = (e: React.PointerEvent) => {
    if (!mobile || e.button !== 0 || (e.target as HTMLElement).closest("input, select, textarea, [contenteditable=true]")) return;
    const d = { id: e.pointerId, x0: e.clientX, y0: e.clientY, from: cur.current ?? offsetOf(state), on: false, hist: [] as { t: number; v: number }[] };
    drag.current = d;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== d.id) return;
      const dx = ev.clientX - d.x0, dy = ev.clientY - d.y0;
      if (!d.on) {
        if (Math.abs(dy) < 10 && Math.abs(dx) < 10) return; // seuil avant de décider du sens du geste
        if (Math.abs(dx) > Math.abs(dy)) { end(); return; } // geste horizontal : on laisse faire
        d.on = true; stop.current(); d.from = cur.current ?? d.from; d.y0 = ev.clientY;
      }
      ev.preventDefault();
      const max = offsetOf("peek"), raw = d.from + (ev.clientY - d.y0);
      apply(raw < 0 ? -rubberband(-raw, box) : raw > max ? max + rubberband(raw - max, box) : raw);
      d.hist.push({ t: ev.timeStamp, v: ev.clientY }); if (d.hist.length > 8) d.hist.shift();
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== d.id) return; end();
      if (!d.on) return;
      swallowClick.current = true; setTimeout(() => { swallowClick.current = false; }, 0);
      const v = ev.type === "pointercancel" ? 0 : velocityOf(d.hist), landing = (cur.current ?? 0) + project(v);
      const next = ORDER.reduce((a, b) => (Math.abs(offsetOf(b) - landing) < Math.abs(offsetOf(a) - landing) ? b : a));
      settle(offsetOf(next), v, Math.abs(v) > 300 ? 0.8 : 1); // léger rebond seulement si le geste avait de l'élan
      if (next !== state) { haptic(); onState(next); }
    };
    const end = () => { drag.current = null; removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); };
    addEventListener("pointermove", move, { passive: false }); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  };

  // le contenu peut aussi tirer le panneau : vers le bas quand la liste est déjà en haut, vers le haut tant que le panneau n'est pas plein
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const c = body.current; if (!c || !mobile) return;
    let t0: { x: number; y: number; from: number; on: boolean | null; hist: { t: number; v: number }[] } | null = null;
    const start = (e: TouchEvent) => { if (e.touches.length !== 1) { t0 = null; return; } const p = e.touches[0]; t0 = { x: p.clientX, y: p.clientY, from: cur.current ?? offsetOf(state), on: null, hist: [] }; };
    const move = (e: TouchEvent) => {
      const d = t0; if (!d) return; const p = e.touches[0], dx = p.clientX - d.x, dy = p.clientY - d.y;
      if (d.on === null) {
        if (Math.abs(dy) < 10 && Math.abs(dx) < 10) return;
        const atTop = c.scrollTop <= 0;
        d.on = Math.abs(dy) > Math.abs(dx) && ((dy > 0 && atTop) || (dy < 0 && state !== "full"));
        if (!d.on) { t0 = null; return; }
        stop.current(); d.from = cur.current ?? d.from; d.y = p.clientY;
      }
      e.preventDefault();
      const max = offsetOf("peek"), raw = d.from + (p.clientY - d.y);
      apply(raw < 0 ? -rubberband(-raw, box) : raw > max ? max + rubberband(raw - max, box) : raw);
      d.hist.push({ t: e.timeStamp, v: p.clientY }); if (d.hist.length > 8) d.hist.shift();
    };
    const end = (e: TouchEvent) => {
      const d = t0; t0 = null; if (!d?.on) return;
      const v = e.type === "touchcancel" ? 0 : velocityOf(d.hist), landing = (cur.current ?? 0) + project(v);
      const next = ORDER.reduce((a, b) => (Math.abs(offsetOf(b) - landing) < Math.abs(offsetOf(a) - landing) ? b : a));
      settle(offsetOf(next), v, Math.abs(v) > 300 ? 0.8 : 1);
      if (next !== state) { haptic(); onState(next); }
    };
    c.addEventListener("touchstart", start, { passive: true }); c.addEventListener("touchmove", move, { passive: false });
    c.addEventListener("touchend", end); c.addEventListener("touchcancel", end);
    return () => { c.removeEventListener("touchstart", start); c.removeEventListener("touchmove", move); c.removeEventListener("touchend", end); c.removeEventListener("touchcancel", end); };
  }, [mobile, state, box, offsetOf, settle, onState]);

  return (
    <aside ref={el} data-s={state} aria-label={label}
      className={clsx("absolute inset-x-0 bottom-0 z-30 flex h-[calc(100%-0.75rem)] flex-col rounded-t-2xl bg-white shadow-[0_-2px_8px_rgb(16_24_20/0.10)] will-change-transform lg:will-change-auto",
        floating ? "sheet-float lg:z-20 lg:!h-auto lg:min-h-0 lg:overflow-hidden lg:rounded-3xl lg:bg-white/85 lg:shadow-[0_16px_40px_-12px_rgb(16_24_20/0.30)] lg:ring-1 lg:ring-ink-900/10 lg:backdrop-blur-xl lg:backdrop-saturate-150"
          : clsx("lg:static lg:z-auto lg:!h-auto lg:min-h-0 lg:shrink-0 lg:rounded-none lg:border-ink-900/8 lg:shadow-none", side === "left" ? "lg:w-[23rem] lg:border-r" : "lg:w-[22rem] lg:border-l"), className)}>
      <div className="shrink-0 touch-pan-x lg:touch-auto" onPointerDown={onPointerDown}
        onClickCapture={(e) => { if (swallowClick.current) { e.stopPropagation(); e.preventDefault(); } }}>
        <button type="button" onClick={() => step(state === "full" ? -1 : 1)} aria-label={state === "full" ? "Réduire le panneau" : "Agrandir le panneau"} aria-expanded={state !== "peek"}
          className="relative mx-auto flex h-6 w-full cursor-grab items-center justify-center after:absolute after:inset-x-0 after:-inset-y-2 after:content-[''] active:cursor-grabbing lg:hidden"><span className="h-1.5 w-10 rounded-full bg-ink-200" /></button>
        {header}
      </div>
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain" style={mobile && box ? { paddingBottom: offsetOf(state) } : undefined}>{children}</div>
    </aside>
  );
}
