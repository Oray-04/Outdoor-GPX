"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { PRESENCE_MS, scrimCls, useDialogFocus, useMergedRef } from "@/lib/presence";
import { prefersReducedMotion, project, rubberband, spring, velocityOf } from "@/lib/spring";
import { Compass, PenLine, Sparkles, Route as RouteIcon, Menu, X, CalendarDays, FileUp, WifiOff, User, Briefcase, Apple, FolderHeart } from "lucide-react";
import clsx from "clsx";
import { useAuth } from "@/lib/auth";

const MAIN = [
  { href: "/explorer", label: "Explorer", icon: Compass },
  { href: "/creer", label: "Créer", icon: PenLine },
  { href: "/parcours", label: "Bibliothèque", icon: RouteIcon },
  { href: "/evenements", label: "Événements", icon: CalendarDays },
] as const;

/** Menu « Plus », rangé par univers. */
const MORE_GROUPS: { title: string; items: { href: string; label: string; icon: typeof User }[] }[] = [
  { title: "Parcours", items: [
    { href: "/generer", label: "Générer", icon: Sparkles },
    { href: "/fichiers", label: "Fichiers GPS", icon: FileUp },
    { href: "/hors-ligne", label: "Hors ligne", icon: WifiOff },
  ] },
  { title: "Événements", items: [{ href: "/organisateurs", label: "Organisateur", icon: Briefcase }] },
  { title: "Et aussi", items: [
    { href: "/nutrition", label: "Nutrition", icon: Apple },
    { href: "/collections", label: "Collections", icon: FolderHeart },
    { href: "/compte", label: "Mon espace", icon: User },
  ] },
];
const MORE = MORE_GROUPS.flatMap((g) => g.items);

/** Barre de navigation basse (téléphone et tablette) : les 4 outils principaux + un menu « Plus ». */
export function MobileNav() {
  const path = usePathname();
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [path]);
  // Safari iOS n'applique l'état :active au toucher qu'en présence d'un écouteur touchstart
  useEffect(() => { const f = () => {}; document.addEventListener("touchstart", f, { passive: true }); return () => document.removeEventListener("touchstart", f); }, []);
  useEffect(() => { if (!open) return; const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false); window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [open]);
  // présence animée : le menu monte depuis la barre et redescend par le même chemin ; il se ferme aussi en le faisant glisser
  const [mounted, setMounted] = useState(false), [shown, setShown] = useState(false);
  const panel = useRef<HTMLDivElement | null>(null);
  const setPanel = useCallback((n: HTMLDivElement | null) => { panel.current = n; }, []);
  const plusRef = useMergedRef(setPanel, useDialogFocus());
  useEffect(() => {
    if (open) { if (panel.current) { panel.current.style.transform = ""; panel.current.style.transition = ""; } setMounted(true); const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true))); return () => cancelAnimationFrame(r); }
    setShown(false); const t = setTimeout(() => setMounted(false), prefersReducedMotion() ? 0 : PRESENCE_MS); return () => clearTimeout(t);
  }, [open]);
  const dragDown = (e: React.PointerEvent) => {
    const el = panel.current; if (!el || e.button !== 0 || (e.target as HTMLElement).closest("a, input, [data-scroll]")) return;
    const y0 = e.clientY, x0 = e.clientX, hist: { t: number; v: number }[] = []; let on = false;
    const move = (ev: PointerEvent) => {
      const dy = ev.clientY - y0;
      if (!on) { if (Math.abs(dy) < 10) return; if (Math.abs(ev.clientX - x0) > Math.abs(dy)) return end(); on = true; el.style.transition = "none"; }
      el.style.transform = `translate3d(0, ${dy > 0 ? dy : -rubberband(-dy, el.offsetHeight)}px, 0)`;
      hist.push({ t: ev.timeStamp, v: ev.clientY }); if (hist.length > 8) hist.shift();
    };
    const up = (ev: PointerEvent) => {
      end(); if (!on) return;
      const dy = ev.clientY - y0, v = velocityOf(hist), from = dy > 0 ? dy : -rubberband(-dy, el.offsetHeight);
      const shut = dy + project(v, 0.995) > el.offsetHeight / 4; // l'élan décide : un petit geste rapide suffit
      const done = () => { el.style.transition = ""; el.style.transform = ""; };
      if (prefersReducedMotion()) { done(); if (shut) setOpen(false); return; }
      // le ressort repart de la position et de la vitesse du doigt
      spring({ from, to: shut ? el.offsetHeight : 0, velocity: v, damping: 1, response: 0.3, onUpdate: (y) => { el.style.transform = `translate3d(0, ${y}px, 0)`; },
        onComplete: () => { if (shut) setOpen(false); else done(); } });
    };
    const end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  };
  const active = (h: string) => path.startsWith(h);
  const moreActive = MORE.some((m) => active(m.href));

  if (path.startsWith("/integrer")) return null; // vue intégrable : aucune navigation du site
  return (
    <>
      {mounted && (
        <div className="fixed inset-0 z-[60] md:hidden" role="dialog" aria-modal="true" aria-label="Plus de pages">
          <button type="button" aria-label="Fermer le menu" className={clsx("absolute inset-0 bg-ink-950/55", scrimCls(shown))} onClick={() => setOpen(false)} />
          <div ref={plusRef} onPointerDown={dragDown} className={clsx("absolute inset-x-0 bottom-0 rounded-t-3xl bg-paper p-4 pb-[calc(4.5rem+env(safe-area-inset-bottom))] shadow-lift transition-transform duration-[280ms] ease-[cubic-bezier(0.32,0.72,0,1)]", shown ? "translate-y-0" : "translate-y-full")}>
            <span className="-mx-4 -mt-4 mb-1 block touch-none py-3" aria-hidden="true"><span className="mx-auto block h-1.5 w-10 rounded-full bg-ink-200" /></span>
            <div className="mb-3 flex touch-none items-center justify-between"><p className="font-display text-lg font-medium">Menu</p><button type="button" aria-label="Fermer" onClick={() => setOpen(false)} className="grid size-10 place-items-center rounded-lg hover:bg-ink-100"><X className="size-4" /></button></div>
            <div className="grid max-h-[60vh] gap-4 overflow-y-auto" data-scroll>
              {MORE_GROUPS.map((g) => (
                <section key={g.title}><h2 className="eyebrow mb-2">{g.title}</h2>
                  <ul className="grid grid-cols-3 gap-2">
                    {g.items.map(({ href, label, icon: I }) => (
                      <li key={href}><Link href={href === "/compte" && auth.enabled && !auth.user ? "/connexion" : href} className={clsx("flex min-h-[4.5rem] flex-col items-center justify-center gap-1 rounded-xl p-2 text-center text-xs font-medium", active(href) ? "bg-pine-600 text-white" : "bg-white text-ink-700 ring-1 ring-ink-900/8")}><I className="size-5" />{label}</Link></li>
                    ))}
                  </ul>
                </section>))}
            </div>
          </div>
        </div>
      )}
      <nav aria-label="Navigation principale" className="fixed inset-x-0 bottom-0 z-[70] border-t border-ink-900/8 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        <ul className="mx-auto grid h-14 max-w-xl grid-cols-5">
          {MAIN.map(({ href, label, icon: I }) => (
            <li key={href}><Link href={href} aria-current={active(href) ? "page" : undefined} className={clsx("relative flex h-full flex-col items-center justify-center gap-1 text-xs font-medium transition-colors", active(href) ? "text-pine-700 before:absolute before:top-0 before:h-0.5 before:w-8 before:rounded-full before:bg-ember-600" : "text-ink-500")}><I className={clsx("size-[1.125rem]", active(href) && "text-pine-700")} />{label}</Link></li>
          ))}
          <li><button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={clsx("flex h-full w-full flex-col items-center justify-center gap-1 text-xs font-medium transition-colors", open || moreActive ? "text-pine-700" : "text-ink-500")}><Menu className="size-[1.125rem]" />Plus</button></li>
        </ul>
      </nav>
    </>
  );
}
