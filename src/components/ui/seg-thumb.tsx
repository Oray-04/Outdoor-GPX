"use client";
import { useEffect } from "react";

/**
 * Fond glissant commun aux sélecteurs sur fond gris (`data-seg`) : l'élément choisi garde son aspect, son fond blanc glisse
 * depuis l'ancien. Positions mesurées et posées en variables CSS (voir globals.css) ; sans script, l'aspect d'origine reste.
 */
const ON = ':scope > :is([aria-selected="true"], [aria-pressed="true"], [aria-current="page"])';

export function SegThumb() {
  useEffect(() => {
    const place = (c: HTMLElement) => {
      const t = c.querySelector<HTMLElement>(ON);
      if (!t || !t.offsetWidth) { delete c.dataset.segOn; return; }
      const first = !c.dataset.segOn;
      if (first) { const s = getComputedStyle(t); c.style.setProperty("--seg-shadow", s.boxShadow); c.style.setProperty("--seg-radius", s.borderRadius); }
      const a = c.getBoundingClientRect(), b = t.getBoundingClientRect();
      c.style.setProperty("--seg-x", `${b.left - a.left - c.clientLeft + c.scrollLeft}px`); c.style.setProperty("--seg-y", `${b.top - a.top - c.clientTop + c.scrollTop}px`);
      c.style.setProperty("--seg-w", `${b.width}px`); c.style.setProperty("--seg-h", `${b.height}px`);
      // première pose sans glissement
      if (first) { c.dataset.segOn = "pose"; requestAnimationFrame(() => requestAnimationFrame(() => { if (c.dataset.segOn) c.dataset.segOn = "pret"; })); }
    };
    const seen = new WeakSet<Element>();
    const size = new ResizeObserver((es) => new Set(es.map((e) => e.target.closest<HTMLElement>("[data-seg]"))).forEach((c) => c && place(c)));
    const watch = (c: HTMLElement) => { for (const e of [c, ...c.children]) if (!seen.has(e)) { seen.add(e); size.observe(e); } place(c); };
    const scan = (n: Element) => { const up = n.closest<HTMLElement>("[data-seg]"); if (up) watch(up); n.querySelectorAll<HTMLElement>("[data-seg]").forEach(watch); };
    scan(document.body);
    const mo = new MutationObserver((ms) => ms.forEach((m) => {
      if (m.type === "attributes") { const p = m.target.parentElement; if (p?.hasAttribute("data-seg")) place(p); }
      else m.addedNodes.forEach((n) => { if (n instanceof HTMLElement) scan(n); });
    }));
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-selected", "aria-pressed", "aria-current"] });
    return () => { mo.disconnect(); size.disconnect(); };
  }, []);
  return null;
}
