"use client";
import { scrollBehavior } from "@/lib/spring";
import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Search, LocateFixed, Loader2, Route as RouteIcon, Compass, ArrowRight } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { BASE } from "@/lib/url";
import { geocode } from "@/lib/geocode";
import { useGeo } from "./geo-context";

export function Hero() {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const geo = useGeo();
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = document.querySelector<HTMLElement>(".hero-parallax"); let raf = 0;
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => { if (el) el.style.transform = `translate3d(0, ${Math.min(scrollY, 800) * 0.18}px, 0)`; }); };
    addEventListener("scroll", on, { passive: true }); return () => { removeEventListener("scroll", on); cancelAnimationFrame(raf); };
  }, []);

  async function search(e: FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    setBusy(true); setMsg(null);
    try {
      const hit = await geocode(q);
      if (!hit) setMsg("Aucun lieu trouvé. Essayez une autre orthographe.");
      else { dispatchEvent(new CustomEvent("atlas:fly", { detail: [hit.lng, hit.lat, hit.zoom] })); document.getElementById("atlas-titre")?.scrollIntoView({ behavior: scrollBehavior() }); setMsg(hit.label); }
    } catch {
      setMsg("Recherche indisponible pour le moment. Réessayez dans un instant.");
    } finally { setBusy(false); }
  }

  function locate() {
    setMsg(null);
    geo.request((p) => { dispatchEvent(new CustomEvent("atlas:fly", { detail: [p.lng, p.lat, 8] })); document.getElementById("atlas-titre")?.scrollIntoView({ behavior: scrollBehavior() }); }, (m) => setMsg(m));
  }

  return (
    <section className="hero-photo relative isolate flex min-h-[34rem] items-end overflow-hidden bg-ink-950 text-white sm:min-h-[40rem] lg:min-h-[44rem]" data-hero>
      <div className="hero-parallax absolute inset-0 -z-10">
        <img src={`${BASE}/atlas/hero-1600.webp`} srcSet={`${BASE}/atlas/hero-800.webp 800w, ${BASE}/atlas/hero-1600.webp 1600w`} sizes="100vw" alt="" fetchPriority="high" className="size-full scale-105 object-cover" />
      </div>
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/75 via-black/30 to-black/10" aria-hidden="true" />
      <div className="mx-auto w-full max-w-7xl px-4 pb-12 pt-28 sm:px-6 lg:pb-20">
        <div className="max-w-3xl">
          <p className="hero-line flex items-center gap-2 text-sm text-white/80"><Compass className="size-4" strokeWidth={1.5} />Plateforme outdoor indépendante</p>
          <h1 className="hero-line mt-5 font-[family-name:var(--font-serif)] text-[2.9rem] font-normal leading-[0.98] tracking-[-0.012em] sm:text-7xl lg:text-[5.5rem]" style={{ animationDelay: "80ms" }}>
            Chaque sortie commence par <span className="text-[#F0B79C]">une trace</span>.
          </h1>
          <p className="hero-line mt-6 max-w-xl text-lg leading-relaxed text-white/85" style={{ animationDelay: "160ms" }}>
            Créez vos itinéraires, explorez des parcours de trail, de randonnée et de vélo, préparez vos événements.
          </p>
          <form onSubmit={search} role="search" className="hero-line mt-8 flex max-w-xl flex-col gap-2 rounded-xl bg-white p-2 shadow-lift sm:flex-row sm:items-center" style={{ animationDelay: "240ms" }}>
            <label className="relative flex-1">
              <span className="sr-only">Rechercher un lieu</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-500" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ville, massif, adresse…" className="h-12 w-full rounded-lg border-0 bg-transparent pl-10 pr-3 text-base text-ink-900 placeholder:text-ink-400 focus:!shadow-none" />
            </label>
            <button type="submit" disabled={busy} className={buttonClass("primary", "md", "h-12 px-6")}>{busy ? <Loader2 className="size-4 animate-spin" /> : "Rechercher"}</button>
          </form>
          <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm" aria-live="polite">
            <button onClick={locate} disabled={geo.status === "loading"} className="inline-flex min-h-10 items-center gap-2 font-medium text-white/90 transition-colors hover:text-white disabled:opacity-60">{geo.status === "loading" ? <Loader2 className="size-4 animate-spin" /> : <LocateFixed className="size-4" />}Autour de moi</button>
            <Link href="/creer" className="inline-flex min-h-10 items-center gap-2 font-medium text-white/90 transition-colors hover:text-white"><RouteIcon className="size-4" />Créer un parcours</Link>
            <a href="#atlas-titre" className="inline-flex min-h-10 items-center gap-2 font-medium text-white/90 transition-colors hover:text-white">Explorer les itinéraires<ArrowRight className="size-4" /></a>
            {msg && <span className="line-clamp-1 text-white/70">{msg}</span>}
          </div>
        </div>
        <p className="mt-10 text-right text-[11px] text-white/60">Cirque de Gavarnie · photo Eusebius, CC BY 3.0</p>
      </div>
    </section>
  );
}
