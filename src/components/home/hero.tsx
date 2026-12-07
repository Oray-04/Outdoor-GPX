"use client";
import { useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Search, LocateFixed, Loader2, Route as RouteIcon, Compass, ArrowRight } from "lucide-react";
import { ButtonLink, buttonClass } from "@/components/ui/button";
import { TopoPattern } from "@/components/ui/route-card";
import { HeroMap, type HeroMapHandle } from "./hero-map";
import { geocode } from "@/lib/geocode";
import { useGeo } from "./geo-context";

export function Hero() {
  const map = useRef<HeroMapHandle>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const geo = useGeo();

  async function search(e: FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    setBusy(true); setMsg(null);
    try {
      const hit = await geocode(q);
      if (!hit) setMsg("Aucun lieu trouvé. Essayez une autre orthographe.");
      else { map.current?.flyTo(hit.lng, hit.lat, hit.zoom); setMsg(hit.label); }
    } catch {
      setMsg("Recherche indisponible pour le moment. Réessayez dans un instant.");
    } finally { setBusy(false); }
  }

  function locate() {
    setMsg(null);
    geo.request((p) => { map.current?.flyTo(p.lng, p.lat, 10); map.current?.setUserPos(p.lng, p.lat); }, (m) => setMsg(m));
  }

  return (
    <section className="relative isolate overflow-hidden bg-ink-950 text-white" data-hero>
      <div className="grid lg:min-h-[40rem] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="relative flex flex-col justify-center px-4 py-14 sm:px-6 sm:py-20 lg:py-24 lg:pl-[max(1.5rem,calc((100vw-80rem)/2+1.5rem))] lg:pr-14">
          <TopoPattern className="!opacity-[0.06]" />
          <div className="relative max-w-xl">
            <p className="flex items-center gap-2 text-sm text-ink-300"><Compass className="size-4 text-brass-400" strokeWidth={1.5} />Plateforme outdoor indépendante</p>
            <h1 className="mt-6 font-[family-name:var(--font-serif)] text-[2.75rem] font-normal leading-[1] tracking-[-0.025em] sm:text-6xl lg:text-[4.75rem]">
              Chaque sortie commence par <span className="text-brass-400">une trace</span>.
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-ink-200">
              Créez vos itinéraires, explorez des parcours de trail, de randonnée et de vélo, préparez vos événements.
            </p>

            <form onSubmit={search} role="search" className="mt-10 flex flex-col gap-2 rounded-xl bg-white p-2 shadow-lift sm:flex-row sm:items-center">
              <label className="relative flex-1">
                <span className="sr-only">Rechercher un lieu</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-500" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ville, massif, adresse…" className="h-12 w-full rounded-lg border-0 bg-transparent pl-10 pr-3 text-base text-ink-900 placeholder:text-ink-400 focus:!shadow-none" />
              </label>
              <button type="submit" disabled={busy} className={buttonClass("primary", "md", "h-12 px-6")}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : "Rechercher"}
              </button>
            </form>
            <div className="mt-3 flex flex-wrap items-center gap-3 text-sm" aria-live="polite">
              <button onClick={locate} disabled={geo.status === "loading"} className="-mx-2 inline-flex min-h-10 items-center gap-2 rounded-lg px-2 font-medium text-pine-400 transition-colors hover:bg-white/5 hover:text-pine-100 disabled:opacity-60">
                {geo.status === "loading" ? <Loader2 className="size-4 animate-spin" /> : <LocateFixed className="size-4" />}Autour de moi
              </button>
              {msg && <span className="line-clamp-1 text-ink-300">{msg}</span>}
            </div>

            <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-white/10 pt-8">
              <ButtonLink href="/creer" size="lg" variant="secondary" className="!border-white !bg-white hover:!bg-ink-100"><RouteIcon className="size-4" />Créer un parcours</ButtonLink>
              <Link href="/explorer" className="inline-flex min-h-10 items-center gap-2 text-[15px] font-medium text-white transition-colors hover:text-brass-400">Explorer les itinéraires<ArrowRight className="size-4" /></Link>
            </div>
          </div>
        </div>

        <div className="relative h-[22rem] border-t border-white/10 sm:h-[28rem] lg:h-auto lg:border-l lg:border-t-0">
          <div className="absolute inset-0"><HeroMap ref={map} /></div>
        </div>
      </div>
    </section>
  );
}
