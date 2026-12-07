/**
 * Mouvement physique, d'après « Designing Fluid Interfaces » (Apple, WWDC 2018) :
 * ressort réglé par un taux d'amortissement et un temps de réponse, projection de l'élan, résistance aux bords.
 */

export interface SpringOptions {
  from: number; to: number;
  /** vitesse initiale en unités par seconde (celle du doigt au lâcher) */
  velocity?: number;
  /** 1 = sans rebond ; < 1 = léger dépassement */
  damping?: number;
  /** temps de réponse en secondes (plus petit = plus vif) */
  response?: number;
  onUpdate: (v: number, velocity: number) => void;
  onComplete?: () => void;
}

/** Anime une valeur par un ressort ; renvoie une fonction d'arrêt (l'animation est interruptible à tout instant). */
export function spring({ from, to, velocity = 0, damping = 1, response = 0.35, onUpdate, onComplete }: SpringOptions): () => void {
  const k = (2 * Math.PI / response) ** 2, c = (4 * Math.PI * damping) / response;
  let x = from, v = velocity, last = performance.now(), raf = 0, stopped = false;
  const tick = (now: number) => {
    if (stopped) return;
    let dt = Math.min(0.064, (now - last) / 1000); last = now;
    // intégration en petits pas pour rester stable même si une image est en retard
    while (dt > 0) { const h = Math.min(dt, 1 / 240); const a = -k * (x - to) - c * v; v += a * h; x += v * h; dt -= h; }
    if (Math.abs(x - to) < 0.5 && Math.abs(v) < 5) { onUpdate(to, 0); onComplete?.(); return; }
    onUpdate(x, v); raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => { stopped = true; cancelAnimationFrame(raf); };
}

/** Distance parcourue par l'élan après le lâcher (fonction de projection d'Apple ; 0,998 = défilement normal). */
export const project = (velocity: number, deceleration = 0.998) => ((velocity / 1000) * deceleration) / (1 - deceleration);

/** Résistance progressive au-delà d'une limite : plus on dépasse, moins l'élément suit. */
export const rubberband = (overshoot: number, dimension: number, constant = 0.55) => (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));

/** Vitesse (unités/s) estimée sur les derniers points d'un geste. */
export function velocityOf(history: { t: number; v: number }[]): number {
  const now = history[history.length - 1]; if (!now) return 0;
  const old = history.find((p) => now.t - p.t <= 100) ?? history[0];
  const dt = (now.t - old.t) / 1000;
  return dt > 0 ? (now.v - old.v) / dt : 0;
}

export const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Défilement programmé : en douceur, sauf si l'utilisateur a demandé moins de mouvement. */
export const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? "auto" : "smooth");
