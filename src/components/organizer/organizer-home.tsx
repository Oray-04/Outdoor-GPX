"use client";
import { undoable, ask } from "@/components/ui/feedback";
import { fromDefaults, loadPageDefaults } from "@/lib/event-page";
import { useState } from "react";
import Link from "next/link";
import { Plus, Trash2, ArrowRight, Route as RouteIcon, Flag, ScanSearch, FileText, MapPinned, ClipboardCheck, Sparkles, Lock, Users } from "lucide-react";
import clsx from "clsx";
import { Button, ButtonLink } from "@/components/ui/button";
import { eventsRepo, routesRepo } from "@/lib/repo";
import type { EventModel } from "@/lib/events";
import { trailFlow, STEP_META } from "@/lib/trail-flow";
import { ownerHref, manageHref, withBase } from "@/lib/url";
import { useAuth } from "@/lib/auth";
import { uid } from "@/lib/types";
import { Field, RequiredLegend, filled } from "@/components/ui/field";
import { LocationFields } from "@/components/ui/location-fields";
import { todayISO } from "./flow";

const ICONS = [Flag, RouteIcon, Users, MapPinned, ScanSearch, FileText, ClipboardCheck];
const AUTO = ["Nom, date, lieu.", "Vous tracez ou importez.", "Distance et dénivelés repris du parcours.", "Vous placez et ajustez sur la carte.", "Facultatif : le site lit vos parcours.", "Facultatif : générés, ou les vôtres.", "Vous validez ce qui vous engage."];

export function OrganizerHome() {
  const events = eventsRepo.useAll(), routes = routesRepo.useAll();
  const auth = useAuth();
  const [f, setF] = useState({ name: "", organizer: "", date: "", place: "", region: "" });
  const field = "h-10 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm";
  const [errs, setErrs] = useState<Record<string, string>>({});
  const mine = events.filter((e) => e.origin === "mine"), hasRoute = routes.length > 0;
  const create = (e: React.FormEvent) => {
    e.preventDefault(); if (!hasRoute) return;
    const bad: Record<string, string> = {};
    for (const [k, label] of [["name", "Le nom"], ["organizer", "L'organisateur"], ["date", "La date"], ["place", "Le lieu"]] as const) if (!filled(f[k])) bad[k] = `${label} est obligatoire.`;
    setErrs(bad); if (Object.keys(bad).length) return;
    const ev: EventModel = { id: uid(), ...f, name: f.name.trim(), description: "", rules: "", practical: "", registrationUrl: "", races: [], posts: [], volunteers: [], team: [], origin: "mine", createdAt: Date.now() };
    // réglages par défaut de la page publique, si l'organisateur l'a demandé
    const defaults = loadPageDefaults(); if (defaults?.autoApply) ev.page = fromDefaults(defaults);
    eventsRepo.upsert(ev); location.assign(withBase(manageHref(ev.id)));
  };
  const ids = routes.map((r) => r.id), today = todayISO();
  return (
    <div>
      <section className="border-b border-ink-900/8 bg-white text-ink-950">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 sm:py-16">
          <p className="eyebrow">Organisation Trail</p>
          <h1 className="page-title mt-2 max-w-3xl">Organisez votre trail, <span className="text-ember-600">étape par étape</span>.</h1>
          <p className="mt-4 max-w-2xl text-ink-600">Même pour une première édition : vous tracez, le site prépare analyse, documents et logistique. Vous gardez la main.</p>
          <ol className="mt-12 grid gap-x-6 gap-y-6 border-t border-ink-900/10 pt-8 sm:grid-cols-2 lg:grid-cols-7 lg:gap-x-4">{STEP_META.map((s, i) => { const I = ICONS[i]; return (
            <li key={s.id} className="relative grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 lg:block"><span className="flex items-center gap-2"><span className="font-display text-sm font-medium tabular-nums text-pine-700">{String(i + 1).padStart(2, "0")}</span><I className="size-4 text-ink-500" /></span><span><span className="block text-sm font-medium lg:mt-3">{s.title}</span><span className="mt-1 block text-xs leading-relaxed text-ink-500">{AUTO[i]}</span></span></li>); })}</ol>
          <p className="mt-8 flex items-center gap-2 text-sm text-ink-600"><Sparkles className="size-4 text-pine-700" />Génération automatique facultative : si vous avez vos documents, passez à la logistique.</p>
        </div>
      </section>
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:px-6 lg:grid-cols-[1fr_24rem]">
        <section aria-labelledby="mes-trails">
          <div className="flex flex-wrap items-end justify-between gap-2"><h2 id="mes-trails" className="text-2xl">Mes trails ({mine.length})</h2><Link href={ownerHref(auth.user?.id ?? "me")} className="text-sm font-medium text-pine-700 underline">Ma page publique d&apos;organisateur</Link></div>
          {!mine.length ? <div className="mt-4 rounded-2xl border border-dashed border-ink-300 bg-white/60 p-8 text-center"><p className="font-display text-lg font-medium">Aucun trail pour l&apos;instant</p><p className="mx-auto mt-1 max-w-md text-sm text-ink-600">{hasRoute ? "Vos parcours sont prêts : créez votre trail avec le formulaire ci-contre." : "Commencez par l'étape 1 : enregistrez le parcours de votre course."}</p>{!hasRoute && <div className="mt-4 flex flex-wrap justify-center gap-2"><ButtonLink href="/creer">Tracer un parcours</ButtonLink><ButtonLink href="/fichiers" variant="secondary">Importer un GPX</ButtonLink></div>}</div> : (
            <ul className="mt-4 grid gap-3">{mine.map((e) => { const fl = trailFlow(e, ids, today), cur = fl.steps.find((s) => s.id === fl.current)!; return (
              <li key={e.id} className="rounded-2xl bg-white p-4 shadow-card ring-1 ring-ink-900/8">
                <div className="flex flex-wrap items-start gap-3"><div className="min-w-0 flex-1"><Link href={manageHref(e.id)} className="text-lg font-medium hover:text-pine-700">{e.name}</Link><p className="text-sm text-ink-500">{e.date} · {e.place} · {e.races.length} course(s) · {e.posts.length} poste(s) · {e.volunteers.length} bénévole(s)</p></div>
                  <Button size="sm" variant="ghost" aria-label={`Supprimer ${e.name}`} onClick={() => { const saved = eventsRepo.get(e.id); eventsRepo.remove(e.id); if (saved) undoable(`« ${e.name} » supprimé, avec ses courses, postes et bénévoles.`, () => eventsRepo.upsert(saved)); }}><Trash2 className="size-4" /></Button></div>
                <div className="mt-3 flex items-center gap-1" aria-hidden="true">{fl.steps.map((s) => <span key={s.id} className={clsx("h-1.5 flex-1 rounded-full", s.status === "done" ? "bg-pine-500" : s.status === "progress" ? "bg-ember-600" : s.status === "locked" ? "bg-ink-100" : "bg-ink-300")} />)}</div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-ink-600"><b className="font-display text-ink-900">{fl.percent} %</b> · rubrique {cur.n} sur {fl.steps.length} : {cur.title}{fl.toValidate.length ? ` · ${fl.toValidate.length} validation(s) en attente` : ""}</p>
                  <ButtonLink href={manageHref(e.id)} size="sm">Continuer<ArrowRight className="size-4" /></ButtonLink></div>
              </li>); })}</ul>)}
        </section>
        <aside>
          <form onSubmit={create} noValidate className="grid gap-3 rounded-2xl bg-white p-5 shadow-card ring-1 ring-ink-900/8" aria-labelledby="nouveau">
            <h2 id="nouveau" className="text-xl">Nouveau trail</h2>
            {!hasRoute ? <div className="rounded-xl bg-warn/10 p-3 text-sm text-ink-800"><p className="flex items-center gap-2 font-medium"><Lock className="size-4" />Étape 1 d&apos;abord</p><p className="mt-1">Un trail s&apos;appuie sur au moins un parcours enregistré : c&apos;est lui qui fournit distance, dénivelé et tracé.</p><div className="mt-3 flex flex-wrap gap-2"><ButtonLink href="/creer" size="sm">Tracer un parcours</ButtonLink><ButtonLink href="/fichiers" size="sm" variant="secondary">Importer un GPX</ButtonLink></div></div>
              : <p className="text-sm text-ink-500">{routes.length} parcours enregistré(s) : vous les associerez aux courses juste après.</p>}
            <fieldset disabled={!hasRoute} className="grid gap-3 disabled:opacity-50"><RequiredLegend className="-mt-1" />
              <Field l="Nom du trail" required error={errs.name}><input required aria-invalid={!!errs.name} className={field} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} /></Field>
              <Field l="Organisateur" required error={errs.organizer}><input required aria-invalid={!!errs.organizer} className={field} value={f.organizer} onChange={(e) => setF({ ...f, organizer: e.target.value })} maxLength={120} placeholder="Association, club…" /></Field>
              <Field l="Date" required error={errs.date}><input required aria-invalid={!!errs.date} type="date" className={field} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
              <LocationFields place={f.place} region={f.region} onChange={(v) => setF({ ...f, ...v })} placeRequired placeError={errs.place} />
              <Button type="submit"><Plus className="size-4" />Créer le trail</Button></fieldset>
          </form>
        </aside>
      </div>
    </div>
  );
}
