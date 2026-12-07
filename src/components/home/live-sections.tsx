"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, MapPin, Mountain, Plus } from "lucide-react";
import { loadIndex, PRACTICE_LABEL, type LibEntry } from "@/lib/library";
import { useAllEvents } from "@/lib/repo";
import { SPORTS } from "@/lib/sports";
import { fmtKm, fmtM } from "@/lib/geo";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { TopoPattern } from "@/components/ui/route-card";
import { eventHref } from "@/lib/url";

/** Grands itinéraires réels de la bibliothèque de référence (tracés OpenStreetMap, statistiques calculées). */
export function ReferenceHighlights() {
  const [items, setItems] = useState<LibEntry[] | null>(null);
  useEffect(() => { loadIndex().then((all) => setItems(["gr20", "tmb", "gr54-oisans-ecrins", "grandes-alpes-velo"].map((id) => all.find((e) => e.id === id)).filter((e): e is LibEntry => !!e))).catch(() => setItems([])); }, []);
  if (items && !items.length) return <p className="rounded-xl border border-dashed border-ink-200 bg-white p-6 text-sm text-ink-500">Les itinéraires de référence sont momentanément indisponibles.</p>;
  if (!items) return (
    <div className="grid gap-6 lg:grid-cols-2" aria-hidden="true">
      <div className="h-[26rem] animate-pulse rounded-[var(--radius-card)] bg-ink-100" />
      <div className="grid gap-3">{[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-ink-100" />)}</div>
    </div>
  );
  const [first, ...rest] = items;
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Link href={`/explorer/?itineraire=${first.id}`} className="group relative flex min-h-[22rem] flex-col justify-end overflow-hidden rounded-[var(--radius-card)] bg-pine-800 p-6 text-white sm:p-8 lg:min-h-[26rem]">
        <TopoPattern />
        <Badge tone="dark" className="absolute left-6 top-6 sm:left-8 sm:top-8">{PRACTICE_LABEL[first.practice] ?? first.practice}</Badge>
        <Mountain className="absolute right-6 top-6 size-4 text-brass-400 sm:right-8 sm:top-8" />
        <div className="relative">
          <h3 className="font-[family-name:var(--font-serif)] text-3xl font-normal leading-tight sm:text-4xl">{first.name}</h3>
          <p className="mt-2 text-sm text-white/75">{first.region}</p>
          <p className="mt-6 flex gap-8 border-t border-white/15 pt-5 text-sm text-white/75"><span><b className="block font-display text-2xl font-medium text-white">{fmtKm(first.distanceM)}</b>distance</span><span><b className="block font-display text-2xl font-medium text-white">{fmtM(first.gainM)}</b>D+</span></p>
        </div>
      </Link>
      <ul className="grid content-start rounded-[var(--radius-card)] bg-white ring-1 ring-ink-900/8">
        {rest.map((e) => (
          <li key={e.id} className="border-t border-ink-900/8 first:border-0">
            <Link href={`/explorer/?itineraire=${e.id}`} className="group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-4 p-5 transition-colors hover:bg-ink-50 sm:p-6">
              <span className="relative grid size-14 place-items-center overflow-hidden rounded-xl bg-pine-700 text-brass-400"><TopoPattern /><Mountain className="relative size-4" /></span>
              <span className="min-w-0"><span className="block text-xs text-ink-500">{PRACTICE_LABEL[e.practice] ?? e.practice}</span><h3 className="mt-1 font-semibold leading-snug text-ink-900">{e.name}</h3><span className="mt-1 block truncate text-sm text-ink-500">{e.region}</span></span>
              <span className="text-right text-sm text-ink-500"><b className="block font-display font-medium text-ink-900">{fmtKm(e.distanceM)}</b>{fmtM(e.gainM)} D+</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Prochains événements réellement créés ou publiés ; sinon une invitation à en créer un. */
export function UpcomingEvents() {
  const today = new Date().toISOString().slice(0, 10);
  const events = useAllEvents().filter((e) => e.date >= today).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
  if (!events.length) return (
    <div className="flex flex-col items-start gap-4 rounded-[var(--radius-card)] surface border-dashed p-8 sm:flex-row sm:items-center sm:justify-between">
      <div><h3 className="flex items-center gap-2 text-lg font-semibold"><CalendarDays className="size-4 text-pine-600" />Aucun événement à venir pour l'instant</h3><p className="mt-1 max-w-xl text-sm text-ink-500">Le calendrier n'affiche que les événements créés par des organisateurs. Vous organisez une épreuve ?</p></div>
      <ButtonLink href="/organisateurs" variant="brand"><Plus className="size-4" />Créer un événement</ButtonLink>
    </div>
  );
  return (
    <ul className="overflow-hidden rounded-[var(--radius-card)] bg-white ring-1 ring-ink-900/8">
      {events.map((e) => { const d = new Date(e.date); return (
        <li key={e.id} className="border-t border-ink-900/8 first:border-0">
          <Link href={eventHref(e.id)} className="group grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-5 p-5 transition-colors hover:bg-ink-50 sm:px-6">
            <span className="grid w-16 text-center"><span className="font-display text-3xl font-medium leading-none text-ink-900">{d.getUTCDate()}</span><span className="mt-1 text-xs text-ink-500">{d.toLocaleDateString("fr-FR", { month: "short", timeZone: "UTC" })}</span></span>
            <span className="min-w-0 border-l border-ink-900/8 pl-5"><span className="flex flex-wrap items-center gap-3">{[...new Set(e.races.map((r) => r.sport))].slice(0, 2).map((sp) => <Badge key={sp} tone="pine">{SPORTS[sp].label}</Badge>)}</span>
              <h3 className="mt-1 text-lg font-semibold leading-snug text-ink-900 transition-colors group-hover:text-pine-700">{e.name}</h3><span className="mt-1 flex items-center gap-1 text-sm text-ink-500"><MapPin className="size-4" />{[e.place, e.region].filter(Boolean).join(" · ")}</span></span>
            <ArrowRight className="size-4 text-ink-400 transition-colors group-hover:text-pine-700" />
          </Link>
        </li>); })}
    </ul>
  );
}
