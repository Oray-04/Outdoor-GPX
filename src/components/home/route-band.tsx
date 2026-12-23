"use client";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { FadeImg } from "@/components/ui/fade-img";
import { prefersReducedMotion } from "@/lib/spring";

export interface BandItem {
  key: string; name: string; place: string; tag: string; href: string;
  /** Vue aérienne et portion du tracé visible dessus (repère 600 × 400). Absentes pour un événement : la carte mène alors directement à sa page. */
  photo?: { src: string; trace: string };
}

const WIDE = 768;
const GAP = 22, INSET = 16; // INSET : place pour l'inclinaison des cartes aux bords
/**
 * Dimensions pour `n` cartes : largeur, pas entre deux cartes, creux de la courbe aux bords, inclinaison.
 * Au téléphone, la bande glisse et la carte suivante dépasse. Au-delà, `fit` cartes entières tiennent exactement dans la largeur.
 */
const dims = (w: number, n: number) => {
  if (w < WIDE) return { card: 224, step: 240, drop: 34, tilt: 4, fit: 0 };
  const fit = Math.floor((w - 2 * INSET + GAP) / ((w < 1100 ? 205 : 236) + GAP)), shown = Math.min(n, fit);
  const card = Math.min(n < fit ? 280 : Infinity, (w - 2 * INSET - (shown - 1) * GAP) / shown); // peu de cartes : taille plafonnée, groupe centré
  return { card, step: card + GAP, drop: 56, tilt: 5, fit };
};
const PAUSE_MS = 4000, SPEED = 20; // avance d'une carte toutes les 4 s ; au téléphone, 20 px/s

/**
 * Bande de cartes en arc de cercle, centrée. Si tout ne tient pas, elle avance lentement, carte par carte (en continu au téléphone). En pause au survol, au toucher, au clavier et hors de l'écran ;
 * aucun défilement automatique si le mouvement réduit est demandé. Au repos, aucune carte n'est coupée, sauf au téléphone.
 */
export function RouteBand({ items, sel, onSelect, playing, onPlaying, children }: { items: BandItem[]; sel: string | null; onSelect: (key: string) => void; playing: boolean; onPlaying: (on: boolean) => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(0);
  const n = items.length, d = dims(w, n), loop = w > 0 && (d.fit ? n > d.fit : n * d.step >= w + d.step * 0.3);
  const copies = loop ? Math.max(2, Math.ceil((w + 2 * d.step) / (n * d.step))) : 1;
  const slack = d.fit ? 0 : Math.max(0, n * d.step - (d.step - d.card) - (w - 32)); // débordement quand la bande ne boucle pas
  const moves = loop || slack > 0;
  // position : hors de l'état React, elle change à chaque image
  const s = useRef({ off: 0, vel: 0, dir: 1, goal: null as number | null, hold: false, wake: 0, moved: false, drag: null as null | { x: number; off: number; px: number; t: number; v: number } });

  useEffect(() => {
    const el = box.current!, ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el); return () => ro.disconnect();
  }, []);

  const place = useCallback(() => {
    const total = n * copies * d.step, half = w / 2;
    box.current?.querySelectorAll<HTMLElement>("[data-card]").forEach((c, i) => {
      let x: number;
      if (loop) { x = (((i * d.step - s.current.off) % total) + total) % total; if (x > total - d.step) x -= total; }
      else x = (slack > 0 ? 16 : (w - n * d.step + d.step - d.card) / 2) + i * d.step - s.current.off;
      const t = (x + d.card / 2 - half) / half;
      c.style.transform = `translate3d(${x.toFixed(2)}px, ${(d.drop * t * t).toFixed(2)}px, 0) rotate(${(t * d.tilt).toFixed(2)}deg)`;
      // une carte qui quitte la largeur s'efface au lieu d'être coupée
      const out = d.fit ? Math.max(0, INSET - x, x + d.card - (w - INSET)) : 0, op = Math.max(0, 1 - out / (d.card * 0.5));
      c.style.opacity = op > 0.99 ? "" : op.toFixed(3);
      c.style.visibility = op === 0 || x > w + 60 || x < -d.card - 60 ? "hidden" : "visible";
    });
  }, [n, copies, loop, slack, w, d.step, d.card, d.drop, d.tilt, d.fit]);
  /** Position au repos la plus proche : cartes entières. */
  const snap = useCallback((off: number) => (d.fit ? Math.round((off + INSET) / d.step) * d.step - INSET : off), [d.fit, d.step]);

  // départ : la première carte au centre
  useEffect(() => { if (!w) return; const c = s.current; c.off = !loop ? 0 : d.fit ? -INSET - Math.floor(d.fit / 2) * d.step : -(w - d.card) / 2; c.wake = performance.now() + PAUSE_MS; c.vel = 0; c.goal = null; c.dir = 1; place(); }, [w, loop, d.card, d.step, d.fit, place]);

  useEffect(() => {
    if (!w || !moves) return;
    const el = box.current!, reduce = prefersReducedMotion();
    let id = 0, last = 0;
    const clamp = () => { const c = s.current; if (loop) return; if (c.off < 0) { c.off = 0; c.dir = 1; c.vel = 0; } if (c.off > slack) { c.off = slack; c.dir = -1; c.vel = 0; } };
    const tick = (t: number) => {
      const c = s.current, dt = last ? Math.min(40, t - last) / 1000 : 0, before = c.off; last = t;
      if (c.goal !== null) { c.off += (c.goal - c.off) * Math.min(1, dt * 9); if (reduce || Math.abs(c.goal - c.off) < 0.4) { c.off = c.goal; c.goal = null; } }
      else if (c.drag) { /* suit le doigt */ }
      else if (Math.abs(c.vel) > 4) { c.off += c.vel * dt; c.vel *= Math.pow(0.04, dt); }
      else if (playing && !c.hold && t > c.wake) { if (d.fit) { c.goal = snap(c.off) + d.step; c.wake = t + PAUSE_MS; } else c.off += c.dir * SPEED * dt; }
      clamp(); if (c.off !== before) place();
      id = requestAnimationFrame(tick);
    };
    const io = new IntersectionObserver(([e]) => { cancelAnimationFrame(id); last = 0; if (e.isIntersecting) id = requestAnimationFrame(tick); });
    io.observe(el);
    const move = (e: PointerEvent) => {
      const c = s.current, g = c.drag; if (!g) return;
      const dx = e.clientX - g.x; if (!c.moved && Math.abs(dx) < 6) return;
      const now = performance.now(), dt = Math.max(1, now - g.t);
      c.moved = true; el.dataset.drag = ""; g.v = 0.7 * g.v + 0.3 * ((g.px - e.clientX) / dt) * 1000; g.t = now; g.px = e.clientX; c.off = g.off - dx; clamp(); place();
    };
    const up = (e: PointerEvent) => {
      const c = s.current, g = c.drag; if (!g) return;
      if (e.type === "pointerup" && c.moved && performance.now() - g.t < 80 && !reduce) c.vel = Math.max(-1600, Math.min(1600, g.v));
      if (d.fit) { c.goal = snap(c.off + c.vel * 0.25); c.vel = 0; }
      c.drag = null; delete el.dataset.drag; c.wake = performance.now() + 2500;
    };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
    return () => { cancelAnimationFrame(id); io.disconnect(); removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); };
  }, [w, moves, loop, slack, playing, d.fit, d.step, snap, place]);

  const goTo = (off: number) => { const c = s.current; c.vel = 0; c.goal = loop ? snap(off) : Math.max(0, Math.min(off, slack)); };
  const nudge = (k: number) => { goTo((s.current.goal ?? s.current.off) + k * d.step); s.current.wake = performance.now() + PAUSE_MS; };
  const ctl = "grid size-11 place-items-center rounded-full text-ink-600 transition-colors hover:bg-ink-900/[0.06] hover:text-ink-950";

  return (
    <>
      <div
        ref={box} role="group" aria-label="Parcours de la région" data-band
        className={clsx("home-frame atlas-fade relative mt-1 h-[21rem] touch-pan-y select-none overflow-clip md:h-[23.25rem]", moves && "cursor-grab data-[drag]:cursor-grabbing")}
        onPointerEnter={(e) => { if (e.pointerType === "mouse") s.current.hold = true; }}
        onPointerLeave={(e) => { if (e.pointerType === "mouse") s.current.hold = false; }}
        onPointerDown={(e) => { const c = s.current; c.moved = false; if (e.button || !moves) return; c.goal = null; c.vel = 0; c.drag = { x: e.clientX, off: c.off, px: e.clientX, t: performance.now(), v: 0 }; }}
        onClickCapture={(e) => { if (s.current.moved && e.detail) { e.preventDefault(); e.stopPropagation(); } }}
        onFocus={(e) => {
          const c = (e.target as HTMLElement).closest<HTMLElement>("[data-card]"); if (!c || !e.target.matches(":focus-visible")) return;
          s.current.hold = true; box.current!.scrollLeft = 0; if (moves) goTo(s.current.off + new DOMMatrix(c.style.transform).m41 + d.card / 2 - w / 2);
        }}
        onBlur={() => { s.current.hold = false; }}
        onKeyDown={(e) => {
          const k = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (!k) return;
          const main = [...box.current!.querySelectorAll<HTMLElement>("[data-main]")], i = main.findIndex((m) => m.parentElement!.contains(document.activeElement));
          e.preventDefault(); main[(i + k + n) % n]?.focus();
        }}
      >
        {w > 0 && Array.from({ length: copies }, (_, c) => items.map((it) => <Card key={`${c}:${it.key}`} it={it} on={it.key === sel} copy={c > 0} width={d.card} onSelect={onSelect} />))}
      </div>
      <div className="home-frame home-pad flex min-h-11 items-center justify-between gap-5 px-4 pb-6 sm:px-6">
        {children}
        {moves && (
          <div className="flex shrink-0 gap-1">
            <button type="button" className={ctl} aria-label="Parcours précédent" onClick={() => nudge(-1)}><ChevronLeft className="size-5" /></button>
            <button type="button" className={ctl} aria-label={playing ? "Arrêter le défilement" : "Lancer le défilement"} onClick={() => { s.current.wake = 0; onPlaying(!playing); }}>{playing ? <Pause className="size-5" /> : <Play className="size-5" />}</button>
            <button type="button" className={ctl} aria-label="Parcours suivant" onClick={() => nudge(1)}><ChevronRight className="size-5" /></button>
          </div>
        )}
      </div>
    </>
  );
}

/** Une carte : la toucher montre son tracé sur la carte de France, « Ouvrir » mène à l'itinéraire. `copy` : double de la boucle, masqué aux lecteurs d'écran. */
function Card({ it, on, copy, width, onSelect }: { it: BandItem; on: boolean; copy: boolean; width: number; onSelect: (key: string) => void }) {
  const main = "absolute inset-0 z-[1] size-full cursor-[inherit] rounded-[var(--radius-card)] focus-visible:-outline-offset-2", tab = copy ? -1 : undefined;
  return (
    <div data-card={it.key} aria-hidden={copy || undefined} style={{ width }} className={clsx("absolute left-0 top-3.5 overflow-hidden rounded-[var(--radius-card)] bg-white will-change-transform", on ? "ring-2 ring-ember-500" : "ring-1 ring-ink-900/10")}>
      {it.photo ? <button type="button" data-main={copy ? undefined : ""} tabIndex={tab} aria-pressed={on} aria-label={`${it.name}, ${it.place} : voir le tracé sur la carte`} onClick={() => onSelect(it.key)} className={main} />
        : <Link href={it.href} data-main={copy ? undefined : ""} tabIndex={tab} draggable={false} aria-label={`${it.name}, ${it.place}`} className={main} />}
      <div className="relative aspect-[3/2] bg-sage-200">
        {it.photo && <>
          <FadeImg src={it.photo.src} alt={`Vue aérienne de l'itinéraire ${it.name}`} width={600} height={400} loading="lazy" decoding="async" draggable={false} className="size-full object-cover" />
          <svg viewBox="0 0 600 400" className="absolute inset-0 size-full" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={it.photo.trace} stroke="#fff" strokeWidth={13} /><path d={it.photo.trace} stroke="var(--color-ember-500)" strokeWidth={7} /></svg>
        </>}
        <span className="absolute left-2.5 top-2.5 rounded-lg bg-white px-2 py-1 text-xs font-medium text-ink-950">{it.tag}</span>
        {it.photo && on && <Link href={it.href} tabIndex={tab} draggable={false} aria-label={`Ouvrir ${it.name}`} className="absolute bottom-0 right-0 z-[2] flex h-14 items-end p-2.5"><span className="inline-flex h-9 items-center rounded-lg bg-ember-600 px-4 text-sm font-medium text-white transition-colors hover:bg-ember-700">Ouvrir</span></Link>}
      </div>
      <div className="px-3.5 pb-3.5 pt-3">
        <h3 className="line-clamp-2 h-[2.6em] text-[0.9375rem] leading-[1.3] text-ink-950">{it.name}</h3>
        <span className="mt-0.5 block truncate text-[0.8125rem] text-ink-500">{it.place}</span>
      </div>
    </div>
  );
}
