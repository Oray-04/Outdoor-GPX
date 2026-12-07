"use client";
import { haptic } from "./haptic";
import { prefersReducedMotion, spring } from "./spring";

/**
 * Élément soulevé pendant un glisser-déposer de réordonnancement : il suit le doigt (en tenant compte du défilement),
 * laisse passer le pointeur pour repérer la cible, puis se pose à sa nouvelle place par un ressort (technique FLIP).
 */
export function liftFollow(el: HTMLElement | null, startClientY: number) {
  const startPageY = startClientY + scrollY;
  if (el) {
    el.style.position = el.style.position || "relative"; el.style.zIndex = "30"; el.style.pointerEvents = "none";
    el.style.boxShadow = "var(--shadow-lift)"; el.style.transition = "box-shadow 150ms ease-out";
  }
  let dy = 0;
  const reset = () => { if (!el) return; el.style.zIndex = ""; el.style.pointerEvents = ""; el.style.boxShadow = ""; el.style.transform = ""; el.style.transition = ""; };
  return {
    move(clientY: number) { dy = clientY + scrollY - startPageY; if (el) el.style.transform = `translate3d(0, ${dy}px, 0)`; },
    /** dépôt sur une cible : `commit` réordonne les données, puis l'élément glisse de sa position visuelle vers sa place */
    drop(selector: string, commit: () => void) {
      const before = el?.getBoundingClientRect().top ?? null; reset(); commit(); haptic();
      if (before == null || prefersReducedMotion()) return;
      requestAnimationFrame(() => {
        const n = document.querySelector<HTMLElement>(selector); if (!n) return;
        const from = before - n.getBoundingClientRect().top; if (Math.abs(from) < 1) return;
        n.style.transform = `translate3d(0, ${from}px, 0)`;
        spring({ from, to: 0, response: 0.3, onUpdate: (v) => { n.style.transform = v ? `translate3d(0, ${v}px, 0)` : ""; } });
      });
    },
    /** aucune cible : retour en place */
    cancel() {
      if (!el || prefersReducedMotion() || !dy) return reset();
      const from = dy; el.style.pointerEvents = ""; el.style.boxShadow = "";
      spring({ from, to: 0, response: 0.3, onUpdate: (v) => { el.style.transform = v ? `translate3d(0, ${v}px, 0)` : ""; }, onComplete: reset });
    },
  };
}
