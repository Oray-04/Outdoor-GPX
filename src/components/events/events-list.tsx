"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarDays, MapPin, X, SearchX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useAllEvents } from "@/lib/repo";
import { DEFAULT_EVENT_FILTERS, filterEvents, type EventFilters } from "@/lib/events";
import { SPORTS } from "@/lib/sports";
import { cloudEnabled } from "@/lib/cloud";
import { communityEvents } from "@/lib/community";
import type { EventModel } from "@/lib/events";
import { eventHref } from "@/lib/url";

const sel = "h-10 w-full rounded-lg border border-ink-200 bg-white px-2 text-sm";

export function EventsList({ initialSport }: { initialSport?: string }) {
  const mine = useAllEvents();
  const [shared, setShared] = useState<EventModel[]>([]);
  useEffect(() => { if (cloudEnabled) communityEvents().then(setShared).catch(() => setShared([])); }, []);
  const all = useMemo(() => [...mine, ...shared.filter((s) => !mine.some((m) => m.id === s.id))], [mine, shared]);
  const [f, setF] = useState<EventFilters>({ ...DEFAULT_EVENT_FILTERS, sport: initialSport && initialSport in SPORTS ? initialSport : "" });
  useEffect(() => { setF((x) => ({ ...x, sport: initialSport && initialSport in SPORTS ? initialSport : "" })); }, [initialSport]);
  const regions = useMemo(() => [...new Set(all.map((e) => e.region).filter(Boolean))].sort(), [all]);
  const list = useMemo(() => filterEvents(all, f), [all, f]);
  const byMonth = useMemo(() => { const m = new Map<string, typeof list>(); for (const e of list) { const k = e.date.slice(0, 7); m.set(k, [...(m.get(k) ?? []), e]); } return [...m]; }, [list]);
  const dirty = JSON.stringify(f) !== JSON.stringify(DEFAULT_EVENT_FILTERS);

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="page-title">Calendrier des événements</h1><p className="mt-2 text-ink-600">Courses et sorties organisées. Vous organisez un événement ? <Link href="/organisateurs" className="font-medium text-pine-700 underline">Espace organisateurs</Link></p></div>
      </div>
      <div className="mt-6 grid gap-3 rounded-2xl bg-white p-4 ring-1 ring-ink-900/8 sm:grid-cols-2 lg:grid-cols-4">
        <label className="grid gap-1 text-sm font-medium">Recherche<input className={sel} value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Nom, lieu, organisateur" /></label>
        <label className="grid gap-1 text-sm font-medium">Sport<select className={sel} value={f.sport} onChange={(e) => setF({ ...f, sport: e.target.value })}><option value="">Tous</option>{Object.entries(SPORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
        <label className="grid gap-1 text-sm font-medium">Région<select className={sel} value={f.region} onChange={(e) => setF({ ...f, region: e.target.value })}><option value="">Toutes</option>{regions.map((r) => <option key={r}>{r}</option>)}</select></label>
        <div className="grid grid-cols-2 gap-2"><label className="grid gap-1 text-sm font-medium">Dist. min<input type="number" min={0} className={sel} value={f.minKm} onChange={(e) => setF({ ...f, minKm: Math.max(0, +e.target.value || 0) })} /></label><label className="grid gap-1 text-sm font-medium">Dist. max<input type="number" min={0} className={sel} value={f.maxKm} onChange={(e) => setF({ ...f, maxKm: +e.target.value || 0 })} /></label></div>
        <label className="grid gap-1 text-sm font-medium">Du<input type="date" className={sel} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></label>
        <label className="grid gap-1 text-sm font-medium">Au<input type="date" className={sel} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></label>
        {dirty && <div className="flex items-end"><Button variant="secondary" size="sm" onClick={() => setF(DEFAULT_EVENT_FILTERS)}><X className="size-4" />Réinitialiser</Button></div>}
      </div>
      <p className="mt-4 text-sm text-ink-600" aria-live="polite"><b>{list.length}</b> événement(s)</p>
      {!list.length && <div className="mt-4">{all.length ? <EmptyState icon={SearchX} title="Aucun événement ne correspond à ces critères">Modifiez les dates, la région ou la distance.</EmptyState> : <EmptyState icon={CalendarDays} title="Aucun événement pour le moment" actions={<ButtonLink href="/organisateurs" size="sm">Créer un événement</ButtonLink>}>Les courses et sorties créées dans l&apos;espace organisateur apparaîtront ici.</EmptyState>}</div>}
      {byMonth.map(([k, evs]) => (
        <section key={k} className="mt-10"><h2 className="mb-4 flex items-center gap-2 border-b border-ink-900/10 pb-3 font-[family-name:var(--font-serif)] text-2xl font-medium capitalize"><CalendarDays className="size-4 text-pine-600" />{new Date(k + "-01T12:00:00").toLocaleDateString("fr-FR", { month: "long", year: "numeric" })}</h2>
          <ul className="overflow-hidden rounded-[var(--radius-card)] bg-white ring-1 ring-ink-900/8">{evs.map((e) => { const d = new Date(e.date + "T12:00:00"); return (
            <li key={e.id} className="border-t border-ink-900/8 first:border-0"><Link href={eventHref(e.id)} className="group flex gap-5 p-5 transition-colors hover:bg-ink-50 sm:px-6">
              <div className="grid w-14 shrink-0 place-items-center border-r border-ink-900/8 pr-5"><div className="text-center"><div className="font-display text-3xl font-medium leading-none text-ink-900">{d.getDate()}</div><div className="mt-1 text-xs text-ink-500">{d.toLocaleDateString("fr-FR", { month: "short" })}</div></div></div>
              <div className="min-w-0"><div className="flex flex-wrap items-center gap-2">{[...new Set(e.races.map((r) => r.sport))].map((s) => <Badge key={s} tone="pine">{SPORTS[s].label}</Badge>)}{e.origin === "community" ? <Badge tone="glacier">Organisateur</Badge> : <Badge>Créé ici</Badge>}</div>
                <h3 className="mt-1 text-lg font-semibold transition-colors group-hover:text-pine-700">{e.name}</h3><p className="flex items-center gap-1 text-sm text-ink-500"><MapPin className="size-4" />{[e.place, e.region].filter(Boolean).join(" · ")}</p>
                <p className="mt-1 text-sm text-ink-700">{e.races.map((r) => `${r.label} ${r.distanceKm} km`).join(" · ")}</p></div></Link></li>); })}</ul></section>
      ))}
    </div>
  );
}
