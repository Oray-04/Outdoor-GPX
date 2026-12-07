"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { prefersReducedMotion, project, rubberband, velocityOf } from "./spring";

/** Durée commune des entrées et sorties de panneaux (ms). */
export const PRESENCE_MS = 280;

/**
 * Entrée et sortie animées d'un panneau rendu conditionnellement par son parent :
 * `shown` passe à vrai à l'image suivante (entrée), `close()` joue la sortie par le même chemin puis appelle `onClose`.
 */
export function useAnimatedClose(onClose: () => void) {
  const [shown, setShown] = useState(false);
  const closing = useRef(false), cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => { const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true))); return () => cancelAnimationFrame(r); }, []);
  const close = useCallback(() => {
    if (closing.current) return; closing.current = true; setShown(false);
    setTimeout(() => cb.current(), prefersReducedMotion() ? 0 : PRESENCE_MS);
  }, []);
  return { shown, close };
}

/** Classes partagées : voile, panneau latéral droit, fenêtre centrale. */
export const scrimCls = (shown: boolean) => `transition-opacity duration-200 ease-out ${shown ? "opacity-100" : "opacity-0"}`;
export const drawerCls = (shown: boolean) => `transition-transform duration-[280ms] ease-[cubic-bezier(0.32,0.72,0,1)] ${shown ? "translate-x-0" : "translate-x-[calc(100%+1rem)]"}`;
export const dialogCls = (shown: boolean) => `transition-[opacity,transform] duration-200 ease-out ${shown ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2"}`;

/**
 * Fermeture d'un panneau latéral droit au geste : il suit le doigt vers la droite (résistance vers la gauche),
 * et se ferme si le geste, élan compris, dépasse le tiers de sa largeur ; sinon il revient en place.
 * Renvoie une référence à poser sur le panneau. Les zones qui défilent horizontalement gardent leur geste.
 */
export function useSwipeClose(close: () => void) {
  const cleanup = useRef<() => void>(() => {});
  return useCallback((el: HTMLElement | null) => {
    cleanup.current();
    if (!el) return;
    let g: { x: number; y: number; on: boolean | null; hist: { t: number; v: number }[] } | null = null;
    const scrollsX = (t: EventTarget | null) => { for (let n = t as HTMLElement | null; n && n !== el; n = n.parentElement) if (n.scrollWidth > n.clientWidth + 2 && getComputedStyle(n).overflowX !== "visible") return true; return false; };
    const start = (e: TouchEvent) => { if (e.touches.length !== 1 || scrollsX(e.target) || (e.target as HTMLElement).closest("input[type=range]")) { g = null; return; } const p = e.touches[0]; g = { x: p.clientX, y: p.clientY, on: null, hist: [] }; };
    const move = (e: TouchEvent) => {
      if (!g) return; const p = e.touches[0], dx = p.clientX - g.x, dy = p.clientY - g.y;
      if (g.on === null) { if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return; g.on = Math.abs(dx) > Math.abs(dy) && dx > 0; if (!g.on) { g = null; return; } el.style.transition = "none"; g.x = p.clientX; }
      e.preventDefault();
      const d = p.clientX - g.x; el.style.transform = `translate3d(${d >= 0 ? d : -rubberband(-d, el.offsetWidth)}px, 0, 0)`;
      g.hist.push({ t: e.timeStamp, v: p.clientX }); if (g.hist.length > 8) g.hist.shift();
    };
    const end = (e: TouchEvent) => {
      const cur = g; g = null; if (!cur?.on) return;
      const last = cur.hist[cur.hist.length - 1]?.v ?? cur.x, d = last - cur.x, v = e.type === "touchcancel" ? 0 : velocityOf(cur.hist);
      el.style.transition = ""; el.style.transform = "";
      if (d + project(v, 0.995) > el.offsetWidth / 3) close();
    };
    el.addEventListener("touchstart", start, { passive: true }); el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end); el.addEventListener("touchcancel", end);
    cleanup.current = () => { el.removeEventListener("touchstart", start); el.removeEventListener("touchmove", move); el.removeEventListener("touchend", end); el.removeEventListener("touchcancel", end); };
  }, [close]);
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/**
 * Focus d'un panneau ou d'une fenêtre : il entre dans le panneau à l'ouverture (sauf si un champ l'a déjà),
 * reste à l'intérieur avec Tab quand le panneau est modal, et revient au bouton d'origine à la fermeture.
 */
export function useDialogFocus(trap = true) {
  const cleanup = useRef<() => void>(() => {});
  return useCallback((el: HTMLElement | null) => {
    cleanup.current(); cleanup.current = () => {};
    if (!el) return;
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    if (!el.hasAttribute("tabindex")) el.tabIndex = -1;
    const items = () => [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((n) => n.getClientRects().length > 0);
    const r = requestAnimationFrame(() => { if (!el.contains(document.activeElement)) (el.querySelector<HTMLElement>("[data-autofocus]") ?? items()[0] ?? el).focus({ preventScroll: true }); });
    const key = (e: KeyboardEvent) => {
      if (!trap || e.key !== "Tab") return; const f = items(); if (!f.length) { e.preventDefault(); return; }
      const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && (document.activeElement === a || document.activeElement === el)) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    el.addEventListener("keydown", key);
    cleanup.current = () => {
      cancelAnimationFrame(r); el.removeEventListener("keydown", key);
      const now = document.activeElement;
      if (opener?.isConnected && (!now || now === document.body || el.contains(now))) setTimeout(() => opener.focus({ preventScroll: true }), 0);
    };
  }, [trap]);
}

/** Réunit plusieurs références de rappel en une seule, stable. */
export function useMergedRef<T>(...refs: ((n: T | null) => void)[]) {
  return useCallback((n: T | null) => { for (const r of refs) r(n); }, refs); // eslint-disable-line react-hooks/exhaustive-deps
}
