"use client";
import Link from "next/link";
import clsx from "clsx";
import { ArrowRight, Check, ChevronRight, Eye, Lock, Mountain, Target, Wallet, Ban, Flag } from "lucide-react";
import type { EventModel } from "@/lib/events";
import { staffing } from "@/lib/events";
import type { Flow, FlowStep, StepId } from "@/lib/trail-flow";
import type { SavedRoute } from "@/lib/types";
import { PRIORITY, isLate, normalizePlanning, overallProgress, planningOf, progressOf, toDay, todayISO, type PlanTask } from "@/lib/planning";
import { budgetContext, budgetOf, budgetTotals, normalizeBudget, synthesis } from "@/lib/budget";
import { budgetHref, eventHref, logisticsHref, planningHref } from "@/lib/url";
import { frieze, priorityTasks } from "@/lib/dashboard";

/**
 * Tableau de bord de l'organisation : où j'en suis (compte à rebours, préparation, frise jusqu'au jour J),
 * ce qui demande mon attention (priorités, budget, terrain), puis toutes les rubriques en 3 étapes.
 */
export type RubriqueId = StepId | "gerer" | "planning" | "budget" | "page";
type RowState = "done" | "progress" | "todo" | "optional" | "locked";
interface Row { id: RubriqueId; label: string; info: string; state: RowState; pct: number | null }

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const eur = (n: number) => `${n.toLocaleString("fr-FR", { maximumFractionDigits: 0 })} €`;
const fmt = (d: string, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) => new Date(`${d}T12:00:00`).toLocaleDateString("fr-FR", o);
const initials = (n?: string) => (n ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join("");
const stepPct = (s?: FlowStep) => (!s ? 0 : s.status === "done" ? 100 : s.total ? Math.round((100 * s.done) / s.total) : 0);
const rowOf = (s: FlowStep | undefined, label: string, info: string): Row => ({ id: s?.id ?? "evenement", label, info, state: !s ? "todo" : s.status === "locked" ? "locked" : s.status === "done" ? "done" : s.status === "optional" ? "optional" : s.status === "progress" ? "progress" : "todo", pct: stepPct(s) });

/** Vignette d'un tracé (projection simple, nord en haut). */
function RouteThumb({ coords, color = "#12624b", w = 64, h = 44 }: { coords: [number, number, number?][]; color?: string; w?: number; h?: number }) {
  if (coords.length < 2) return <span className="grid shrink-0 place-items-center rounded-lg bg-ink-50 text-ink-300" style={{ width: w, height: h }}><Mountain className="size-4" /></span>;
  const step = Math.max(1, Math.floor(coords.length / 300)), pts = coords.filter((_, i) => i % step === 0);
  const lat0 = (pts.reduce((s, p) => s + p[1], 0) / pts.length) * (Math.PI / 180), k0 = Math.cos(lat0);
  const xs = pts.map((p) => p[0] * k0), ys = pts.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = Math.min((w - 10) / (x1 - x0 || 1e-9), (h - 10) / (y1 - y0 || 1e-9)), ox = (w - (x1 - x0) * k) / 2, oy = (h - (y1 - y0) * k) / 2;
  const P = (i: number) => [ox + (xs[i] - x0) * k, h - oy - (ys[i] - y0) * k] as const;
  const d = pts.map((_, i) => `${i ? "L" : "M"}${P(i)[0].toFixed(1)},${P(i)[1].toFixed(1)}`).join("");
  const [sx, sy] = P(0), [ex, ey] = P(pts.length - 1);
  return <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className="shrink-0" aria-hidden="true"><path d={d} fill="none" stroke={color} strokeWidth={2.2} strokeLinejoin="round" strokeLinecap="round" /><circle cx={sx} cy={sy} r={3} fill="#fff" stroke={color} strokeWidth={1.8} /><circle cx={ex} cy={ey} r={3} fill={color} /></svg>;
}
function Ring({ pct, size = 96, stroke = 9 }: { pct: number; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true"><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgb(255 255 255 / .14)" strokeWidth={stroke} /><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-brass-400)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${(c * pct) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} /></svg>;
}
const Bar = ({ pct, className }: { pct: number; className: string }) => <span className="block h-1 w-full overflow-hidden rounded-full bg-ink-900/[0.08]"><span className={clsx("block h-full rounded-full", className)} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} /></span>;
const DOT: Record<RowState, string> = { done: "bg-pine-500", progress: "bg-ember-500", todo: "bg-ink-300", optional: "bg-glacier-500", locked: "bg-ink-200" };

export function Dashboard({ ev, flow, routes, onOpen }: { ev: EventModel; flow: Flow; routes: SavedRoute[]; onOpen: (id: RubriqueId) => void }) {
  const today = todayISO(), step = (id: StepId) => flow.steps.find((s) => s.id === id);
  const plan = planningOf(ev), hasPlan = !!normalizePlanning(ev.planning) && plan.tasks.length > 0, planPct = overallProgress(plan);
  const b = budgetOf(ev), ctx = budgetContext(ev), t = budgetTotals(b, ctx), syn = synthesis(b, ctx), hasBudget = !!normalizeBudget(ev.budget) && (t.depenses.forecast > 0 || t.recettes.forecast > 0);
  const st = staffing(ev), daysLeft = ISO.test(ev.date) ? toDay(ev.date) - toDay(today) : null;
  const prio = priorityTasks(plan.tasks, today), marks = hasPlan ? frieze(plan.tasks, today, ev.date) : [];
  const blocked = plan.tasks.filter((x) => x.state === "bloque").length;
  const ravitos = ev.posts.filter((p) => p.kind === "ravito").length;
  const eventDate = ISO.test(ev.date) ? new Date(`${ev.date}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : null;
  const participants = ev.races.reduce((s, r) => s + (r.participants ?? 0), 0);

  // ── les 3 étapes ──
  const groups: { n: number; title: string; color: string; bar: string; rows: Row[] }[] = [
    { n: 1, title: "Préparer", color: "bg-pine-500", bar: "bg-pine-400", rows: [
      rowOf(step("evenement"), "Mon événement", [ISO.test(ev.date) ? fmt(ev.date) : "date à préciser", ev.place].filter(Boolean).join(" · ")),
      { ...rowOf(step("trail"), "Courses", ev.races.length ? ev.races.map((r) => r.label).join(" · ") : "aucune course"), id: "trail" },
      { ...rowOf(step("parcours"), "Parcours", `${new Set(ev.races.map((r) => r.routeId).filter(Boolean)).size} tracé(s)`), id: "parcours" },
    ] },
    { n: 2, title: "Organiser", color: "bg-glacier-500", bar: "bg-glacier-500", rows: [
      { ...rowOf(step("logistique"), "Logistique", st.need ? `${st.covered}/${st.need} bénévoles` : `${st.posts} poste(s)`), id: "logistique" },
      { id: "planning", label: "Planning", info: hasPlan ? `${plan.tasks.length} tâches${blocked ? ` · ${blocked} bloquée(s)` : ""}` : "à établir", state: !hasPlan ? "optional" : planPct >= 100 ? "done" : "progress", pct: hasPlan ? planPct : null },
      { id: "budget", label: "Budget", info: hasBudget ? `${t.solde.forecast >= 0 ? "+" : ""}${eur(t.solde.forecast)}` : "à établir", state: hasBudget ? "progress" : "optional", pct: null },
      { id: "gerer", label: "Équipe", info: `${ev.team.length} membre(s)`, state: "optional", pct: null },
    ] },
    { n: 3, title: "Finaliser", color: "bg-ember-500", bar: "bg-ember-400", rows: [
      { ...rowOf(step("documents"), "Documents", ev.rules.trim().length > 40 ? "règlement rédigé" : "règlement à rédiger"), id: "documents" },
      { ...rowOf(step("verification"), "Vérification", `${flow.todo.length} point(s) à compléter`), id: "verification" },
      { ...rowOf(step("analyse"), "Analyse", "cadastre, zonages"), id: "analyse" },
      { id: "page", label: "Page publique", info: ev.page ? "personnalisée" : "standard", state: "optional", pct: null },
    ] },
  ];
  const groupPct = (rows: Row[]) => { const xs = rows.filter((r) => r.state !== "optional" && r.state !== "locked" && r.pct != null).map((r) => r.pct!); return xs.length ? Math.round(xs.reduce((s, x) => s + x, 0) / xs.length) : 0; };
  const pcts = groups.map((g) => groupPct(g.rows));
  const currentGroup = groups.findIndex((g) => g.rows.some((r) => r.id === flow.current));

  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 [&>*]:min-w-0" data-dashboard>
      {/* ── Où j'en suis ── */}
      <header className="relative overflow-hidden rounded-3xl bg-ink-950 p-5 text-white shadow-lift sm:p-7" data-dash-hero>
        <div className="grid items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-6">
          <div className="min-w-0"><p className="eyebrow !text-brass-400">Mon trail</p><h1 className="mt-1 text-3xl sm:text-4xl">{ev.name}</h1>
            <p className="mt-1 text-sm text-white/70">{eventDate ? eventDate.charAt(0).toUpperCase() + eventDate.slice(1) : "Date à préciser"} · {ev.place || "Lieu à préciser"}{ev.races.length ? ` · ${ev.races.map((r) => r.label).join(" et ")}` : ""}{participants ? ` · ${participants} coureurs` : ""}</p>
            <Link href={eventHref(ev.id)} className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-white/10 px-3 text-sm font-semibold hover:bg-white/20"><Eye className="size-4" />Page publique</Link></div>
          <div className="flex items-center gap-5 sm:gap-6">
            <div className="sm:text-right"><p className="font-display text-4xl font-bold leading-none text-brass-400 sm:text-[2.6rem]" data-countdown>{daysLeft == null ? "—" : daysLeft > 0 ? `J-${daysLeft}` : daysLeft === 0 ? "Jour J" : "Passé"}</p><p className="mt-1 text-xs text-white/60">{daysLeft == null ? "date à préciser" : daysLeft > 0 ? "avant le départ" : daysLeft === 0 ? "c'est aujourd'hui" : "épreuve terminée"}</p></div>
            <div className="relative size-20 sm:size-24" role="img" aria-label={`Préparation : ${flow.percent} %`}><Ring pct={flow.percent} size={96} /><div className="absolute inset-0 grid place-content-center text-center"><span className="font-display text-xl font-bold sm:text-2xl" data-prep>{flow.percent} %</span><span className="text-[11px] text-white/60">prêt</span></div></div>
          </div>
        </div>
        {daysLeft != null && daysLeft > 0 && <>
          {/* frise : ordinateur et tablette */}
          <div className="relative mt-7 hidden h-[4.7rem] sm:block" data-frieze>
            <span className="absolute left-0 top-0 rounded-full bg-white/15 px-2 text-[11px] font-bold">Aujourd&apos;hui · {fmt(today)}</span>
            {groups.map((g, i) => <span key={g.title} className="absolute top-0 text-[11px] font-semibold text-white/75" style={{ left: i === 0 ? "9.5rem" : `${(100 * i) / 3}%` }}>{g.title} <b className="text-white">{pcts[i]} %</b></span>)}
            <span className="absolute right-0 top-0 text-[11px] font-bold">{fmt(ev.date)} · Jour J</span>
            <div className="absolute inset-x-0 top-[1.55rem] flex h-1.5 gap-0.5 overflow-hidden rounded-full">{groups.map((g, i) => <span key={g.title} className="flex-1 bg-white/10"><span className={clsx("block h-full", g.bar)} style={{ width: `${pcts[i]}%` }} /></span>)}</div>
            <span className="absolute left-0 top-[1.3rem] size-3 rounded-full border-2 border-ink-950 bg-white" />
            <span className="absolute right-0 top-[1.3rem] size-3 rounded-full bg-ember-500" />
            {marks.map(({ t: m, x }) => <div key={m.id} className="absolute top-[1.3rem] w-36 -translate-x-1/2 text-center" style={{ left: `${x}%` }} title={m.title}>
              <span className={clsx("inline-block size-3 rotate-45 border-2 border-ink-950", m.priority === "critique" ? "bg-ember-400" : m.milestone ? "bg-white" : "bg-brass-400")} />
              <span className="mt-0.5 block text-[11px] font-semibold">{fmt(m.end)}</span><span className="block truncate text-[11px] text-white/60">{m.title}</span></div>)}
          </div>
          {/* mobile : étapes et échéances en liste */}
          <div className="mt-5 grid min-w-0 grid-cols-1 gap-3 sm:hidden" data-frieze-mobile>
            <div className="grid grid-cols-3 gap-2">{groups.map((g, i) => <div key={g.title}><p className="text-[11px] text-white/70">{g.title} <b className="text-white">{pcts[i]} %</b></p><span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-white/10"><span className={clsx("block h-full", g.bar)} style={{ width: `${pcts[i]}%` }} /></span></div>)}</div>
            {marks.length > 0 && <ul className="grid min-w-0 grid-cols-1 gap-1 text-xs">{marks.map(({ t: m }) => <li key={m.id} className="flex gap-2"><span className="w-14 shrink-0 font-semibold text-brass-400">{fmt(m.end)}</span><span className="min-w-0 truncate text-white/80">{m.title}</span></li>)}<li className="flex gap-2"><span className="w-14 shrink-0 font-semibold text-ember-400">{fmt(ev.date)}</span><span className="text-white/80">Jour J</span></li></ul>}
          </div>
        </>}
      </header>

      {/* ── Ce qui demande mon attention ── */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] [&>*]:min-w-0">
        <section aria-labelledby="dash-prio" className="rounded-3xl bg-white p-4 shadow-card ring-1 ring-ink-100 sm:p-5" data-dash-priorities>
          <div className="flex items-center justify-between gap-3"><div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-xl bg-ember-100 text-ember-600"><Target className="size-4" /></span><div><h2 id="dash-prio" className="font-display text-base font-bold">À faire maintenant</h2><p className="text-xs text-ink-500">{hasPlan ? `${prio.length} priorité(s)${blocked ? ` · ${blocked} bloquée(s)` : ""}` : `${flow.todo.length} point(s) à compléter`}</p></div></div>
            <Link href={planningHref(ev.id)} className="inline-flex items-center gap-1 text-sm font-semibold text-pine-700">Planning<ArrowRight className="size-3.5" /></Link></div>
          <ul className="mt-2">{hasPlan && prio.length ? prio.map((x) => { const late = isLate(x, today), crit = x.priority === "critique" || late; return (
            <li key={x.id} className="flex items-center gap-3 border-t border-ink-900/[0.07] py-3 first:border-0 sm:gap-4" data-prio-task>
              <Link href={planningHref(ev.id)} className="w-12 shrink-0 text-center"><span className={clsx("block font-display text-xl font-bold leading-none", crit ? "text-danger" : "text-ink-800")}>{fmt(x.end, { day: "numeric" })}</span><span className="block text-[11px] text-ink-500">{fmt(x.end, { month: "short" })}</span><span className={clsx("block text-[11px] font-bold", late ? "text-danger" : "text-ink-600")}>{late ? "en retard" : `J-${toDay(x.end) - toDay(today)}`}</span></Link>
              <div className="min-w-0 flex-1"><p className="font-semibold leading-snug">{x.title}</p><span className="block truncate text-xs text-ink-500">{[x.pole ? plan.poles?.find((p) => p.id === x.pole)?.name : x.group, PRIORITY[x.priority].label].filter(Boolean).join(" · ")}{x.state === "bloque" && <b className="text-[#8a4b00]"> · {x.blockedReason || "bloquée"}</b>}</span></div>
              {x.state === "bloque" ? <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#fdf0dc] px-2 py-0.5 text-[11px] font-bold text-[#8a4b00]"><Ban className="size-3" />Bloquée</span>
                : <span className="hidden w-24 shrink-0 items-center gap-2 sm:flex"><Bar pct={progressOf(x)} className="bg-glacier-500" /><span className="w-9 whitespace-nowrap text-right text-[11px] text-ink-500">{progressOf(x)} %</span></span>}
              {x.owner && <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink-900 text-[10px] font-bold text-white" title={x.owner}>{initials(x.owner)}</span>}
            </li>); })
            : flow.todo.slice(0, 3).map((it) => (
              <li key={it.id} className="flex items-center gap-3 border-t border-ink-900/[0.07] py-3 first:border-0"><Flag className="size-4 shrink-0 text-ember-500" /><div className="min-w-0 flex-1"><p className="font-semibold leading-snug">{it.label}</p>{it.hint && <span className="block truncate text-xs text-ink-500">{it.hint}</span>}</div>
                <button type="button" onClick={() => onOpen(it.step)} className="shrink-0 text-xs font-semibold text-pine-700 underline">Ouvrir</button></li>))}
            {!prio.length && !flow.todo.length && <li className="py-3 text-sm text-ink-500">Rien d&apos;urgent : tout est à jour.</li>}
          </ul>
        </section>

        <div className="grid grid-cols-1 content-start gap-4 [&>*]:min-w-0">
          <section aria-labelledby="dash-budget" className="rounded-3xl bg-white p-4 shadow-card ring-1 ring-ink-100 sm:p-5" data-dash-budget>
            <div className="flex items-center justify-between gap-3"><Link href={budgetHref(ev.id)} className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-xl bg-brass-100 text-brass-600"><Wallet className="size-4" /></span><h2 id="dash-budget" className="font-display text-base font-bold">Budget</h2></Link>
              {hasBudget ? <span className={clsx("font-display text-xl font-bold", t.solde.forecast < 0 ? "text-danger" : "text-pine-700")}>{t.solde.forecast >= 0 ? "+" : ""}{eur(t.solde.forecast)}</span> : <Link href={budgetHref(ev.id)} className="text-sm font-semibold text-pine-700">Établir<ArrowRight className="ml-1 inline size-3.5" /></Link>}</div>
            {hasBudget ? <>
              <div className="mt-3 flex h-2 gap-[3px] overflow-hidden rounded-full" aria-hidden="true">{t.depenses.actual > 0 && <span className="bg-ember-600" style={{ flex: t.depenses.actual }} />}<span className="bg-ember-400/55" style={{ flex: Math.max(0, t.depenses.forecast - t.depenses.actual) }} />{t.solde.forecast > 0 && <span className="bg-pine-500" style={{ flex: t.solde.forecast }} />}</div>
              <p className="mt-2 text-xs text-ink-500">{eur(t.depenses.forecast)} de dépenses{t.depenses.actual ? ` (dont ${eur(t.depenses.actual)} réglés)` : ""} pour {eur(t.recettes.forecast)} de recettes{syn.breakEven != null ? ` · équilibre à ${syn.breakEven} coureurs` : ""}</p>
            </> : <p className="mt-2 text-xs text-ink-500">Dépenses, recettes et seuil d&apos;équilibre de l&apos;épreuve.</p>}
          </section>
          <section aria-labelledby="dash-terrain" className="rounded-3xl bg-white p-4 shadow-card ring-1 ring-ink-100 sm:p-5" data-dash-terrain>
            <div className="flex items-center justify-between gap-3"><div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-xl bg-glacier-100 text-glacier-600"><Mountain className="size-4" /></span><h2 id="dash-terrain" className="font-display text-base font-bold">Terrain</h2></div>
              <Link href={logisticsHref(ev.id)} className="inline-flex items-center gap-1 text-sm font-semibold text-pine-700">Carte<ArrowRight className="size-3.5" /></Link></div>
            {ev.races.length ? <ul className="mt-3 grid grid-cols-2 gap-3">{ev.races.slice(0, 4).map((r, i) => { const rt = routes.find((x) => x.id === r.routeId); return (
              <li key={r.id} className="flex min-w-0 items-center gap-2"><RouteThumb coords={(rt?.coords ?? []) as [number, number, number?][]} color={i % 2 ? "#1f7594" : "#12624b"} /><div className="min-w-0"><span className="block truncate text-sm font-bold">{r.label}</span><span className="block truncate text-[11px] text-ink-500">{r.gainM ? `D+ ${r.gainM.toLocaleString("fr-FR")} m` : `${String(r.distanceKm).replace(".", ",")} km`}</span></div></li>); })}</ul>
              : <p className="mt-2 text-xs text-ink-500">Ajoutez vos courses et leurs parcours.</p>}
            <div className="mt-3"><p className="flex justify-between text-xs"><span className="text-ink-500">Bénévoles · {st.posts} poste(s){ravitos ? ` · ${ravitos} ravito(s)` : ""}</span><b>{st.covered} / {st.need}</b></p><span className="mt-1 block"><Bar pct={st.need ? (100 * st.covered) / st.need : 0} className="bg-ember-500" /></span></div>
          </section>
        </div>
      </div>

      {/* ── Toutes les rubriques en 3 étapes ── */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3 [&>*]:min-w-0" data-dash-steps>
        {groups.map((g, gi) => (
          <section key={g.title} aria-labelledby={`etape-${g.n}`} className="rounded-3xl bg-white p-4 shadow-card ring-1 ring-ink-100 sm:p-5" data-step-group={g.n}>
            <div className="flex items-center gap-3"><span className={clsx("grid size-7 place-items-center rounded-full font-display text-sm font-bold text-white", g.color)}>{g.n}</span><h2 id={`etape-${g.n}`} className="flex-1 font-display text-lg font-bold">{g.title}</h2><span className="font-display text-sm font-semibold text-ink-500">{pcts[gi]} %</span></div>
            <span className="mb-1 mt-3 block"><Bar pct={pcts[gi]} className={pcts[gi] >= 100 ? "bg-pine-600" : "bg-gradient-to-r from-pine-500 to-brass-400"} /></span>
            <ul>{g.rows.map((r) => { const isNext = r.id === flow.current; return (
              <li key={r.id} className="border-t border-ink-900/[0.07] first:border-0">
                <button type="button" onClick={() => onOpen(r.id)} className="flex w-full items-center gap-2.5 py-2.5 text-left hover:text-pine-700" data-rubrique={r.id}>
                  <span className={clsx("size-2 shrink-0 rounded-full", DOT[isNext ? "progress" : r.state])} />
                  <span className="min-w-0 flex-1 truncate text-sm"><b className="font-semibold">{r.label}</b><span className="text-xs text-ink-500"> · {r.info}</span></span>
                  {isNext ? <span className="shrink-0 rounded-full bg-ember-500 px-2 py-0.5 text-[11px] font-bold text-white">Prochaine étape</span>
                    : r.state === "done" ? <Check className="size-4 shrink-0 text-pine-700" aria-label="Terminé" />
                    : r.state === "locked" ? <Lock className="size-3.5 shrink-0 text-ink-400" aria-label="Verrouillé" />
                    : r.state === "optional" ? <span className="shrink-0 text-[11px] text-ink-500">facultatif</span>
                    : <span className={clsx("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold", r.state === "progress" ? "bg-ember-500 text-white" : "bg-ink-100 text-ink-700")}>{r.state === "progress" ? "En cours" : "À faire"}</span>}
                  <ChevronRight className="size-4 shrink-0 text-ink-400" />
                </button>
              </li>); })}</ul>
            {gi === currentGroup && <button type="button" onClick={() => onOpen(flow.current)} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-pine-700" data-action="continuer">Continuer : {flow.steps.find((s) => s.id === flow.current)?.title.toLowerCase()}<ArrowRight className="size-3.5" /></button>}
          </section>
        ))}
      </div>
    </div>
  );
}
