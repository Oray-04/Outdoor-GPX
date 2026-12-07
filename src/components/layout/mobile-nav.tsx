"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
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
  const active = (h: string) => path.startsWith(h);
  const moreActive = MORE.some((m) => active(m.href));

  if (path.startsWith("/integrer")) return null; // vue intégrable : aucune navigation du site
  return (
    <>
      {open && (
        <div className="fixed inset-0 z-[60] md:hidden" role="dialog" aria-modal="true" aria-label="Plus de pages">
          <button type="button" aria-label="Fermer le menu" className="absolute inset-0 bg-ink-950/55" onClick={() => setOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 rounded-t-3xl bg-paper p-4 pb-[calc(4.5rem+env(safe-area-inset-bottom))] shadow-lift">
            <div className="mb-3 flex items-center justify-between"><p className="font-display text-lg font-medium">Menu</p><button type="button" aria-label="Fermer" onClick={() => setOpen(false)} className="grid size-10 place-items-center rounded-lg hover:bg-ink-100"><X className="size-4" /></button></div>
            <div className="grid max-h-[60vh] gap-4 overflow-y-auto">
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
      <nav aria-label="Navigation principale" className="fixed inset-x-0 bottom-0 z-[70] bg-ink-900 border-t border-white/10 pb-[env(safe-area-inset-bottom)] md:hidden">
        <ul className="mx-auto grid h-14 max-w-xl grid-cols-5">
          {MAIN.map(({ href, label, icon: I }) => (
            <li key={href}><Link href={href} aria-current={active(href) ? "page" : undefined} className={clsx("relative flex h-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors", active(href) ? "text-white before:absolute before:top-0 before:h-0.5 before:w-8 before:rounded-full before:bg-brass-400" : "text-white/55")}><I className={clsx("size-5", active(href) && "stroke-[2.2] text-brass-400")} />{label}</Link></li>
          ))}
          <li><button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={clsx("flex h-full w-full flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors", open || moreActive ? "text-white" : "text-white/55")}><Menu className="size-4" />Plus</button></li>
        </ul>
      </nav>
    </>
  );
}
