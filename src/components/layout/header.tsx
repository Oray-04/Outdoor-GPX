"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, User } from "lucide-react";
import clsx from "clsx";
import { Logo } from "@/components/ui/logo";
import { ButtonLink } from "@/components/ui/button";
import { NAV } from "@/lib/site";
import { useAuth } from "@/lib/auth";

export function Header() {
  const leaveT = useRef<ReturnType<typeof setTimeout> | undefined>(undefined); // délai de grâce avant de fermer un menu au survol
  const [scrolled, setScrolled] = useState(false);
  const path = usePathname();
  const auth = useAuth();
  const [menu, setMenu] = useState<string | null>(null);
  useEffect(() => setMenu(null), [path]);

  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  if (path.startsWith("/integrer")) return null; // vue intégrable : aucune navigation du site
  // accueil : mêmes entrées, plus discret (fond de la page, menu centré, « Créer un parcours » est déjà le bouton principal)
  const home = path === "/", guest = auth.enabled && !auth.user;
  return (
    <header className={clsx("z-50 text-ink-900", home ? "relative bg-paper" : "sticky top-0 border-b border-ink-900/8 bg-white transition-shadow duration-150", scrolled && !home && "shadow-card")}>
      <div className={clsx("mx-auto flex h-16 items-center gap-3 px-4 sm:px-6 lg:gap-6", home ? "home-frame home-pad md:grid md:h-19 md:grid-cols-[1fr_auto_1fr]" : "max-w-7xl")}>
        <Link href="/" aria-label="Accueil Crête" className="justify-self-start transition-opacity hover:opacity-90"><Logo /></Link>
        <nav aria-label="Navigation principale" className="hidden flex-1 items-center gap-1 md:flex lg:gap-1">
          {NAV.map((g) => {
            const on = g.match.some((m) => path.startsWith(m));
            const cls = clsx("relative flex items-center gap-1 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition-colors after:absolute after:inset-x-3.5 after:-bottom-px after:h-px after:origin-left after:bg-ember-600 after:transition-transform after:duration-300", on ? "text-ink-950 after:scale-x-100" : "text-ink-600 hover:text-ink-950 after:scale-x-0 hover:after:scale-x-100");
            if (!g.items) return <Link key={g.id} href={g.href} aria-current={on ? "page" : undefined} className={cls}>{g.label}</Link>;
            const open = menu === g.id;
            return (
              <div key={g.id} className="relative" onMouseEnter={() => { clearTimeout(leaveT.current); setMenu(g.id); }} onMouseLeave={() => { clearTimeout(leaveT.current); leaveT.current = setTimeout(() => setMenu((m) => (m === g.id ? null : m)), 150); }} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setMenu((m) => (m === g.id ? null : m)); }}>
                <button type="button" aria-haspopup="true" aria-expanded={open} onClick={() => setMenu(open ? null : g.id)} onKeyDown={(e) => { if (e.key === "Escape") setMenu(null); }} className={cls}>{g.label}<ChevronDown className={clsx("size-4 transition-transform duration-200", open && "rotate-180")} /></button>
                {(
                  <div className={clsx("absolute left-0 top-full z-50 origin-top-left pt-2 transition-[opacity,transform,visibility] duration-150 ease-out", open ? "visible translate-y-0 opacity-100" : "pointer-events-none invisible -translate-y-1 opacity-0")} aria-hidden={!open}>
                    <ul role="menu" aria-label={g.label} className="w-80 rounded-2xl border border-ink-900/8 bg-white p-2 shadow-lift">
                      {g.items.map((it) => (
                        <li key={it.href} role="none"><Link role="menuitem" href={it.href} onClick={() => setMenu(null)} className={clsx("block rounded-xl px-3 py-3 transition-colors hover:bg-ink-50", path === it.href.split("?")[0].replace(/\/$/, "") || path === it.href.split("?")[0] ? "bg-pine-50" : "")}>
                          <span className="block text-sm font-medium text-ink-900">{it.label}</span>{it.hint && <span className="block text-xs text-ink-500">{it.hint}</span>}
                        </Link></li>))}
                    </ul>
                  </div>)}
              </div>);
          })}
        </nav>
        <div className={clsx("ml-auto hidden items-center gap-1 md:flex lg:gap-2", home && "home-end")}>
          {guest && <Link href="/connexion" className="inline-flex h-10 items-center px-2 text-sm font-medium text-ink-600 underline-offset-4 transition-colors hover:text-ink-950 hover:underline lg:h-9">{home ? "Se connecter" : "Connexion"}</Link>}
          <ButtonLink href="/compte" variant="ghost" size="sm"><User className="size-4" /><span className={home ? undefined : "max-lg:sr-only"}>{auth.user ? auth.name ?? "Mon espace" : "Mon espace"}</span></ButtonLink>
          {!home && <ButtonLink href="/creer" size="sm">Créer un parcours</ButtonLink>}
        </div>
        <div className="ml-auto flex items-center gap-1 md:hidden">{home ? <Link href={guest ? "/connexion" : "/compte"} className="inline-flex h-11 items-center text-[0.9375rem] font-medium text-ink-600">{guest ? "Se connecter" : "Mon espace"}</Link> : <Link href={guest ? "/connexion" : "/compte"} aria-label={auth.user ? "Mon espace" : auth.enabled ? "Connexion" : "Mon espace"} className="grid size-11 place-items-center rounded-lg text-ink-800 hover:bg-ink-50"><User className="size-4" /></Link>}</div>
      </div>
    </header>
  );
}
