"use client";
import { undoable, ask } from "@/components/ui/feedback";
import { DoneLabel, useFlash } from "@/components/ui/done-button";
import { useAnimatedClose, scrimCls, drawerCls, dialogCls, useSwipeClose, useDialogFocus, useMergedRef } from "@/lib/presence";
import { prefersReducedMotion, rubberband, spring, scrollBehavior } from "@/lib/spring";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowLeft, FileText, SlidersHorizontal, CalendarRange, Check, ChevronDown, CircleAlert, CircleDashed, Clock, Copy, Flag, GanttChart, Link2, ListChecks, Plus, Redo2, Search, Trash2, Undo2, User, Wand2, X, Diamond, CircleDot, Pencil, Ban, Info, Users, MessageSquare, Send, Upload, Download, FileSpreadsheet, FileJson } from "lucide-react";
import { eventsRepo } from "@/lib/repo";
import { SECTIONS } from "@/lib/section-draft";
import { SaveBar, useSectionDraft } from "../section-draft";
import { readStore, writeStore } from "@/lib/store";
import { download, safeName } from "@/lib/formats";
import { directory, peopleOfPole } from "@/lib/planning-people";
import { PolesPanel } from "./planning-poles";
import { DepsPanel } from "./planning-deps";
import { PlanMenu, PlanningImportDialog } from "./planning-import";
import { planningBackup, planningCsv, planningSheets, readPlanningBackup } from "@/lib/planning-io";
import { xlsxBlob } from "@/lib/xlsx";
import { manageHref } from "@/lib/url";
import type { EventModel } from "@/lib/events";
import {
  PRIORITY, STATE_LABEL, addDays, addDep, addGroup, addSubtask, addTask, depConflicts, duplicateTask, duration, fixConflicts, fromDay, normalizePlanning, defaultPlanning,
  overallProgress, ownerSuggestions, patchSubtask, patchTask, planningOf, progressOf, removeDep, removeGroup, removeSubtask, removeTask, renameGroup, resizeTask, setState, shiftTask,
  shownState, stateCounts, toDay, todayISO, upcoming, wouldCycle, migrationReport, PLANNING_SCHEMA, TASK_STATES, blockedWithoutReason, coherence, coherenceIssues, applyCoherenceFix, detailedCounts, completionRatio, isLate, addComment, patchComment, removeComment, commentInitials, resolveInitials, raceDayMismatches, alignToRaceDay, inRaceWeek, isRaceDayTask, depIssues, suggestDeps, plausibleYears, dateAnomalies, type DepIssue, type PlanTask, type PlanningModel, type Priority, type ShownState, type TaskState,
} from "@/lib/planning";

type Save = (fn: (e: EventModel) => EventModel) => void;
type MigrationReport = ReturnType<typeof migrationReport>;
/** Couleurs d'état (réservées : jamais réutilisées pour autre chose), toujours accompagnées d'une icône et d'un libellé. */
export const STATE_COLOR: Record<ShownState, { bar: string; soft: string; text: string }> = {
  "a-faire": { bar: "#8796a0", soft: "#e9eef1", text: "#4b5a63" },
  "en-cours": { bar: "#257de0", soft: "#e3effc", text: "#1a5fae" },
  bloque: { bar: "#c26a00", soft: "#fdf0dc", text: "#8a4b00" },
  termine: { bar: "#1e7a58", soft: "#e2f2ea", text: "#16603f" },
  retard: { bar: "#c0362c", soft: "#fbe6e4", text: "#a12a21" },
};
const StateIcon = ({ s, className = "size-3.5" }: { s: ShownState; className?: string }) => (s === "termine" ? <Check className={className} /> : s === "bloque" ? <Ban className={className} /> : s === "retard" ? <CircleAlert className={className} /> : s === "en-cours" ? <CircleDot className={className} /> : <CircleDashed className={className} />);
const fmt = (d: string, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }) => new Date(`${d}T12:00:00`).toLocaleDateString("fr-FR", o);
const initials = (n?: string) => (n ?? "").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join("");

/** Planning de l'événement : `save` garde les modifications en attente ; `init` enregistre le planning de départ et la migration dès l'ouverture. */
export function usePlanning(ev: EventModel, save: Save, init: Save) {
  const [report, setReport] = useState<MigrationReport | null>(null);
  useEffect(() => {
    const raw = ev.planning as { v?: number } | undefined;
    if (!normalizePlanning(raw)) { init((e) => (normalizePlanning(e.planning) ? e : { ...e, planning: { ...defaultPlanning(e), updatedAt: Date.now() } })); return; }
    // migration de schéma : copie intégrale de l'original d'abord (réversible), puis enregistrement au nouveau format
    if ((raw?.v ?? 1) < PLANNING_SCHEMA) {
      const key = backupKey(ev.id), from = raw?.v ?? 1;
      if (!readStore(key, null)) writeStore(key, { savedAt: new Date().toISOString(), event: { id: ev.id, name: ev.name }, schema: from, planning: raw });
      const m = normalizePlanning(raw)!; setReport(migrationReport(raw, m));
      init((e) => ({ ...e, planning: { ...normalizePlanning(e.planning)!, updatedAt: Date.now() } }));
    }
  }, [ev.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const p = useMemo(() => planningOf(ev), [ev]);
  const set = useCallback((fn: (p: PlanningModel) => PlanningModel) => save((e) => ({ ...e, planning: { ...fn(planningOf(e)), updatedAt: Date.now() } })), [save]);
  return { p, set, report, clearReport: () => setReport(null) };
}
/** Clé de la sauvegarde d'origine prise avant la migration de schéma. */
export const backupKey = (eventId: string) => `planning-backup:${eventId}`;

export function PlanningPage({ id }: { id: string }) {
  const ev = eventsRepo.useAll().find((e) => e.id === id);
  if (!ev) return <div className="mx-auto max-w-xl px-4 py-24 text-center"><h1 className="page-title">Événement introuvable</h1><p className="mt-2 text-ink-600">Les événements sont enregistrés sur cet appareil.</p><Link href="/organisateurs" className="mt-6 inline-block font-medium text-pine-700 underline">Retour</Link></div>;
  return <PlanningWorkspace key={ev.id} ev={ev} />;
}

interface Filters { states: ShownState[]; priority: Priority | ""; owner: string; group: string; pole?: string; q: string; issues?: boolean; milestones?: boolean; raceWeek?: boolean }
const NO_FILTER: Filters = { states: [], priority: "", owner: "", group: "", q: "" };

function PlanningWorkspace({ ev: saved }: { ev: EventModel }) {
  const init: Save = useCallback((fn) => { eventsRepo.upsert(fn(eventsRepo.get(saved.id) ?? saved)); }, [saved]);
  const d = useSectionDraft(saved, SECTIONS.planning), ev = d.ev;
  const { p, set: rawSet, report, clearReport } = usePlanning(ev, d.save, init);
  const backup = readStore<{ savedAt: string; schema: number; planning: unknown } | null>(backupKey(ev.id), null);
  const past = useRef<PlanningModel[]>([]), future = useRef<PlanningModel[]>([]); const [, bump] = useState(0);
  const pRef = useRef(p); pRef.current = p;
  const set = useCallback((fn: (p: PlanningModel) => PlanningModel) => { past.current = [...past.current.slice(-79), pRef.current]; future.current = []; rawSet(fn); bump((x) => x + 1); }, [rawSet]);
  const undo = useCallback(() => { const x = past.current.pop(); if (!x) return; future.current.push(pRef.current); rawSet(() => x); bump((v) => v + 1); }, [rawSet]);
  const redo = useCallback(() => { const x = future.current.pop(); if (!x) return; past.current.push(pRef.current); rawSet(() => x); bump((v) => v + 1); }, [rawSet]);
  useEffect(() => { const k = (e: KeyboardEvent) => { const t = e.target as HTMLElement; if (["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return; if ((e.ctrlKey || e.metaKey) && e.key === "z" && !e.shiftKey) { e.preventDefault(); undo(); } else if ((e.ctrlKey || e.metaKey) && (e.key === "y" || (e.key === "z" && e.shiftKey))) { e.preventDefault(); redo(); } }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [undo, redo]);

  const today = todayISO();
  const [view, setView] = useState<"gantt" | "liste">("gantt");
  // téléphone : la liste (en cartes) est plus lisible que le Gantt ; le Gantt reste accessible d'un geste
  useEffect(() => { if (matchMedia("(max-width: 767px)").matches) setView("liste"); }, []);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [f, setF] = useState<Filters>(NO_FILTER);
  const [open, setOpen] = useState<string | null>(null);
  const dc = detailedCounts(p, today), prog = overallProgress(p), ratio = completionRatio(p);
  const issues = useMemo(() => depIssues(p), [p]), suggestions = useMemo(() => suggestDeps(p), [p]);
  const [depsOpen, setDepsOpen] = useState(false);
  const [progView, setProgView] = useState<"duree" | "ratio">("duree");
  const known = useMemo(() => ownerSuggestions(ev), [ev]);
  const owners = useMemo(() => directory(p, known), [p, known]);
  const [polesOpen, setPolesOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false); const [notice, setNotice] = useState<string | null>(null); const jsonRef = useRef<HTMLInputElement>(null);
  const fileBase = `${safeName(ev.name)}-planning`;
  const exportXlsx = async () => { const blob = await xlsxBlob(planningSheets(p)); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${fileBase}.xlsx`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  const [pdfBusy, setPdfBusy] = useState(false);
  // document PDF (A4 paysage) : frise puis liste détaillée ; bibliothèque chargée seulement à la demande
  const exportPdf = async () => {
    setPdfBusy(true);
    try { const [{ planningPdf }, { saveBlob }] = await Promise.all([import("@/lib/planning-pdf"), import("@/lib/report-pdf")]); saveBlob(await planningPdf({ event: { name: ev.name, date: ev.date, place: [ev.place, ev.region && `(${ev.region})`].filter(Boolean).join(" ") }, planning: p }), `${fileBase}.pdf`); }
    catch { setNotice("Le document PDF n'a pas pu être créé. Réessayez."); }
    finally { setPdfBusy(false); }
  };
  const restoreJson = async (file: File) => {
    try { const r = readPlanningBackup(await file.text()); if (!(await ask(`Remplacer le planning actuel (${p.tasks.length} tâches) par la sauvegarde${r.event?.name ? ` « ${r.event.name} »` : ""} (${r.planning.tasks.length} tâches) ? Annulable avec Ctrl+Z.`, { confirm: "Remplacer", danger: true }))) return; set(() => r.planning); setNotice(`Sauvegarde restaurée : ${r.planning.tasks.length} tâches, ${r.planning.groups.length} groupes. Ctrl+Z pour revenir en arrière.`); }
    catch (e) { setNotice((e as Error).message); }
  };
  const visible = useMemo(() => p.tasks.filter((t) => (!f.states.some((x) => x !== "retard") || f.states.includes(t.state)) && (!f.states.includes("retard") || isLate(t, today)) && (!f.milestones || !!t.milestone) && (!f.raceWeek || inRaceWeek(t, ev.date)) && (!f.priority || t.priority === f.priority) && (!f.owner || (f.owner === "—" ? !t.owner : t.owner === f.owner)) && (!f.group || (t.group ?? "") === (f.group === "—" ? "" : f.group)) && (!f.pole || (t.pole ?? "") === (f.pole === "—" ? "" : f.pole)) && (!f.q.trim() || `${t.title} ${(t.comments ?? []).map((c) => `${c.text} ${c.author ?? ""}`).join(" ")} ${t.owner ?? ""}`.toLowerCase().includes(f.q.trim().toLowerCase())) && (!f.issues || !!coherence(t))), [p.tasks, f, today]);
  const anomalies = useMemo(() => dateAnomalies(p, ev.date), [p, ev.date]);
  const incoherent = coherenceIssues(p), offDay = raceDayMismatches(p, ev.date);
  const dayLabel = /^\d{4}-\d{2}-\d{2}$/.test(ev.date) ? fmt(ev.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" }) : "";
  const filtered = JSON.stringify(f) !== JSON.stringify(NO_FILTER);
  const toggleState = (s: ShownState) => setF((x) => ({ ...x, states: x.states.includes(s) ? x.states.filter((y) => y !== s) : [...x.states, s] }));
  const daysLeft = /^\d{4}-\d{2}-\d{2}$/.test(ev.date) ? toDay(ev.date) - toDay(today) : null;
  const next = upcoming(p, today, 1)[0];
  const newTask = (group?: string) => { let id = ""; set((x) => { const r = addTask(x, { start: today < (ev.date || today) ? today : ev.date, group }); id = r.id; return r.planning; }); setTimeout(() => setOpen(id), 0); };
  const task = p.tasks.find((t) => t.id === open);

  return (
    <div className="mx-auto max-w-[110rem] px-3 py-5 sm:px-6" data-planning>
      <Link href={`${manageHref(ev.id)}#rubrique-planning`} className="inline-flex items-center gap-2 text-sm text-ink-500 hover:text-ink-900"><ArrowLeft className="size-4" />{ev.name} — organisation</Link>
      <header className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0"><p className="eyebrow">Organisation Trail · Planning</p><h1 className="page-title">Planning de l&apos;organisation</h1>
          <p className="mt-1 text-sm text-ink-600">Tâches, échéances, dépendances et responsables.</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <Round label="Annuler (Ctrl+Z)" onClick={undo} disabled={!past.current.length}><Undo2 className="size-4" /></Round>
          <Round label="Rétablir (Ctrl+Y)" onClick={redo} disabled={!future.current.length}><Redo2 className="size-4" /></Round>
          <PlanMenu label="Importer" icon={<Upload className="size-4" />} id="importer" items={[
            { label: "Planning Excel / CSV…", icon: <FileSpreadsheet className="size-4" />, onClick: () => setImportOpen(true), id: "import-tableur" },
            { label: "Restaurer une sauvegarde JSON…", icon: <FileJson className="size-4" />, onClick: () => jsonRef.current?.click(), id: "import-json" },
          ]} />
          <PlanMenu label="Exporter" icon={<Download className="size-4" />} id="exporter" items={[
            { label: pdfBusy ? "Création du PDF…" : "Document PDF (A4 paysage)", icon: <FileText className="size-4" />, onClick: () => void exportPdf(), id: "export-pdf" },
            { label: "Classeur Excel (.xlsx)", icon: <FileSpreadsheet className="size-4" />, onClick: () => void exportXlsx(), id: "export-xlsx" },
            { label: "Tableau CSV", icon: <Download className="size-4" />, onClick: () => download(`${fileBase}.csv`, planningCsv(p), "text/csv;charset=utf-8"), id: "export-csv" },
            { label: "Sauvegarde complète (JSON)", icon: <FileJson className="size-4" />, onClick: () => download(`${fileBase}-sauvegarde.json`, planningBackup({ id: ev.id, name: ev.name, date: ev.date }, p), "application/json"), id: "export-json" },
          ]} />
          <input ref={jsonRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { const fl = e.target.files?.[0]; if (fl) void restoreJson(fl); e.target.value = ""; }} data-json-file />
          <button type="button" onClick={() => setPolesOpen(true)} className="inline-flex h-10 items-center gap-2 rounded-lg bg-white px-4 text-sm font-medium ring-1 ring-ink-900/8 hover:bg-ink-50" data-action="poles"><Users className="size-4" />Pôles et responsables</button>
          <button type="button" onClick={() => newTask()} className="inline-flex h-10 items-center gap-2 rounded-lg bg-pine-700 px-4 text-sm font-medium text-white hover:bg-pine-800" data-action="nouvelle-tache"><Plus className="size-4" />Nouvelle tâche</button>
        </div>
      </header>
      <SaveBar d={d} />

      {notice && <div role="status" className="mt-4 flex items-start gap-2 rounded-xl bg-pine-50 px-3 py-2 text-sm" data-planning-notice><Info className="mt-1 size-4 shrink-0" /><p className="min-w-0 flex-1">{notice}</p><button type="button" aria-label="Masquer" onClick={() => setNotice(null)} className="grid size-6 place-items-center rounded-lg hover:bg-black/5"><X className="size-4" /></button></div>}
      {report && <MigrationNotice r={report} onClose={clearReport} onDownload={() => backup && download(`${safeName(ev.name)}-planning-original-v${backup.schema}.json`, JSON.stringify(backup, null, 2), "application/json")} />}
      {/* Avancement */}
      <section aria-label="Avancement" className="mt-5 grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)]" data-planning-kpis>
        <div className="rounded-2xl bg-white p-5 ring-1 ring-ink-900/8" data-progress-card>
          <div className="flex items-baseline justify-between gap-2"><p className="text-xs font-medium text-ink-500">Avancement global</p><p className="font-display text-2xl font-medium tabular-nums" data-progress>{progView === "duree" ? prog : ratio.pct} %</p></div>
          <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-ink-100" role="progressbar" aria-valuenow={progView === "duree" ? prog : ratio.pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Avancement global ${progView === "duree" ? prog : ratio.pct} %`}><div className="h-full rounded-full bg-pine-600 transition-colors" style={{ width: `${progView === "duree" ? prog : ratio.pct}%` }} /></div>
          <div role="group" aria-label="Mode de calcul" data-seg className="mt-2 flex rounded-lg bg-ink-100 p-1 text-xs font-medium">{([["duree", "Pondéré par la durée"], ["ratio", `Terminées / total (${ratio.done}/${ratio.total})`]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={progView === k} onClick={() => setProgView(k)} className={clsx("flex-1 rounded-lg px-2 py-1", progView === k ? "bg-white shadow-sm" : "text-ink-500")} data-progress-view={k}>{l}</button>)}</div>
          <p className="mt-2 text-xs text-ink-500" data-progress-help>{progView === "duree" ? "Moyenne de l'avancement de chaque tâche (sous-tâches cochées, sinon curseur ; terminée = 100 %), pondérée par sa durée en jours : une tâche de 10 jours pèse 10 fois plus qu'une tâche d'un jour. Les jalons comptent pour un jour." : "Nombre de tâches terminées divisé par le nombre total de tâches, jalons exclus, quelle que soit leur durée."}</p>
          <p className="mt-1 text-xs text-ink-500">{dc.tasks} tâche(s) et {dc.milestones.total} jalon(s){daysLeft != null ? ` · ${daysLeft > 0 ? `J−${daysLeft}` : daysLeft === 0 ? "Jour J" : "événement passé"}` : ""}{next ? ` · prochaine échéance : ${next.title.slice(0, 40)}${next.title.length > 40 ? "…" : ""} (${fmt(next.end)})` : ""}</p>
        </div>
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl bg-ink-900/8 ring-1 ring-ink-900/8 sm:grid-cols-3" data-state-filters>{TASK_STATES.map((s) => { const on = f.states.includes(s), c = dc.byState[s]; return (
          <button key={s} type="button" aria-pressed={on} onClick={() => toggleState(s)} className={clsx("relative p-4 text-left transition-colors", on ? "z-[1] ring-2 ring-inset" : "hover:bg-ink-50", s === "bloque" && c.n > 0 ? "bg-[#fdf0dc]" : "bg-white")} style={on ? { boxShadow: `0 0 0 2px ${STATE_COLOR[s].bar}` } : undefined} data-count={s}>
            <p className="flex items-center gap-2 text-xs font-medium" style={{ color: STATE_COLOR[s].text }}><StateIcon s={s} />{s === "bloque" ? "Actions bloquées" : STATE_LABEL[s]}</p>
            <p className="mt-1 font-display text-2xl font-medium tabular-nums">{c.n}</p>
            <p className="text-xs text-ink-500">{s === "termine" ? "tâches (hors jalons)" : c.late ? <span style={{ color: STATE_COLOR.retard.text }} className="font-medium">dont {c.late} en retard</span> : "aucune en retard"}</p>
          </button>); })}
        <button type="button" aria-pressed={f.states.includes("retard")} onClick={() => toggleState("retard")} className={clsx("relative p-4 text-left transition-colors", f.states.includes("retard") ? "z-[1] ring-2 ring-inset" : "hover:bg-ink-50", dc.late ? "bg-[#fbeeec]" : "bg-white")} style={f.states.includes("retard") ? { boxShadow: `0 0 0 2px ${STATE_COLOR.retard.bar}` } : undefined} data-count="retard">
          <p className="flex items-center gap-2 text-xs font-medium" style={{ color: STATE_COLOR.retard.text }}><StateIcon s="retard" />En retard</p>
          <p className="mt-1 font-display text-2xl font-medium tabular-nums">{dc.late}</p><p className="text-xs text-ink-500">échéance passée, non terminées</p></button>
        <button type="button" aria-pressed={!!f.milestones} onClick={() => setF((x) => ({ ...x, milestones: !x.milestones }))} className={clsx("relative bg-white p-4 text-left transition-colors", f.milestones ? "z-[1] ring-2 ring-inset ring-ink-900" : "hover:bg-ink-50")} data-count="jalons">
          <p className="flex items-center gap-2 text-xs font-medium text-ink-600"><Diamond className="size-4" />Jalons</p>
          <p className="mt-1 font-display text-2xl font-medium tabular-nums">{dc.milestones.total}</p><p className="text-xs text-ink-500">{dc.milestones.done} franchi(s){dc.milestones.late ? ` · ${dc.milestones.late} en retard` : ""}</p></button>
        </div>
      </section>
      {f.states.length > 0 && <p className="mt-2 text-xs text-ink-500">Filtre : {f.states.filter((x) => x !== "retard").map((x) => STATE_LABEL[x]).join(" ou ") || "tous statuts"}{f.states.includes("retard") ? ", en retard uniquement" : ""}.</p>}
      {blockedWithoutReason(p).length > 0 && <p role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-[#fdf0dc] px-3 py-2 text-sm text-ink-800" data-blocked-noreason><Ban className="size-4" style={{ color: STATE_COLOR.bloque.text }} />{blockedWithoutReason(p).length} tâche(s) bloquée(s) sans motif : {blockedWithoutReason(p).slice(0, 3).map((t) => t.title).join(", ")}{blockedWithoutReason(p).length > 3 ? "…" : ""}. Ouvrez-les pour indiquer la raison du blocage.</p>}
      {anomalies.length > 0 && <div role="alert" className="mt-3 rounded-xl bg-danger/5 px-3 py-2 text-sm text-ink-800 ring-1 ring-danger/20" data-date-anomalies><p className="flex items-center gap-2 font-medium"><CircleAlert className="size-4 text-danger" />{anomalies.length} date(s) à vérifier</p>
        <ul className="mt-1 grid gap-1">{anomalies.slice(0, 5).map((a, k) => <li key={k}><button type="button" onClick={() => setOpen(a.task.id)} className="text-left hover:underline">{a.message}</button></li>)}</ul>{anomalies.length > 5 && <p className="text-xs text-ink-500">et {anomalies.length - 5} autre(s).</p>}</div>}
      {offDay.length > 0 && <p className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-pine-50 px-3 py-2 text-sm text-ink-800" data-raceday><Flag className="size-4 text-pine-700" />{offDay.length} tâche(s) « Jour J » ne tombent pas le jour de l&apos;épreuve ({dayLabel}) : {offDay.slice(0, 3).map((t) => `${t.title} (${fmt(t.end)})`).join(", ")}{offDay.length > 3 ? ` et ${offDay.length - 3} autre(s).` : "."}
        <button type="button" className="font-medium text-pine-700 underline" onClick={async () => { if ((await ask(`Placer ${offDay.length} tâche(s) « Jour J » au ${dayLabel} ? Leur durée est conservée ; annulable avec Ctrl+Z.`, { confirm: "Placer", danger: false }))) set((x) => alignToRaceDay(x, offDay.map((t) => t.id), ev.date)); }} data-action="aligner-jour-j">Aligner sur la date de l&apos;épreuve</button></p>}
      {incoherent.length > 0 && <p className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-ink-100 px-3 py-2 text-sm text-ink-800" data-coherence><CircleAlert className="size-4 text-warn" />{incoherent.length} incohérence(s) entre statut et avancement (ex. « {incoherent[0].task.title} » : {incoherent[0].issue.message.toLowerCase()}). Rien n&apos;est corrigé sans votre accord.
        <button type="button" aria-pressed={!!f.issues} className="font-medium text-pine-700 underline" onClick={() => setF((x) => ({ ...x, issues: !x.issues }))} data-action="voir-incoherences">{f.issues ? "Voir toutes les tâches" : "Afficher ces tâches"}</button></p>}
      {issues.length > 0 && <p role="alert" className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-warn/10 px-3 py-2 text-sm text-ink-800" data-dep-banner><Link2 className="size-4 text-warn" />{issues.filter((i) => i.severity === "impossible").length} dépendance(s) impossible(s), {issues.filter((i) => i.severity === "incoherent").length} incohérente(s) : {issues[0].message}{issues.length > 1 ? "…" : "."}<button type="button" className="font-medium text-pine-700 underline" onClick={() => setDepsOpen(true)} data-action="voir-dependances">Voir le détail</button></p>}

      {/* Barre d'outils */}
      <div className="mt-4 flex flex-wrap items-center gap-2" data-planning-toolbar>
        <div role="tablist" aria-label="Vue" data-seg className="flex rounded-lg bg-ink-100 p-1 text-sm font-medium">
          {([["gantt", "Gantt", GanttChart], ["liste", "Liste détaillée", ListChecks]] as const).map(([k, l, I]) => <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)} className={clsx("inline-flex items-center gap-2 rounded-lg px-3 py-2 transition-[color,background-color,border-color,opacity,transform]", view === k ? "bg-white text-ink-900 shadow-sm" : "text-ink-500 hover:text-ink-800")} data-view={k}><I className="size-4" />{l}</button>)}
        </div>
        <label className="flex h-9 min-w-[11rem] flex-1 items-center gap-2 rounded-lg bg-white px-3 ring-1 ring-ink-900/8 sm:max-w-xs"><Search className="size-4 text-ink-400" /><span className="sr-only">Rechercher une tâche</span><input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="Rechercher une tâche…" className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></label>
        <button type="button" onClick={() => setFiltersOpen((o) => !o)} aria-expanded={filtersOpen} className={clsx("inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium ring-1 md:hidden", filtersOpen ? "bg-ink-900 text-white ring-ink-900" : "bg-white ring-ink-900/8")} data-action="filtres"><SlidersHorizontal className="size-4" />Filtres{[f.priority, f.owner, f.pole, f.group, f.raceWeek].filter(Boolean).length ? ` (${[f.priority, f.owner, f.pole, f.group, f.raceWeek].filter(Boolean).length})` : ""}</button>
        <div className={clsx("contents", !filtersOpen && "max-md:hidden")} data-planning-filters>
        <Sel label="Priorité" value={f.priority} onChange={(v) => setF({ ...f, priority: v as Priority | "" })} options={[["", "Toutes priorités"], ...(Object.keys(PRIORITY) as Priority[]).map((k) => [k, PRIORITY[k].label] as [string, string])]} />
        <Sel label="Responsable" value={f.owner} onChange={(v) => setF({ ...f, owner: v })} options={[["", "Tous responsables"], ["—", "Sans responsable"], ...owners.map((o) => [o, o] as [string, string])]} />
        <Sel label="Pôle" value={f.pole ?? ""} onChange={(v) => setF({ ...f, pole: v || undefined })} options={[["", "Tous pôles"], ...(p.poles ?? []).map((x, i) => [x.id, `${i + 1}. ${x.name}`] as [string, string]), ["—", "Sans pôle"]]} />
        <Sel label="Groupe" value={f.group} onChange={(v) => setF({ ...f, group: v })} options={[["", "Tous groupes"], ...p.groups.map((g) => [g, g] as [string, string]), ["—", "Sans groupe"]]} />
        {/^\d{4}-\d{2}-\d{2}$/.test(ev.date) && <button type="button" aria-pressed={!!f.raceWeek} onClick={() => setF((x) => ({ ...x, raceWeek: !x.raceWeek || undefined }))} className={clsx("inline-flex h-9 items-center gap-1 rounded-lg px-3 text-sm font-medium ring-1", f.raceWeek ? "bg-pine-600 text-white ring-pine-600" : "bg-white ring-ink-900/8 hover:bg-ink-50")} title={`Du ${fmt(addDays(ev.date, -7))} au ${fmt(ev.date)}`} data-action="semaine-course"><Flag className="size-4" />Semaine de course</button>}
        <button type="button" onClick={() => setDepsOpen(true)} className="inline-flex h-9 items-center gap-2 rounded-lg bg-white px-3 text-sm font-medium ring-1 ring-ink-900/8 hover:bg-ink-50" data-action="dependances"><Link2 className="size-4" />Dépendances{issues.length || suggestions.length ? <span className="text-xs font-normal text-ink-500">{issues.length ? `${issues.length} à vérifier` : ""}{issues.length && suggestions.length ? " · " : ""}{suggestions.length ? `${suggestions.length} proposée(s)` : ""}</span> : null}</button>
        </div>
        {filtered && <button type="button" onClick={() => setF(NO_FILTER)} className="inline-flex h-9 items-center gap-1 rounded-lg px-3 text-sm font-medium text-ink-600 hover:bg-ink-100"><X className="size-4" />Effacer les filtres</button>}
        <span className="ml-auto text-xs text-ink-500">{visible.length}/{p.tasks.length} tâche(s)</span>
      </div>

      {!p.tasks.length ? (
        <div className="mt-4 rounded-3xl border border-dashed border-ink-200 bg-white p-10 text-center"><CalendarRange className="mx-auto size-8 text-ink-300" /><p className="mt-2 font-medium">Aucune tâche</p><p className="text-sm text-ink-500">{/^\d{4}-\d{2}-\d{2}$/.test(ev.date) ? "Ajoutez votre première tâche." : "Renseignez la date de l'événement pour recevoir un planning de départ, ou ajoutez vos tâches."}</p>
          <div className="mt-3 flex justify-center gap-2"><button type="button" onClick={() => newTask()} className="inline-flex h-10 items-center gap-2 rounded-lg bg-pine-700 hover:bg-pine-800 px-4 text-sm font-medium text-white"><Plus className="size-4" />Nouvelle tâche</button>{/^\d{4}-\d{2}-\d{2}$/.test(ev.date) && <button type="button" onClick={() => set(() => defaultPlanning(ev))} className="inline-flex h-10 items-center gap-2 rounded-lg bg-white px-4 text-sm font-medium ring-1 ring-ink-900/8"><Wand2 className="size-4" />Planning type</button>}</div></div>
      ) : view === "gantt" ? <Gantt p={p} tasks={visible} ev={ev} set={set} onOpen={setOpen} onAdd={newTask} today={today} />
        : <TaskList p={p} tasks={visible} set={set} onOpen={setOpen} today={today} />}

      {task && <TaskDrawer key={task.id} t={task} p={p} set={set} owners={owners} onClose={() => setOpen(null)} today={today} eventDate={ev.date} />}
      {importOpen && <PlanningImportDialog p={p} eventDate={ev.date} known={known} onApply={(fn, summary) => { set(fn); setImportOpen(false); setNotice(summary); }} onClose={() => setImportOpen(false)} />}
      {depsOpen && <DepsPanel p={p} issues={issues} suggestions={suggestions} set={set} onOpen={(id) => { setDepsOpen(false); setOpen(id); }} onClose={() => setDepsOpen(false)} />}
      {polesOpen && <PolesPanel p={p} set={set} known={known} onClose={() => setPolesOpen(false)} onFilter={(id) => { setF({ ...NO_FILTER, pole: id }); setPolesOpen(false); }} />}
    </div>
  );
}

function MigrationNotice({ r, onClose, onDownload }: { r: MigrationReport; onClose: () => void; onDownload: () => void }) {
  const ok = r.tasksBefore === r.tasksAfter && r.groupsBefore === r.groupsAfter && r.deps === r.depsBefore;
  return (
    <div role="status" className={clsx("mt-4 rounded-2xl px-4 py-3 text-sm ring-1", ok ? "bg-pine-50 ring-pine-600/20" : "bg-warn/10 ring-warn/30")} data-migration>
      <div className="flex items-start gap-2"><Info className="mt-1 size-4 shrink-0" /><div className="min-w-0 flex-1">
        <p className="font-medium">Planning mis au nouveau format (version {r.from} → {r.to}).</p>
        <p className="mt-1 text-ink-700">{r.tasksAfter}/{r.tasksBefore} tâches, {r.groupsAfter}/{r.groupsBefore} groupes, {r.deps}/{r.depsBefore} dépendances conservés · {r.descriptionsToComments} description(s) reprise(s) en premier commentaire (texte d&apos;origine gardé).
          {r.unknownStates.length ? ` États non reconnus conservés : ${r.unknownStates.join(", ")}.` : ""}{r.extraFields.length ? ` Champs supplémentaires conservés : ${r.extraFields.join(", ")}.` : ""}{r.rejected.length ? ` Tâches illisibles (dates absentes) : ${r.rejected.join(", ")}.` : ""}</p>
        <p className="mt-1 text-xs text-ink-600">Une copie intégrale du planning d&apos;origine est gardée dans ce navigateur. <button type="button" onClick={onDownload} className="font-medium text-pine-700 underline" data-action="sauvegarde-origine">Télécharger la sauvegarde d&apos;origine</button></p>
      </div><button type="button" aria-label="Masquer" onClick={onClose} className="grid size-7 place-items-center rounded-lg hover:bg-black/5"><X className="size-4" /></button></div>
    </div>
  );
}

const Round = ({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) => (
  <span className="group/tool relative"><button type="button" aria-label={label} onClick={onClick} disabled={disabled} className="grid size-10 place-items-center rounded-lg bg-white text-ink-700 ring-1 ring-ink-900/8 transition-[color,background-color,border-color,opacity,transform] hover:bg-ink-50 disabled:text-ink-300">{children}</button>
    <span role="tooltip" className="pointer-events-none absolute left-1/2 top-full z-40 mt-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink-950/90 px-2 py-1 text-xs font-medium text-white opacity-0 shadow transition-[color,background-color,border-color,opacity,transform] group-hover/tool:opacity-100 group-focus-within/tool:opacity-100">{label}</span></span>
);
const Sel = ({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) => (
  <label className="relative"><span className="sr-only">{label}</span><select value={value} onChange={(e) => onChange(e.target.value)} className={clsx("h-9 cursor-pointer appearance-none rounded-lg bg-white pl-3 pr-8 text-sm ring-1 ring-ink-900/8", value && "font-medium ring-ink-900")} data-filter={label}>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select><ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-ink-400" /></label>
);

// ───────────────────────── Gantt ─────────────────────────
const ROW = 40, HEAD = 52;
const ZOOMS = { jour: { label: "Jour", px: 34 }, semaine: { label: "Semaine", px: 13 }, mois: { label: "Mois", px: 4.2 } } as const;
type Zoom = keyof typeof ZOOMS;
type Row = { kind: "group"; name: string; tasks: PlanTask[] } | { kind: "task"; t: PlanTask };

function Gantt({ p, tasks, ev, set, onOpen, onAdd, today }: { p: PlanningModel; tasks: PlanTask[]; ev: EventModel; set: (fn: (p: PlanningModel) => PlanningModel) => void; onOpen: (id: string) => void; onAdd: (group?: string) => void; today: string }) {
  const [zoom, setZoom] = useState<Zoom>("semaine"); const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [drag, setDrag] = useState<{ id: string; mode: "move" | "start" | "end"; delta: number } | null>(null);
  const scroller = useRef<HTMLDivElement>(null); const [leftW, setLeftW] = useState(300);
  useEffect(() => { const r = () => setLeftW(window.innerWidth < 640 ? 150 : window.innerWidth < 1024 ? 260 : 300); r(); window.addEventListener("resize", r); return () => window.removeEventListener("resize", r); }, []);
  const px = ZOOMS[zoom].px, evDay = /^\d{4}-\d{2}-\d{2}$/.test(ev.date) ? toDay(ev.date) : null;
  const all = p.tasks.length ? p.tasks : tasks;
  // période affichée bornée aux années plausibles : une date aberrante (ex. 2207) ne fait pas exploser le diagramme
  const [y0, y1] = plausibleYears(ev.date), lo = toDay(`${y0}-01-01`), hi = toDay(`${y1}-12-31`);
  const d0raw = Math.max(lo, Math.min(...all.map((t) => toDay(t.start)), toDay(today), evDay ?? Infinity) - 7), d1raw = Math.min(hi, Math.max(...all.map((t) => toDay(t.end)), toDay(today), evDay ?? -Infinity) + 14);
  // axe stable pendant la session : déplacer une tâche ne fait pas glisser tout le diagramme sous le pointeur
  const axis = useRef<{ d0: number; d1: number } | null>(null);
  if (!axis.current) axis.current = { d0: d0raw, d1: d1raw };
  else axis.current = { d0: Math.min(axis.current.d0, d0raw), d1: Math.max(axis.current.d1, d1raw) };
  const d0 = Math.max(lo, axis.current.d0), d1 = Math.min(hi, axis.current.d1);
  // si l'axe s'étend vers la gauche, le défilement compense pour que le contenu reste en place
  const prevD0 = useRef(d0);
  useLayoutEffect(() => { const el = scroller.current, diff = prevD0.current - d0; if (el && diff > 0) el.scrollLeft += diff * px; prevD0.current = d0; }, [d0, px]);
  const W = (d1 - d0 + 1) * px, X = (d: string | number) => ((typeof d === "string" ? toDay(d) : d) - d0) * px;
  // lignes : groupes dans leur ordre, puis tâches sans groupe
  const rows: Row[] = useMemo(() => {
    const out: Row[] = [], names = [...p.groups, ...new Set(tasks.map((t) => t.group).filter((g): g is string => !!g && !p.groups.includes(g)))];
    for (const g of names) { const ts = tasks.filter((t) => t.group === g); if (!ts.length && tasks.length !== p.tasks.length) continue; out.push({ kind: "group", name: g, tasks: ts }); if (!collapsed.has(g)) ts.forEach((t) => out.push({ kind: "task", t })); }
    const none = tasks.filter((t) => !t.group || !names.includes(t.group)); if (none.length) { out.push({ kind: "group", name: "", tasks: none }); if (!collapsed.has("")) none.forEach((t) => out.push({ kind: "task", t })); }
    return out;
  }, [p.groups, p.tasks.length, tasks, collapsed]);
  const yOf = new Map<string, number>(); rows.forEach((r, i) => { if (r.kind === "task") yOf.set(r.t.id, i * ROW + ROW / 2); });
  const H = rows.length * ROW;
  // aperçu pendant un glisser
  const geom = (t: PlanTask) => { let s = Math.max(d0, Math.min(d1, toDay(t.start))), e = Math.max(d0, Math.min(d1, toDay(t.end))); if (drag?.id === t.id) { if (drag.mode === "move") { s += drag.delta; e += drag.delta; } else if (drag.mode === "start") s = Math.min(e, s + drag.delta); else e = Math.max(s, e + drag.delta); } return { s, e }; };
  useEffect(() => { const el = scroller.current; if (el) el.scrollLeft = Math.max(0, X(today) - el.clientWidth / 3); }, [zoom]); // eslint-disable-line react-hooks/exhaustive-deps
  // glisser une barre : elle suit le pointeur au pixel près (défilement compris), le diagramme défile près des bords,
  // l'axe résiste au-delà de ses extrémités, puis la barre se cale sur le jour le plus proche par un ressort
  const startDrag = (e: React.PointerEvent, t: PlanTask, mode: "move" | "start" | "end") => {
    if (e.button !== 0) return; e.preventDefault(); e.stopPropagation();
    const sc = scroller.current, x0 = e.clientX, sl0 = sc?.scrollLeft ?? 0, id = e.pointerId; let delta = 0, moved = false, lastX = e.clientX, raf = 0;
    const s0 = toDay(t.start), e0 = toDay(t.end);
    const lo = mode === "end" ? s0 - e0 : d0 - s0, hi = mode === "start" ? e0 - s0 : d1 - e0; // bornes du décalage, en jours
    const soft = (dd: number) => { const W = (d1 - d0 + 1) * px; if (dd < lo) return lo - rubberband((lo - dd) * px, W) / px; if (dd > hi) return hi + rubberband((dd - hi) * px, W) / px; return dd; };
    const update = () => { delta = soft((lastX - x0 + ((sc?.scrollLeft ?? 0) - sl0)) / px); setDrag({ id: t.id, mode, delta }); };
    const edge = () => {
      if (sc && moved) { const r = sc.getBoundingClientRect(), z = 56, v = lastX < r.left + leftW + z ? -(r.left + leftW + z - lastX) / 4 : lastX > r.right - z ? (lastX - (r.right - z)) / 4 : 0; if (v) { sc.scrollLeft += v; update(); } }
      raf = requestAnimationFrame(edge);
    };
    raf = requestAnimationFrame(edge);
    const mv = (ev2: PointerEvent) => { if (ev2.pointerId !== id) return; lastX = ev2.clientX; if (Math.abs(ev2.clientX - x0) > 3) moved = true; if (moved) update(); };
    const end = () => { cancelAnimationFrame(raf); window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", cancel); };
    const up = (ev2: PointerEvent) => { if (ev2.pointerId !== id) return; end();
      if (!moved) { setDrag(null); if (mode === "move") onOpen(t.id); return; }
      const days = Math.round(Math.max(lo, Math.min(hi, delta)));
      const commit = () => { setDrag(null); if (days) set((x) => (mode === "move" ? shiftTask(x, t.id, days) : resizeTask(x, t.id, mode, fromDay((mode === "start" ? s0 : e0) + days)))); };
      if (prefersReducedMotion()) return commit();
      spring({ from: delta, to: days, damping: 1, response: 0.2, onUpdate: (v) => setDrag({ id: t.id, mode, delta: v }), onComplete: commit }); };
    const cancel = (ev2: PointerEvent) => { if (ev2.pointerId !== id) return; end(); if (!moved) return setDrag(null); spring({ from: delta, to: 0, response: 0.25, onUpdate: (v) => setDrag({ id: t.id, mode, delta: v }), onComplete: () => setDrag(null) }); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", cancel);
  };
  // graduations
  const months: { x: number; w: number; label: string }[] = []; for (let d = d0; d <= d1;) { const dt = new Date(d * 86400000), m0 = Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 1) / 86400000, end = Math.min(d1 + 1, m0); months.push({ x: (d - d0) * px, w: (end - d) * px, label: dt.toLocaleDateString("fr-FR", { month: zoom === "mois" ? "short" : "long", year: "numeric", timeZone: "UTC" }) }); d = end; }
  const ticks: { x: number; label: string; weekend?: boolean }[] = [];
  for (let d = d0; d <= d1; d++) { const dt = new Date(d * 86400000), wd = dt.getUTCDay(); if (zoom === "jour") ticks.push({ x: (d - d0) * px, label: String(dt.getUTCDate()), weekend: wd === 0 || wd === 6 }); else if (zoom === "semaine" && wd === 1) ticks.push({ x: (d - d0) * px, label: String(dt.getUTCDate()) }); }
  const issueOf = new Map<string, DepIssue>(); for (const i of depIssues(p)) { const k = `${i.task}|${i.dep}`; const cur = issueOf.get(k); if (!cur || (cur.severity !== "impossible" && i.severity === "impossible")) issueOf.set(k, i); }

  return (
    <div className="mt-3 overflow-hidden rounded-3xl bg-white shadow-card ring-1 ring-ink-900/8" data-gantt>
      <div className="flex flex-wrap items-center gap-2 border-b border-ink-900/8 px-3 py-2">
        <div role="group" aria-label="Échelle" data-seg className="flex rounded-lg bg-ink-100 p-1 text-xs font-medium">{(Object.keys(ZOOMS) as Zoom[]).map((z) => <button key={z} type="button" aria-pressed={zoom === z} onClick={() => setZoom(z)} className={clsx("rounded-lg px-3 py-1", zoom === z ? "bg-white text-ink-900 shadow-sm" : "text-ink-500")} data-zoom={z}>{ZOOMS[z].label}</button>)}</div>
        <button type="button" onClick={() => { const el = scroller.current; if (el) el.scrollTo({ left: Math.max(0, X(today) - el.clientWidth / 3), behavior: scrollBehavior() }); }} className="rounded-md px-3 py-1 text-xs font-medium text-ember-600 ring-1 ring-ember-500/40 hover:bg-ember-50">Aujourd&apos;hui</button>
        {evDay != null && <button type="button" onClick={() => { const el = scroller.current; if (el) el.scrollTo({ left: Math.max(0, X(evDay) - el.clientWidth / 2), behavior: scrollBehavior() }); }} className="rounded-md px-3 py-1 text-xs font-medium text-pine-700 ring-1 ring-pine-600/40 hover:bg-pine-50">Jour J</button>}
        <ul className="ml-auto flex flex-wrap gap-3 text-xs text-ink-600" aria-label="Légende">{(Object.keys(STATE_COLOR) as ShownState[]).map((s) => <li key={s} className="inline-flex items-center gap-1"><i className="h-2.5 w-4 rounded-sm" style={{ background: STATE_COLOR[s].bar }} />{STATE_LABEL[s]}</li>)}<li className="inline-flex items-center gap-1"><Diamond className="size-4" />Jalon</li><li className="inline-flex items-center gap-1"><Link2 className="size-4" />Dépendance</li><li className="inline-flex items-center gap-1"><i className="h-0 w-4 border-t-2 border-dashed border-[#c0362c]" />impossible</li><li className="inline-flex items-center gap-1"><i className="h-0 w-4 border-t-2 border-[#c26a00]" />incohérente</li></ul>
      </div>
      <div ref={scroller} className="relative max-h-[70vh] overflow-auto overscroll-contain" data-gantt-scroll>
        <div className="relative" style={{ width: leftW + W, height: HEAD + H }}>
          {/* en-tête des dates */}
          <div className="sticky top-0 z-20 flex" style={{ height: HEAD }}>
            <div className="sticky left-0 z-30 flex shrink-0 items-end border-b border-r border-ink-900/8 bg-white px-3 pb-2 text-xs font-medium text-ink-500" style={{ width: leftW }}>Tâche</div>
            <div className="relative shrink-0 border-b border-ink-900/8 bg-white" style={{ width: W }}>
              {months.map((m) => <div key={m.x} className="absolute top-0 truncate border-l border-ink-900/8 px-2 pt-2 text-xs font-medium capitalize text-ink-800" style={{ left: m.x, width: m.w }}>{m.label}</div>)}
              {ticks.map((t) => <div key={t.x} className={clsx("absolute bottom-0 text-center text-[10px]", t.weekend ? "text-ink-400" : "text-ink-600")} style={{ left: t.x, width: zoom === "jour" ? px : 7 * px, paddingBottom: 6 }}>{t.label}</div>)}
            </div>
          </div>
          {/* fond : week-ends, aujourd'hui, jour J */}
          <div className="pointer-events-none absolute" style={{ left: leftW, top: HEAD, width: W, height: H }}>
            {zoom === "jour" && ticks.filter((t) => t.weekend).map((t) => <div key={t.x} className="absolute top-0 h-full bg-ink-50" style={{ left: t.x, width: px }} />)}
            {zoom !== "mois" && months.map((m) => <div key={m.x} className="absolute top-0 h-full border-l border-ink-900/8" style={{ left: m.x }} />)}
            <div className="absolute top-0 z-[6] h-full w-0.5 bg-ember-600" style={{ left: X(today) + px / 2 }}><span className="absolute -top-0 left-1 whitespace-nowrap rounded bg-ember-600 px-1 text-xs font-medium text-white">Aujourd&apos;hui</span></div>
            {evDay != null && <div className="absolute top-0 z-[6] h-full w-0.5 bg-pine-600" style={{ left: X(evDay) + px / 2 }}><span className="absolute top-5 left-1 whitespace-nowrap rounded bg-pine-600 px-1 text-xs font-medium text-white">Jour J</span></div>}
          </div>
          {/* dépendances */}
          <svg className="pointer-events-none absolute z-[7]" style={{ left: leftW, top: HEAD }} width={W} height={H} aria-hidden="true">
            <defs><marker id="arr" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 z" fill="#55655e" /></marker><marker id="arr-bad" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 z" fill="#c0362c" /></marker><marker id="arr-warn" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 z" fill="#c26a00" /></marker></defs>
            {tasks.flatMap((t) => t.deps.map((d) => { const dep = p.tasks.find((x) => x.id === d); const y1 = yOf.get(d), y2 = yOf.get(t.id); if (!dep || y1 == null || y2 == null) return null;
              const a = geom(dep), b = geom(t), x1 = (a.e + 1 - d0) * px, x2 = (b.s - d0) * px, iss = issueOf.get(`${t.id}|${d}`), bad = iss?.severity === "impossible", warn = iss?.severity === "incoherent", mid = Math.max(x1 + 8, Math.min(x2 - 8, x1 + 8));
              return <path key={`${t.id}-${d}`} d={`M${x1},${y1} H${mid} V${y2} H${x2 - 2}`} fill="none" stroke={bad ? "#c0362c" : warn ? "#c26a00" : "#8a9a93"} strokeWidth={bad || warn ? 1.8 : 1.4} strokeDasharray={bad ? "4 3" : undefined} markerEnd={`url(#${bad ? "arr-bad" : warn ? "arr-warn" : "arr"})`} data-dep-arrow={iss?.kind ?? "ok"}><title>{iss?.message ?? "Dépendance respectée"}</title></path>; }))}
          </svg>
          {/* lignes */}
          <div className="absolute left-0" style={{ top: HEAD, width: leftW + W }}>
            {rows.map((r, i) => r.kind === "group" ? (
              <div key={`g-${r.name}`} className="flex border-b border-ink-900/8 bg-ink-50/80" style={{ height: ROW }} data-gantt-group={r.name}>
                <div className="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r border-ink-900/8 bg-ink-50 px-2" style={{ width: leftW }}>
                  <button type="button" aria-expanded={!collapsed.has(r.name)} aria-label={`${collapsed.has(r.name) ? "Déplier" : "Replier"} ${r.name || "Sans groupe"}`} onClick={() => setCollapsed((s) => { const n = new Set(s); if (n.has(r.name)) n.delete(r.name); else n.add(r.name); return n; })} className="grid size-6 place-items-center rounded hover:bg-ink-200"><ChevronDown className={clsx("size-4 transition-[color,background-color,border-color,opacity,transform]", collapsed.has(r.name) && "-rotate-90")} /></button>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{r.name || "Sans groupe"}</span>
                  <span className="text-xs tabular-nums text-ink-500">{r.tasks.length ? `${Math.round(r.tasks.reduce((s, t) => s + progressOf(t), 0) / r.tasks.length)} %` : ""}</span>
                  {r.name && leftW > 160 && <><button type="button" aria-label={`Renommer le groupe ${r.name}`} onClick={() => { const n = prompt("Nouveau nom du groupe", r.name); if (n && n.trim() && n.trim() !== r.name) set((x) => renameGroup(x, r.name, n)); }} className="grid size-6 place-items-center rounded text-ink-500 hover:bg-ink-200"><Pencil className="size-4" /></button>
                    <button type="button" aria-label={`Supprimer le groupe ${r.name}`} onClick={() => { let before: PlanningModel | null = null; set((x) => { before = x; return removeGroup(x, r.name); }); undoable(`Groupe « ${r.name} » supprimé ; ses tâches sont conservées, sans groupe.`, () => { if (before) { const b = before; set(() => b); } }); }} className="grid size-6 place-items-center rounded text-ink-500 hover:bg-danger/10 hover:text-danger"><Trash2 className="size-4" /></button></>}
                  <button type="button" aria-label={`Ajouter une tâche dans ${r.name || "Sans groupe"}`} onClick={() => onAdd(r.name || undefined)} className="grid size-6 place-items-center rounded text-pine-700 hover:bg-pine-100"><Plus className="size-4" /></button>
                </div>
                <div className="relative shrink-0" style={{ width: W }}>{r.tasks.length > 0 && (() => { const s = Math.max(d0, Math.min(...r.tasks.map((t) => toDay(t.start)))), e = Math.min(d1, Math.max(...r.tasks.map((t) => toDay(t.end)))); return <div className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-ink-300" style={{ left: X(s), width: (e - s + 1) * px }} />; })()}</div>
              </div>) : (() => {
              const t = r.t, st = shownState(t, today), c = STATE_COLOR[st], g = geom(t), left = (g.s - d0) * px, w = (g.e - g.s + 1) * px, pr = progressOf(t), label = t.title;
              return (
                <div key={t.id} className={clsx("group/row flex border-b border-ink-50", i % 2 && "bg-ink-50/30")} style={{ height: ROW }} data-gantt-task={t.id}>
                  <button type="button" onClick={() => onOpen(t.id)} className="sticky left-0 z-10 flex shrink-0 items-center gap-2 border-r border-ink-900/8 bg-white px-3 text-left hover:bg-ink-50" style={{ width: leftW }} title={t.title}>
                    <span style={{ color: c.text }} aria-label={STATE_LABEL[st]}><StateIcon s={st} /></span>
                    <span className="min-w-0 flex-1 truncate text-sm">{t.title || "Sans titre"}</span>
                    {coherence(t) && <span title={coherence(t)!.message} aria-label={coherence(t)!.message}><CircleAlert className="size-4 shrink-0 text-warn" /></span>}
                    {t.priority === "critique" || t.priority === "haute" ? <Flag className="size-4 shrink-0" style={{ color: t.priority === "critique" ? "#c0362c" : "#b7791f" }} aria-label={`Priorité ${PRIORITY[t.priority].label}`} /> : null}
                    {t.owner && leftW > 160 && <span className="grid size-6 shrink-0 place-items-center rounded-full bg-pine-700 text-[10px] font-medium text-white" title={t.owner}>{initials(t.owner)}</span>}
                  </button>
                  <div className="relative shrink-0" style={{ width: W }}>
                    {t.milestone ? (
                      <button type="button" data-milestone-btn onPointerDown={(e) => startDrag(e, t, "move")} className="absolute top-1/2 z-[8] size-4 -translate-y-1/2 rotate-45 rounded-[3px] shadow ring-2 ring-white" style={{ left: left + px / 2 - 8, background: c.bar, touchAction: "none" }} aria-label={`Jalon ${t.title}, ${fmt(t.end, { day: "numeric", month: "long" })}`} data-bar={t.id} />
                    ) : (
                      <div className={clsx("absolute top-1/2 z-[8] flex h-6 -translate-y-1/2 cursor-grab items-center overflow-visible rounded-md shadow-sm ring-1 ring-black/5 active:cursor-grabbing", drag?.id === t.id && "ring-2 ring-ink-900")} style={{ left, width: Math.max(w, 6), background: c.soft, touchAction: "none" }}
                        onPointerDown={(e) => startDrag(e, t, "move")} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") onOpen(t.id); }} aria-label={`${t.title} : du ${fmt(t.start, { day: "numeric", month: "long" })} au ${fmt(t.end, { day: "numeric", month: "long" })}, ${STATE_LABEL[st]}${t.state === "bloque" ? ` (${t.blockedReason ?? "motif à indiquer"})` : ""}, ${pr} %`} data-bar={t.id}>
                        <div className="absolute inset-y-0 left-0 rounded-md" style={{ width: `${pr}%`, background: c.bar }} />
                        {t.state === "bloque" && <div className="absolute inset-0 rounded-md" style={{ backgroundImage: `repeating-linear-gradient(135deg, ${c.bar}55 0 4px, transparent 4px 8px)` }} title={`Bloquée : ${t.blockedReason ?? ""}`} />}
                        <span className="absolute inset-y-0 left-0 w-1 rounded-l-md" style={{ background: c.bar }} />
                        <span onPointerDown={(e) => startDrag(e, t, "start")} className="absolute inset-y-0 -left-1 z-10 w-3 cursor-ew-resize" aria-hidden="true" data-handle="start" />
                        <span onPointerDown={(e) => startDrag(e, t, "end")} className="absolute inset-y-0 -right-1 z-10 w-3 cursor-ew-resize" aria-hidden="true" data-handle="end" />
                        {w > 70 && <span className={clsx("relative truncate px-2 text-xs font-medium", pr > 55 ? "text-white" : "text-ink-900")}>{label}</span>}
                      </div>)}
                    {(t.milestone || w <= 70) && <span className="pointer-events-none absolute top-1/2 z-[8] -translate-y-1/2 whitespace-nowrap text-xs font-medium text-ink-700" style={{ left: left + Math.max(w, px) + 8 }}>{label.length > 42 ? label.slice(0, 41) + "…" : label}</span>}
                    {drag?.id === t.id && <span className="absolute -top-0.5 z-20 whitespace-nowrap rounded bg-ink-950 px-2 py-1 text-xs font-medium text-white" style={{ left }}>{fmt(fromDay(Math.round(g.s)))} → {fmt(fromDay(Math.round(g.e)))} · {Math.round(g.e) - Math.round(g.s) + 1} j</span>}
                  </div>
                </div>); })())}
          </div>
        </div>
      </div>
      <p className="border-t border-ink-900/8 px-3 py-2 text-xs text-ink-500">Glissez une barre pour la déplacer, ses bords pour changer le début ou l&apos;échéance : les tâches qui en dépendent sont repoussées. Cliquez une tâche pour ouvrir son détail.</p>
    </div>
  );
}


/** Changer l'état d'une tâche (motif obligatoire pour « bloquée ») : même commande en tableau et en cartes. */
function StateSelect({ t, st, set }: { t: PlanTask; st: ShownState; set: (fn: (p: PlanningModel) => PlanningModel) => void }) {
  const c = STATE_COLOR[st];
  return (
    <label className="relative inline-flex items-center"><span className="sr-only">État de {t.title}</span><span className="pointer-events-none absolute left-2" style={{ color: c.text }}><StateIcon s={st} /></span>
                <select value={t.state} onChange={(e) => { const v = e.target.value as TaskState; if (v === "bloque") { const r = prompt(`Motif du blocage de « ${t.title} » (obligatoire)`, t.blockedReason ?? ""); if (r?.trim()) set((x) => setState(x, t.id, "bloque", r)); return; } set((x) => setState(x, t.id, v)); }} className="h-8 cursor-pointer appearance-none rounded-lg pl-7 pr-3 text-xs font-medium" style={{ background: c.soft, color: c.text }} data-state-select>{TASK_STATES.map((s) => <option key={s} value={s}>{st === "retard" && s === t.state ? `${STATE_LABEL[s]} (en retard)` : STATE_LABEL[s]}</option>)}</select></label>
  );
}

// ───────────────────────── Liste détaillée ─────────────────────────
function TaskList({ p, tasks, set, onOpen, today }: { p: PlanningModel; tasks: PlanTask[]; set: (fn: (p: PlanningModel) => PlanningModel) => void; onOpen: (id: string) => void; today: string }) {
  const [sort, setSort] = useState<"end" | "start" | "priority" | "state" | "owner">("end");
  const order: Record<ShownState, number> = { bloque: 0, retard: 1, "en-cours": 2, "a-faire": 3, termine: 4 };
  const sorted = [...tasks].sort((a, b) => sort === "priority" ? PRIORITY[a.priority].rank - PRIORITY[b.priority].rank || a.end.localeCompare(b.end) : sort === "state" ? order[shownState(a, today)] - order[shownState(b, today)] || a.end.localeCompare(b.end) : sort === "owner" ? (a.owner ?? "~").localeCompare(b.owner ?? "~", "fr") : sort === "start" ? a.start.localeCompare(b.start) : a.end.localeCompare(b.end));
  const th = "whitespace-nowrap border-b border-ink-900/10 px-3 py-3 text-left text-xs font-medium text-ink-700";
  return (
    <div className="mt-3 overflow-hidden rounded-3xl bg-white shadow-card ring-1 ring-ink-900/8" data-task-list>
      <div className="flex items-center gap-2 border-b border-ink-900/8 px-3 py-2 text-xs"><span className="font-medium text-ink-500">Trier par</span>
        <Sel label="Tri" value={sort} onChange={(v) => setSort(v as typeof sort)} options={[["end", "Échéance"], ["start", "Début"], ["priority", "Priorité"], ["state", "État"], ["owner", "Responsable"]]} /></div>
      {/* téléphone : une carte par tâche, toutes les informations du tableau, sans défilement horizontal */}
      <ul className="divide-y divide-ink-900/8 md:hidden" data-task-cards>{sorted.map((t) => { const st = shownState(t, today), c = STATE_COLOR[st], pr = progressOf(t), pole = t.pole ? p.poles?.find((x) => x.id === t.pole)?.name ?? t.pole : null; return (
        <li key={t.id} className="grid gap-2 px-4 py-3" data-card={t.id}>
          <div className="flex items-center justify-between gap-2"><StateSelect t={t} st={st} set={set} /><span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: t.priority === "critique" ? "#a12a21" : t.priority === "haute" ? "#8a5a12" : "#55655e" }}><Flag className="size-4" />{PRIORITY[t.priority].label}</span></div>
          <button type="button" onClick={() => onOpen(t.id)} className="grid gap-1 text-left" aria-label={`Ouvrir la tâche ${t.title || "sans titre"}`}>
            <span className="font-medium leading-snug text-ink-900">{t.milestone && <Diamond className="mr-1 inline size-4 text-ink-500" />}{t.title || "Sans titre"}</span>
            {t.state === "bloque" && <span className="text-xs font-medium" style={{ color: STATE_COLOR.bloque.text }}><Ban className="mr-1 inline size-4" />{t.blockedReason || "Motif à indiquer"}</span>}
            <span className="text-xs text-ink-600">{[pole, t.group, t.owner].filter(Boolean).join(" · ") || "Sans pôle ni responsable"}</span>
            <span className="text-xs tabular-nums text-ink-600">{fmt(t.start)} → <span className={st === "retard" ? "font-medium" : ""} style={st === "retard" ? { color: c.text } : undefined}>{fmt(t.end, { day: "numeric", month: "short", year: "numeric" })}</span> · {duration(t)} j{t.subtasks.length ? ` · ${t.subtasks.filter((x) => x.done).length}/${t.subtasks.length} sous-tâches` : ""}</span>
            <span className="flex items-center gap-2"><span className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-100"><span className="block h-full rounded-full" style={{ width: `${pr}%`, background: c.bar }} /></span><span className="w-11 shrink-0 text-right text-xs tabular-nums text-ink-600">{pr} %</span></span>
          </button>
        </li>); })}</ul>
      <div className="hidden overflow-x-auto md:block"><table className="w-full min-w-[56rem] border-separate border-spacing-0 text-sm">
        <thead><tr className="bg-[#F1EFE7]"><th className={th}>État</th><th className={clsx(th, "min-w-[16rem]")}>Tâche</th><th className={th}>Pôle / groupe</th><th className={th}>Responsable</th><th className={th}>Priorité</th><th className={th}>Début</th><th className={th}>Échéance</th><th className={clsx(th, "text-right")}>Durée</th><th className={clsx(th, "w-40")}>Avancement</th></tr></thead>
        <tbody>{sorted.map((t) => { const st = shownState(t, today), c = STATE_COLOR[st], pr = progressOf(t); return (
          <tr key={t.id} onClick={() => onOpen(t.id)} className="cursor-pointer hover:bg-ink-50" data-row={t.id}>
            <td className="border-b border-ink-50 px-3 py-2" onClick={(e) => e.stopPropagation()}>
              <StateSelect t={t} st={st} set={set} /></td>
            <td className="border-b border-ink-50 px-3 py-2"><p className="font-medium">{t.milestone && <Diamond className="mr-1 inline size-4 text-ink-500" />}{t.title || "Sans titre"}</p>{t.state === "bloque" && <p className="text-xs font-medium" style={{ color: STATE_COLOR.bloque.text }} data-blocked-reason><Ban className="mr-1 inline size-4" />{t.blockedReason || "Motif à indiquer"}</p>}{(t.subtasks.length > 0 || t.deps.length > 0) && <p className="text-xs text-ink-500">{t.subtasks.length ? `${t.subtasks.filter((s) => s.done).length}/${t.subtasks.length} sous-tâches` : ""}{t.subtasks.length && t.deps.length ? " · " : ""}{t.deps.length ? `dépend de ${t.deps.length} tâche(s)` : ""}</p>}</td>
            <td className="border-b border-ink-50 px-3 py-2 text-ink-600">{t.pole && <span className="block text-xs font-medium text-ink-800" data-pole-cell>{p.poles?.find((x) => x.id === t.pole)?.name ?? t.pole}</span>}{t.group ?? (t.pole ? "" : "—")}</td>
            <td className="border-b border-ink-50 px-3 py-2">{t.owner ? <span className="inline-flex items-center gap-2"><span className="grid size-6 place-items-center rounded-full bg-pine-700 text-[10px] font-medium text-white">{initials(t.owner)}</span>{t.owner}</span> : <span className="text-ink-400">—</span>}</td>
            <td className="border-b border-ink-50 px-3 py-2"><span className="inline-flex items-center gap-1 text-xs font-medium" style={{ color: t.priority === "critique" ? "#a12a21" : t.priority === "haute" ? "#8a5a12" : "#55655e" }}><Flag className="size-4" />{PRIORITY[t.priority].label}</span></td>
            <td className="border-b border-ink-50 px-3 py-2 tabular-nums">{fmt(t.start)}</td>
            <td className={clsx("border-b border-ink-50 px-3 py-2 tabular-nums", st === "retard" && "font-medium")} style={st === "retard" ? { color: c.text } : undefined}>{fmt(t.end, { day: "numeric", month: "short", year: "numeric" })}</td>
            <td className="border-b border-ink-50 px-3 py-2 text-right tabular-nums">{duration(t)} j</td>
            <td className="border-b border-ink-50 px-3 py-2"><div className="flex items-center gap-2"><div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink-100"><div className="h-full rounded-full" style={{ width: `${pr}%`, background: c.bar }} /></div><span className="w-9 text-right text-xs tabular-nums text-ink-600">{pr} %</span>{coherence(t) && <span title={coherence(t)!.message} aria-label={coherence(t)!.message} data-incoherent><CircleAlert className="size-4 text-warn" /></span>}</div></td>
          </tr>); })}</tbody>
      </table></div>
      {!sorted.length && <p className="p-6 text-center text-sm text-ink-500">Aucune tâche ne correspond aux filtres.</p>}
    </div>
  );
}

// ───────────────────────── Détail d'une tâche ─────────────────────────
function TaskDrawer({ t, p, set, owners, onClose, today, eventDate }: { t: PlanTask; p: PlanningModel; set: (fn: (p: PlanningModel) => PlanningModel) => void; owners: string[]; onClose: () => void; today: string; eventDate: string }) {
  const { shown, close } = useAnimatedClose(onClose);
  const swipe = useSwipeClose(close), focusRef = useDialogFocus(), panelRef = useMergedRef(swipe, focusRef);
  const [sub, setSub] = useState(""); const [newGroup, setNewGroup] = useState(""); const [blocking, setBlocking] = useState<string | null>(null); const st = shownState(t, today), c = STATE_COLOR[st], pr = progressOf(t);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [close]);
  const upd = (patch: Partial<PlanTask>) => set((x) => patchTask(x, t.id, patch));
  const pole = p.poles?.find((x) => x.id === t.pole);
  const candidates = p.tasks.filter((x) => x.id !== t.id && !t.deps.includes(x.id) && !wouldCycle(p, t.id, x.id));
  const deps = t.deps.map((d) => p.tasks.find((x) => x.id === d)).filter((x): x is PlanTask => !!x), late = deps.filter((d) => toDay(t.start) <= toDay(d.end));
  const dependents = p.tasks.filter((x) => x.deps.includes(t.id));
  const inp = "h-10 w-full min-w-0 rounded-lg border border-ink-200 bg-white px-3 text-sm";
  const lab = "grid min-w-0 gap-1 text-xs font-medium text-ink-600";
  return (
    <div className="fixed inset-0 z-[90] flex justify-end" onClick={close} data-drawer>
        <div aria-hidden="true" data-scrim className={`absolute inset-0 bg-ink-950/30 ${scrimCls(shown)}`} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-label={`Tâche : ${t.title}`} onClick={(e) => e.stopPropagation()} className={`relative flex h-full w-full max-w-[30rem] flex-col bg-white shadow-lift sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-3xl ${drawerCls(shown)}`}>
        <div className="flex items-start gap-2 border-b border-ink-900/8 p-4">
          <div className="min-w-0 flex-1"><p className="flex items-center gap-2 text-xs font-medium" style={{ color: c.text }}><StateIcon s={st} />{STATE_LABEL[st]} · {pr} %</p>
            <input aria-label="Titre de la tâche" value={t.title} onChange={(e) => upd({ title: e.target.value })} className="mt-1 w-full rounded-lg border border-transparent px-1 text-xl font-medium outline-none hover:border-ink-200 focus:border-pine-600" autoFocus={t.title === "Nouvelle tâche"} onFocus={(e) => t.title === "Nouvelle tâche" && e.target.select()} data-field="titre" /></div>
          <button type="button" aria-label="Fermer" onClick={close} className="grid size-9 place-items-center rounded-lg hover:bg-ink-100"><X className="size-4" /></button>
        </div>
        <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] content-start gap-4 overflow-y-auto overflow-x-hidden p-4">
          <div role="group" aria-label="État" className="grid grid-cols-2 gap-1 rounded-xl bg-ink-100 p-1 text-sm font-medium min-[420px]:grid-cols-4">{TASK_STATES.map((s) => <button key={s} type="button" aria-pressed={t.state === s || (s === "bloque" && blocking !== null)} onClick={() => { if (s === "bloque") { if (t.state !== "bloque") setBlocking(""); return; } setBlocking(null); set((x) => setState(x, t.id, s)); }} className={clsx("inline-flex items-center justify-center gap-1 rounded-lg py-2", t.state === s || (s === "bloque" && blocking !== null) ? "bg-white shadow-sm" : "text-ink-500")} style={t.state === s ? { color: STATE_COLOR[s].text } : undefined} data-state={s}><StateIcon s={s} />{STATE_LABEL[s]}</button>)}</div>
          {blocking !== null && t.state !== "bloque" && <form className="grid gap-2 rounded-xl p-3 ring-1" style={{ background: STATE_COLOR.bloque.soft }} onSubmit={(e) => { e.preventDefault(); if (!blocking.trim()) return; set((x) => setState(x, t.id, "bloque", blocking)); setBlocking(null); }} data-block-form>
            <label className="grid gap-1 text-xs font-medium" style={{ color: STATE_COLOR.bloque.text }}>Motif du blocage (obligatoire)<textarea autoFocus rows={2} value={blocking} onChange={(e) => setBlocking(e.target.value)} placeholder="Ex. en attente de l'accord de la mairie" className="rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm font-normal text-ink-900" data-field="motif" /></label>
            <div className="flex gap-2"><button disabled={!blocking.trim()} className="inline-flex h-9 items-center gap-2 rounded-lg px-4 text-sm font-medium text-white disabled:opacity-40" style={{ background: STATE_COLOR.bloque.bar }} data-action="bloquer"><Ban className="size-4" />Bloquer la tâche</button><button type="button" onClick={() => setBlocking(null)} className="h-9 rounded-lg px-3 text-sm font-medium hover:bg-black/5">Annuler</button></div>
          </form>}
          {t.state === "bloque" && <label className="grid gap-1 rounded-xl p-3 text-xs font-medium" style={{ background: STATE_COLOR.bloque.soft, color: STATE_COLOR.bloque.text }}>Motif du blocage (obligatoire)
            <textarea rows={2} defaultValue={t.blockedReason ?? ""} onChange={(e) => { if (e.target.value.trim()) upd({ blockedReason: e.target.value }); }} className={clsx("rounded-lg border bg-white px-3 py-2 text-sm font-normal text-ink-900", t.blockedReason?.trim() ? "border-ink-200" : "border-danger")} data-field="motif-edit" />
            {!t.blockedReason?.trim() && <span className="text-danger">Indiquez pourquoi la tâche est bloquée.</span>}</label>}
          {coherence(t) && <div className="flex flex-wrap items-center gap-2 rounded-lg bg-warn/10 px-3 py-2 text-sm" data-coherence-hint><CircleAlert className="size-4 text-warn" /><span className="min-w-0 flex-1">{coherence(t)!.message}.</span><button type="button" onClick={() => set((x) => applyCoherenceFix(x, t.id))} className="rounded-md bg-white px-3 py-1 text-xs font-medium ring-1 ring-ink-900/8 hover:bg-ink-50" data-action="corriger-coherence">{coherence(t)!.action}</button></div>}
          {isRaceDayTask(t) && /^\d{4}-\d{2}-\d{2}$/.test(eventDate) && t.end !== eventDate && <div className="flex flex-wrap items-center gap-2 rounded-lg bg-pine-50 px-3 py-2 text-sm" data-raceday-hint><Flag className="size-4 text-pine-700" /><span className="min-w-0 flex-1">Tâche « Jour J » prévue le {fmt(t.end, { day: "numeric", month: "long" })}, l&apos;épreuve a lieu le {fmt(eventDate, { day: "numeric", month: "long" })}.</span><button type="button" onClick={() => set((x) => alignToRaceDay(x, [t.id], eventDate))} className="rounded-md bg-white px-3 py-1 text-xs font-medium ring-1 ring-ink-900/8" data-action="aligner-tache">Aligner</button></div>}
          {st === "retard" && <p className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm" style={{ background: c.soft, color: c.text }}><CircleAlert className="size-4" />Échéance dépassée de {toDay(today) - toDay(t.end)} jour(s).</p>}
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
            <label className={lab}>Début<input type="date" value={t.start} onChange={(e) => e.target.value && set((x) => resizeTask(x, t.id, "start", e.target.value))} className={inp} disabled={t.milestone} data-field="debut" /></label>
            <label className={lab}>Échéance<input type="date" value={t.end} onChange={(e) => e.target.value && set((x) => (t.milestone ? shiftTask(x, t.id, toDay(e.target.value) - toDay(t.end)) : resizeTask(x, t.id, "end", e.target.value)))} className={inp} data-field="echeance" /></label>
            <p className="col-span-2 -mt-1 flex items-center gap-2 text-xs text-ink-500"><Clock className="size-4" />{t.milestone ? "Jalon (un jour)" : `Durée : ${duration(t)} jour(s)`} · <label className="inline-flex items-center gap-1"><input type="checkbox" checked={!!t.milestone} onChange={(e) => upd({ milestone: e.target.checked })} className="size-3.5 accent-[var(--color-pine-600)]" />jalon</label></p>
            <label className={lab}>Priorité<select value={t.priority} onChange={(e) => upd({ priority: e.target.value as Priority })} className={inp} data-field="priorite">{(Object.keys(PRIORITY) as Priority[]).map((k) => <option key={k} value={k}>{PRIORITY[k].label}</option>)}</select></label>
            <label className={lab}><span className="inline-flex items-center gap-1"><User className="size-4" />Responsable</span><input list="owners" value={t.owner ?? ""} onChange={(e) => upd({ owner: e.target.value || undefined })} onBlur={(e) => { const c = e.target.value.replace(/\s+/g, " ").trim(); if (c !== (t.owner ?? "")) upd({ owner: c || undefined }); }} placeholder="Nom" className={inp} data-field="responsable" /><datalist id="owners">{[...new Set([...peopleOfPole(pole), ...owners])].map((o) => <option key={o} value={o} />)}</datalist></label>
            <label className={clsx(lab, "col-span-2")}>Pôle<select value={t.pole ?? ""} onChange={(e) => upd({ pole: e.target.value || undefined })} className={inp} data-field="pole"><option value="">Aucun pôle</option>{(p.poles ?? []).map((x, i) => <option key={x.id} value={x.id}>{i + 1}. {x.name}</option>)}</select>
              {pole?.lead && t.owner !== pole.lead && <button type="button" onClick={() => upd({ owner: pole.lead })} className="justify-self-start text-xs font-medium text-pine-700 underline" data-action="owner-from-pole">Confier au responsable du pôle : {pole.lead}</button>}</label>
            <label className={clsx(lab, "col-span-2")}>Groupe
              <div className="flex gap-2"><select value={t.group ?? ""} onChange={(e) => { const v = e.target.value; const pl = v.startsWith("pole:") ? p.poles?.find((x) => x.id === v.slice(5)) : undefined; if (pl) set((x) => patchTask(addGroup(x, pl.name), t.id, { group: pl.name, pole: pl.id })); else upd({ group: v || undefined }); }} className={inp} data-field="groupe"><option value="">Sans groupe</option><optgroup label="Groupes">{p.groups.map((g) => <option key={g} value={g}>{g}</option>)}</optgroup>{(p.poles ?? []).some((x) => !p.groups.includes(x.name)) && <optgroup label="Pôles (crée le groupe)">{(p.poles ?? []).filter((x) => !p.groups.includes(x.name)).map((x) => <option key={x.id} value={`pole:${x.id}`}>{x.name}</option>)}</optgroup>}</select>
                <input value={newGroup} onChange={(e) => setNewGroup(e.target.value)} placeholder="Nouveau groupe" aria-label="Nouveau groupe" className={clsx(inp, "max-w-[8rem]")} /><button type="button" disabled={!newGroup.trim()} onClick={() => { const g = newGroup.trim(); set((x) => patchTask(addGroup(x, g), t.id, { group: g })); setNewGroup(""); }} className="grid size-10 shrink-0 place-items-center rounded-lg bg-ink-100 disabled:opacity-40" aria-label="Créer le groupe"><Plus className="size-4" /></button></div></label>
          </div>
          <Comments t={t} set={set} people={owners} />

          <section aria-label="Sous-tâches">
            <div className="mb-2 flex items-center justify-between"><p className="text-xs font-medium text-ink-600">Sous-tâches {t.subtasks.length ? `· ${t.subtasks.filter((s) => s.done).length}/${t.subtasks.length}` : ""}</p>{!t.subtasks.length && <span className="text-xs text-ink-400">sinon, avancement manuel ci-dessous</span>}</div>
            {!t.subtasks.length && <label className="mb-2 flex items-center gap-2 text-xs text-ink-600">Avancement<input type="range" min={0} max={100} step={5} value={pr} disabled={t.state === "termine"} onChange={(e) => upd({ progress: +e.target.value })} className="flex-1 accent-[var(--color-pine-600)]" aria-label="Avancement" data-field="avancement" /><b className="w-9 text-right tabular-nums">{pr} %</b></label>}
            <ul className="grid gap-1" data-subtasks>{t.subtasks.map((s) => <li key={s.id} className="group/sub flex items-center gap-2 rounded-lg px-1 hover:bg-ink-50">
              <input type="checkbox" checked={s.done} onChange={(e) => set((x) => patchSubtask(x, t.id, s.id, { done: e.target.checked }))} className="size-4 accent-[var(--color-pine-600)]" aria-label={`Terminer : ${s.label}`} />
              <input value={s.label} onChange={(e) => set((x) => patchSubtask(x, t.id, s.id, { label: e.target.value }))} aria-label="Sous-tâche" className={clsx("h-8 min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 text-sm outline-none focus:border-ink-200", s.done && "text-ink-400 line-through")} />
              <button type="button" aria-label={`Supprimer ${s.label}`} onClick={() => set((x) => removeSubtask(x, t.id, s.id))} className="grid size-7 place-items-center rounded text-ink-400 opacity-0 hover:text-danger group-hover/sub:opacity-100 focus:opacity-100"><Trash2 className="size-4" /></button></li>)}</ul>
            <form onSubmit={(e) => { e.preventDefault(); if (!sub.trim()) return; set((x) => addSubtask(x, t.id, sub.trim())); setSub(""); }} className="mt-1 flex gap-2"><input value={sub} onChange={(e) => setSub(e.target.value)} placeholder="Ajouter une sous-tâche…" aria-label="Nouvelle sous-tâche" className="h-9 min-w-0 flex-1 rounded-lg border border-ink-200 px-3 text-sm" data-field="nouvelle-sous-tache" /><button className="inline-flex h-9 items-center gap-1 rounded-lg bg-ink-100 px-3 text-sm font-medium hover:bg-ink-200"><Plus className="size-4" />Ajouter</button></form>
          </section>

          <section aria-label="Dépendances">
            <p className="mb-2 flex items-center gap-2 text-xs font-medium text-ink-600"><Link2 className="size-4" />Commence après la fin de</p>
            <ul className="grid gap-1" data-deps>{deps.map((d) => <li key={d.id} className={clsx("flex items-center gap-2 rounded-lg px-2 py-2 text-sm ring-1", late.includes(d) ? "bg-danger/5 ring-danger/30" : "ring-ink-900/8")}><StateIcon s={shownState(d, today)} /><span className="min-w-0 flex-1 truncate">{d.title}</span><span className="text-xs tabular-nums text-ink-500">fin {fmt(d.end)}</span><button type="button" aria-label={`Retirer la dépendance ${d.title}`} onClick={() => set((x) => removeDep(x, t.id, d.id))} className="grid size-7 place-items-center rounded text-ink-400 hover:text-danger"><X className="size-4" /></button></li>)}</ul>
            {late.length > 0 && <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-danger">Cette tâche commence avant la fin de {late.length} tâche(s) préalable(s).<button type="button" className="font-medium underline" onClick={() => { const min = Math.max(...late.map((d) => toDay(d.end))) + 1; set((x) => shiftTask(x, t.id, min - toDay(t.start))); }}>La décaler</button></p>}
            {candidates.length > 0 && <select value="" onChange={(e) => e.target.value && set((x) => addDep(x, t.id, e.target.value))} className={clsx(inp, "mt-2")} aria-label="Ajouter une dépendance" data-field="dependance"><option value="">Ajouter une tâche préalable…</option>{candidates.map((x) => <option key={x.id} value={x.id}>{x.title} (fin {fmt(x.end)})</option>)}</select>}
            {dependents.length > 0 && <p className="mt-2 text-xs text-ink-500">Bloque : {dependents.map((x) => x.title).join(", ")}.</p>}
            {depIssues(p).filter((i) => (i.task === t.id || i.dep === t.id) && i.kind !== "chevauchement").map((i, k) => <p key={k} className="mt-2 text-xs" style={{ color: i.severity === "impossible" ? "#a12a21" : "#8a4b00" }} data-dep-issue-hint>{i.message}.</p>)}
            {suggestDeps(p).filter((x) => x.task === t.id).map((x) => <p key={x.dep} className="mt-2 flex flex-wrap items-center gap-2 text-xs text-ink-600" data-dep-suggestion-hint>Proposée : après « {p.tasks.find((y) => y.id === x.dep)?.title} » ({x.reason}).<button type="button" onClick={() => set((y) => addDep(y, t.id, x.dep))} className="font-medium text-pine-700 underline">Ajouter</button></p>)}
          </section>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-ink-900/8 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={() => set((x) => duplicateTask(x, t.id))} className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium ring-1 ring-ink-900/8 hover:bg-ink-50"><Copy className="size-4" />Dupliquer</button>
          <button type="button" onClick={() => { let before: PlanningModel | null = null; set((x) => { before = x; return removeTask(x, t.id); }); close(); undoable(`Tâche « ${t.title} » supprimée.`, () => { if (before) { const b = before; set(() => b); } }); }} className="inline-flex h-9 items-center gap-2 rounded-lg px-3 text-sm font-medium text-danger ring-1 ring-danger/30 hover:bg-danger/5" data-action="supprimer-tache"><Trash2 className="size-4" />Supprimer</button>
          <button type="button" onClick={close} className="ml-auto inline-flex h-9 items-center gap-2 rounded-lg bg-pine-700 hover:bg-pine-800 px-4 text-sm font-medium text-white"><Check className="size-4" />Terminé</button>
        </div>
      </div>
    </div>
  );
}

// ───────────────────────── Fil de commentaires ─────────────────────────
const fmtDate = (d?: string) => (!d ? "date inconnue" : d.length > 10 ? new Date(d).toLocaleString("fr-FR", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : fmt(d, { day: "numeric", month: "short", year: "numeric" }));
function Comments({ t, set, people }: { t: PlanTask; set: (fn: (p: PlanningModel) => PlanningModel) => void; people: string[] }) {
  const [text, setText] = useState(""); const [author, setAuthor] = useState(() => (typeof window !== "undefined" ? localStorage.getItem("crete:planning-author") ?? "" : ""));
  const [editing, setEditing] = useState<string | null>(null), [flash, fire] = useFlash(), ok = flash && !text;
  const list = t.comments ?? [];
  return (
    <section aria-label="Commentaires" data-comments>
      <p className="mb-2 flex items-center gap-2 text-xs font-medium text-ink-600"><MessageSquare className="size-4" />Commentaires {list.length ? `· ${list.length}` : ""}</p>
      <ol className="grid gap-2">{list.map((c) => { const ini = !c.author ? commentInitials(c) : null, who = ini ? resolveInitials(ini, people) : null; return (
        <li key={c.id} className="rounded-xl bg-ink-50 px-3 py-2 text-sm" data-comment={c.id}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-500">
            <span className="grid size-6 place-items-center rounded-full bg-pine-700 text-[10px] font-medium text-white">{c.author ? initials(c.author) : ini ?? "?"}</span>
            <b className="text-ink-800">{c.author ?? (ini ? `${ini} (identité non vérifiée)` : "Auteur inconnu")}</b><span>{fmtDate(c.date)}</span>{c.migrated && <span className="rounded bg-white px-2 text-xs font-medium">ancienne description</span>}
            <span className="ml-auto flex gap-1"><button type="button" onClick={() => setEditing(editing === c.id ? null : c.id)} className="font-medium hover:text-ink-900">{editing === c.id ? "Fermer" : "Modifier"}</button>·<button type="button" onClick={async () => (await ask("Supprimer ce commentaire ?", { confirm: "Supprimer", danger: true })) && set((x) => removeComment(x, t.id, c.id))} className="font-medium hover:text-danger">Supprimer</button></span>
          </div>
          {editing === c.id ? <textarea defaultValue={c.text} rows={3} onChange={(e) => e.target.value.trim() && set((x) => patchComment(x, t.id, c.id, { text: e.target.value }))} className="mt-1 w-full rounded-lg border border-ink-200 bg-white px-2 py-2 text-sm" aria-label="Texte du commentaire" />
            : <p className="mt-1 whitespace-pre-wrap break-words text-ink-900">{c.text}</p>}
          {ini && who && <button type="button" onClick={() => set((x) => patchComment(x, t.id, c.id, { author: who, initials: ini }))} className="mt-1 text-xs font-medium text-pine-700 underline" data-action="attribuer-initiales">« {ini} » = {who} (seule personne connue avec ces initiales) : attribuer</button>}
          {ini && !who && <p className="mt-1 text-xs text-ink-500">Initiales « {ini} » : aucune ou plusieurs personnes correspondent, l&apos;auteur n&apos;est pas attribué.</p>}
        </li>); })}</ol>
      {!list.length && <p className="text-xs text-ink-500">Aucun commentaire.</p>}
      <form className="mt-2 grid gap-2" onSubmit={(e) => { e.preventDefault(); if (!text.trim()) return; set((x) => addComment(x, t.id, { text, author })); setText(""); fire(); if (author.trim()) localStorage.setItem("crete:planning-author", author.trim()); }}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} placeholder="Ajouter un commentaire…" aria-label="Nouveau commentaire" className="rounded-lg border border-ink-200 px-3 py-2 text-sm" data-field="commentaire" />
        <div className="flex gap-2"><input list="owners" value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Votre nom (facultatif)" aria-label="Auteur du commentaire" className="h-9 min-w-0 flex-1 rounded-lg border border-ink-200 px-3 text-sm" data-field="auteur" />
          <button disabled={!text.trim()} className={clsx("press inline-flex h-9 items-center gap-2 rounded-lg bg-pine-700 hover:bg-pine-800 active:bg-pine-900 px-3 text-sm font-medium text-white", ok ? "" : "disabled:opacity-40")} data-action="commenter"><DoneLabel icon={<Send className="size-4" />} done="Publié" ok={ok}>Publier</DoneLabel></button></div>
      </form>
    </section>
  );
}

// ───────────────────────── Résumé (tuile Organisation Trail) ─────────────────────────
export function PlanningSummary({ ev, href }: { ev: EventModel; href: string }) {
  const p = planningOf(ev), today = todayISO(), dc = detailedCounts(p, today), prog = overallProgress(p), next = upcoming(p, today, 3), late = p.tasks.filter((t) => shownState(t, today) === "retard").slice(0, 3);
  return (
    <div className="rounded-2xl bg-white p-5 text-ink-950 shadow-card" data-planning-summary>
      <div className="flex flex-wrap items-center justify-between gap-4"><div className="min-w-0"><p className="eyebrow">Page dédiée</p><h3 className="mt-1 text-xl font-semibold">Diagramme de Gantt</h3>
        <p className="mt-1 max-w-xl text-sm text-ink-600">Tâches, échéances, dépendances, responsables et avancement.{normalizePlanning(ev.planning) ? "" : " Le planning de départ reprend l'échéancier de la préparation."}</p></div>
        <Link href={href} className="inline-flex h-12 items-center gap-2 rounded-xl bg-pine-700 px-5 font-medium text-white hover:bg-pine-800 active:bg-pine-900" data-action="ouvrir-planning"><GanttChart className="size-4" />Ouvrir le planning</Link></div>
      <div className="mt-4"><div className="flex items-baseline justify-between text-sm"><span className="text-ink-600">Avancement global</span><b className="font-display text-xl">{prog} %</b></div><div className="mt-1 h-2 overflow-hidden rounded-full bg-ink-900/[0.05]"><div className="h-full rounded-full bg-pine-600" style={{ width: `${prog}%` }} /></div></div>
      <ul className="mt-3 flex flex-wrap gap-2 text-xs font-medium">{TASK_STATES.map((s) => <li key={s} className="inline-flex items-center gap-1 rounded-lg bg-ink-900/[0.05] px-3 py-1"><StateIcon s={s} className="size-3" />{STATE_LABEL[s]} : {dc.byState[s].n}{dc.byState[s].late ? ` (dont ${dc.byState[s].late} en retard)` : ""}</li>)}<li className="inline-flex items-center gap-1 rounded-lg bg-ink-900/[0.05] px-3 py-1"><Diamond className="size-4" />Jalons : {dc.milestones.total}</li></ul>
      {late.length > 0 && <p className="mt-3 rounded-xl bg-danger/10 text-[#8a261f] px-3 py-2 text-sm"><CircleAlert className="mr-1 inline size-4" />En retard : {late.map((t) => t.title).join(" · ")}</p>}
      {next.length > 0 && <ul className="mt-3 grid gap-1 text-sm" aria-label="Prochaines échéances">{next.map((t) => <li key={t.id} className="flex items-center gap-2"><span className="w-16 shrink-0 tabular-nums text-ink-500">{fmt(t.end)}</span><span className="min-w-0 flex-1 truncate">{t.title}</span>{t.owner && <span className="text-xs text-ink-500">{t.owner}</span>}</li>)}</ul>}
    </div>
  );
}
