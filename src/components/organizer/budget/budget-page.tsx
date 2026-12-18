"use client";
import { undoable, ask } from "@/components/ui/feedback";
import { liftFollow } from "@/lib/drag-lift";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { ArrowLeft, FileText, ArrowDown, ArrowUp, Calculator, ChevronDown, Columns3, Copy, Download, FileJson, FileSpreadsheet, GripVertical, Info, ListChecks, Plus, Redo2, Search, SlidersHorizontal, Trash2, TriangleAlert, Undo2, Upload, Users, X, Check, CircleAlert, Wallet } from "lucide-react";
import { eventsRepo } from "@/lib/repo";
import { manageHref } from "@/lib/url";
import { download, safeName } from "@/lib/formats";
import type { EventModel } from "@/lib/events";
import {
  BUILTIN_COLUMNS, FLOW_LABEL, STATUS_LABEL, VAT_RATES, addCategory, addColumn, addLine, budgetContext, budgetCsv, budgetOf, budgetTotals, columnSum, defaultBudget, dropLine, duplicateLine,
  forecastLabel, kindOf, moveCategory, moveLine, normalizeBudget, patchLine, removeCategory, removeColumn, removeLine, renameCategory, renameColumn, synthesis, syncRegistrations, toggleBuiltin, treasury,
  type BudgetContext, type BudgetLine, type BudgetModel, type BuiltinColumn, type Flow, type LineStatus, type ResolvedLine,
} from "@/lib/budget";
import { budgetXlsx } from "@/lib/budget-xlsx";
import { applyImport, budgetBackup, readBackup, type ImportRow } from "@/lib/budget-import";
import { CompareChart, ShareChart, TimelineChart, STATUS, categoryColor, eur } from "./budget-charts";
import { LineDrawer, StorageNotice, SynthesisPanel, TreasuryPanel } from "./budget-panels";
import { ImportDialog } from "./budget-import-dialog";

type Save = (fn: (e: EventModel) => EventModel) => void;

/** Budget de l'événement + sauvegarde automatique ; le budget de départ est enregistré dès l'ouverture (identifiants stables). */
export function useBudget(ev: EventModel, save: Save) {
  // horodatages écrits par cette page : tout autre changement de `updatedAt` vient de l'extérieur (autre onglet, import par script)
  const own = useRef(new Set<number>());
  const stamp = (prev?: number) => { const ts = Math.max(Date.now(), (prev ?? 0) + 1); own.current.add(ts); return ts; };
  useEffect(() => { if (ev.budget && typeof (ev.budget as BudgetModel).updatedAt === "number") own.current.add((ev.budget as BudgetModel).updatedAt!); if (!normalizeBudget(ev.budget)) save((e) => (normalizeBudget(e.budget) ? e : { ...e, budget: { ...defaultBudget(e), updatedAt: stamp() } })); }, [ev.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const b = useMemo(() => budgetOf(ev), [ev]);
  // la modification s'applique toujours au budget enregistré le plus récent (jamais à un état React périmé)
  const set = useCallback((fn: (b: BudgetModel) => BudgetModel) => save((e) => { const cur = budgetOf(e); return { ...e, budget: { ...fn(cur), updatedAt: stamp(cur.updatedAt) } }; }), [save]); // eslint-disable-line react-hooks/exhaustive-deps
  const isOwn = useCallback((ts?: number) => ts == null || own.current.has(ts), []);
  const adopt = useCallback((ts?: number) => { if (ts != null) own.current.add(ts); }, []);
  return { b, set, isOwn, adopt };
}

const n = (s: string) => { const v = Number(s.replace(/\s/g, "").replace(",", ".")); return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0; };

export function BudgetPage({ id }: { id: string }) {
  const ev = eventsRepo.useAll().find((e) => e.id === id);
  if (!ev) return <div className="mx-auto max-w-xl px-4 py-24 text-center"><h1 className="page-title">Événement introuvable</h1><p className="mt-2 text-ink-600">Les événements sont enregistrés sur cet appareil.</p><Link href="/organisateurs" className="mt-6 inline-block font-medium text-pine-700 underline">Retour</Link></div>;
  return <BudgetWorkspace ev={ev} />;
}

function BudgetWorkspace({ ev }: { ev: EventModel }) {
  const save: Save = useCallback((fn) => { const cur = eventsRepo.get(ev.id) ?? ev; eventsRepo.upsert(fn(cur)); }, [ev]);
  const { b, set: rawSet, isOwn, adopt } = useBudget(ev, save);
  // historique : annuler / rétablir (Ctrl+Z / Ctrl+Y)
  const past = useRef<BudgetModel[]>([]), future = useRef<BudgetModel[]>([]); const [, bump] = useState(0);
  const bRef = useRef(b); bRef.current = b;
  const set = useCallback((fn: (b: BudgetModel) => BudgetModel) => { past.current = [...past.current.slice(-79), bRef.current]; future.current = []; rawSet(fn); bump((x) => x + 1); }, [rawSet]);
  const undo = useCallback(() => { const p = past.current.pop(); if (!p) return; future.current.push(bRef.current); rawSet(() => p); bump((x) => x + 1); }, [rawSet]);
  const redo = useCallback(() => { const f = future.current.pop(); if (!f) return; past.current.push(bRef.current); rawSet(() => f); bump((x) => x + 1); }, [rawSet]);
  const [notice, setNotice] = useState<{ text: string; tone?: "warn" } | null>(null);
  // modification extérieure : l'affichage suit le stockage, l'historique (devenu périmé) est vidé
  useEffect(() => { if (isOwn(b.updatedAt)) return; adopt(b.updatedAt); past.current = []; future.current = []; bump((x) => x + 1); setNotice({ text: "Le budget a été modifié hors de cette page (autre onglet, import ou script) : affichage mis à jour, historique d'annulation vidé.", tone: "warn" }); }, [b.updatedAt, isOwn, adopt]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (!(e.ctrlKey || e.metaKey)) return; const t = e.target as HTMLElement; if (t.tagName === "INPUT" && (t as HTMLInputElement).type === "text" && e.key === "z" && !e.shiftKey && (t as HTMLInputElement).value) return; if (e.key === "z" && !e.shiftKey) { e.preventDefault(); undo(); } else if (e.key === "y" || (e.key === "z" && e.shiftKey)) { e.preventDefault(); redo(); } }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [undo, redo]);

  const participants = budgetContext(ev).participants;
  const ctx = useMemo<BudgetContext>(() => ({ participants }), [participants]);
  const t = useMemo(() => budgetTotals(b, ctx), [b, ctx]);
  const syn = useMemo(() => synthesis(b, ctx), [b, ctx]);
  const tr = useMemo(() => treasury(b, ev.date, ctx), [b, ev.date, ctx]);
  const [detail, setDetail] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const jsonRef = useRef<HTMLInputElement>(null);
  const backup = () => download(`${safeName(ev.name)}-budget-sauvegarde.json`, budgetBackup(ev, b), "application/json");
  const exportXlsx = async () => { const blob = await budgetXlsx({ name: ev.name, date: ev.date, budget: b, ctx }); const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${safeName(ev.name)}-budget.xlsx`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
  const [pdfBusy, setPdfBusy] = useState(false);
  // document PDF (A4) : synthèse, détail des lignes, trésorerie ; bibliothèque chargée seulement à la demande
  const exportPdf = async () => {
    setPdfBusy(true);
    try { const [{ budgetPdf }, { saveBlob }] = await Promise.all([import("@/lib/budget-pdf"), import("@/lib/report-pdf")]); saveBlob(await budgetPdf({ event: { name: ev.name, date: ev.date, place: [ev.place, ev.region && `(${ev.region})`].filter(Boolean).join(" ") }, budget: b, ctx }), `${safeName(ev.name)}-budget.pdf`); }
    catch { setNotice({ text: "Le document PDF n'a pas pu être créé. Réessayez." }); }
    finally { setPdfBusy(false); }
  };
  const genRegistrations = () => {
    if (!ev.races.length) { setNotice({ text: "Aucune course sur la fiche événement : ajoutez des courses (participants et tarif d'inscription) pour générer les recettes.", tone: "warn" }); return; }
    const r = syncRegistrations(bRef.current, ev.races); set(() => r.budget);
    setNotice({ text: `Recettes d'inscription : ${r.created} ligne(s) créée(s), ${r.updated} mise(s) à jour${r.skipped.length ? ` · sans tarif ou sans participants : ${r.skipped.join(", ")} (à compléter sur la fiche événement)` : ""}. Ctrl+Z pour annuler.`, tone: r.skipped.length ? "warn" : undefined });
  };
  const restoreJson = async (f: File) => {
    try { const { budget, event } = readBackup(await f.text()); if (!(await ask(`Remplacer le budget actuel par la sauvegarde${event?.name ? ` « ${event.name} »` : ""} (${budget.lines.length} lignes) ? Vous pourrez annuler avec Ctrl+Z.`, { confirm: "Remplacer", danger: true }))) return; set(() => budget); setNotice({ text: "Sauvegarde restaurée. Ctrl+Z pour revenir au budget précédent." }); }
    catch (e) { setNotice({ text: (e as Error).message, tone: "warn" }); }
  };
  const onImport = (rows: ImportRow[], mode: "ajouter" | "remplacer") => { set((x) => applyImport(x, rows, mode)); setImportOpen(false); setNotice({ text: `${rows.filter((r) => r.include).length} ligne(s) importée(s)${mode === "remplacer" ? " en remplacement des lignes précédentes" : ""}. Ctrl+Z pour annuler.` }); };
  const detailLine = detail ? b.lines.find((l) => l.id === detail) : undefined;
  const [filter, setFilter] = useState<"tout" | Flow | "alertes">("tout");
  const [q, setQ] = useState("");
  const [colsOpen, setColsOpen] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  useEffect(() => { if (b.updatedAt) setSavedAt(b.updatedAt); }, [b.updatedAt]);

  return (
    <div className="mx-auto max-w-[96rem] px-3 py-5 sm:px-6" data-budget>
      <Link href={`${manageHref(ev.id)}#rubrique-budget`} className="inline-flex items-center gap-2 text-sm text-ink-500 hover:text-ink-900"><ArrowLeft className="size-4" />{ev.name} — organisation</Link>
      <header className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0"><p className="eyebrow">Organisation Trail · Budget</p><h1 className="page-title">Budget de l&apos;événement</h1>
          <p className="mt-1 text-sm text-ink-600">Prévisionnel et réel, dépenses et recettes : tout se calcule au fil de la saisie. Enregistrement automatique{savedAt ? <span className="text-ink-400"> · {new Date(savedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span> : null}.</p></div>
        <div className="flex flex-wrap gap-2">
          <IconBtn label="Annuler (Ctrl+Z)" onClick={undo} disabled={!past.current.length}><Undo2 className="size-4" /></IconBtn>
          <IconBtn label="Rétablir (Ctrl+Y)" onClick={redo} disabled={!future.current.length}><Redo2 className="size-4" /></IconBtn>
          <button type="button" onClick={genRegistrations} className="inline-flex h-10 items-center gap-2 rounded-lg bg-white px-4 text-sm font-medium ring-1 ring-ink-900/8 hover:bg-ink-50" data-action="generer-inscriptions" title="Une ligne par course dans « Inscriptions » : participants × tarif d'inscription"><Users className="size-4" />Inscriptions depuis les courses</button>
          <Menu label="Importer" icon={<Upload className="size-4" />} id="importer" items={[
            { label: "Budget Excel / CSV…", icon: <FileSpreadsheet className="size-4" />, onClick: () => setImportOpen(true), id: "import-tableur" },
            { label: "Restaurer une sauvegarde JSON…", icon: <FileJson className="size-4" />, onClick: () => jsonRef.current?.click(), id: "import-json" },
          ]} />
          <Menu label="Exporter" icon={<Download className="size-4" />} id="exporter" dark items={[
            { label: pdfBusy ? "Création du PDF…" : "Document PDF (A4)", icon: <FileText className="size-4" />, onClick: () => void exportPdf(), id: "budget-pdf" },
            { label: "Classeur Excel (.xlsx, formules)", icon: <FileSpreadsheet className="size-4" />, onClick: () => void exportXlsx(), id: "budget-xlsx" },
            { label: "Tableau CSV", icon: <Download className="size-4" />, onClick: () => download(`${safeName(ev.name)}-budget.csv`, budgetCsv(b, ctx), "text/csv;charset=utf-8"), id: "budget-csv" },
            { label: "Sauvegarde JSON", icon: <FileJson className="size-4" />, onClick: backup, id: "budget-json" },
          ]} />
          <input ref={jsonRef} type="file" accept=".json,application/json" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { const f = e.target.files?.[0]; if (f) void restoreJson(f); e.target.value = ""; }} data-json-file />
        </div>
      </header>
      <StorageNotice onBackup={backup} />
      {notice && <div role="status" className={clsx("mt-3 flex items-start gap-2 rounded-xl px-3 py-2 text-sm", notice.tone === "warn" ? "bg-warn/10" : "bg-pine-50 text-pine-900")} data-budget-notice><Info className="mt-1 size-4 shrink-0" aria-hidden="true" /><p className="min-w-0 flex-1">{notice.text}</p><button type="button" aria-label="Masquer le message" onClick={() => setNotice(null)} className="grid size-6 place-items-center rounded-lg hover:bg-black/5"><X className="size-4" /></button></div>}

      {/* Indicateurs clés */}
      <section aria-label="Indicateurs" className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-5" data-budget-kpis>
        <Kpi label="Dépenses" main={eur(t.depenses.forecast)} sub={`Réel ${eur(t.depenses.actual)}`} rate={t.depenses.rate} tone={t.depenses.actual > t.depenses.forecast ? "over" : "neutral"} />
        <Kpi label="Recettes" main={eur(t.recettes.forecast)} sub={`Réel ${eur(t.recettes.actual)}`} rate={t.recettes.rate} tone="neutral" />
        <Kpi label="Solde prévisionnel" main={eur(t.solde.forecast)} sub="recettes − dépenses prévues" tone={t.solde.forecast < 0 ? "over" : "ok"} icon />
        <Kpi label="Solde réel" main={eur(t.solde.actual)} sub="à ce jour" tone={t.solde.actual < 0 ? "over" : "ok"} icon />
        <button type="button" onClick={() => setFilter(filter === "alertes" ? "tout" : "alertes")} aria-pressed={filter === "alertes"} className={clsx("col-span-2 rounded-2xl p-4 text-left ring-1 transition-[color,background-color,border-color,opacity,transform] lg:col-span-1", t.alerts.length ? "bg-danger/5 ring-danger/30 hover:bg-danger/10" : "bg-white ring-ink-900/8")} data-budget-alerts>
          <p className="text-xs font-medium text-ink-500">Alertes</p>
          <p className="mt-1 flex items-center gap-2 font-display text-2xl font-medium">{t.alerts.length ? <TriangleAlert className="size-4" style={{ color: STATUS.over }} /> : <Check className="size-4" style={{ color: STATUS.ok }} />}{t.alerts.length}</p>
          <p className="text-xs text-ink-500">{t.alerts.length ? `${t.alerts.filter((a) => a.kind === "depassement").length} dépassement(s), ${t.alerts.filter((a) => a.kind === "manque").length} manque(s) · ${filter === "alertes" ? "voir tout" : "les afficher"}` : "aucun dépassement"}</p>
        </button>
      </section>
      {participants ? <p className="mt-2 text-xs text-ink-500">Pour {participants} participants prévus : dépenses de {eur(Math.round((t.depenses.forecast / participants) * 100) / 100)} par participant (prévisionnel){t.depenses.actual ? `, ${eur(Math.round((t.depenses.actual / participants) * 100) / 100)} en réel` : ""}.</p> : null}

      {/* Barre d'outils du tableau (collante tant que le tableau est à l'écran) */}
      <div>
      <div className="z-20 mt-5 flex flex-wrap sm:sticky sm:top-16 items-center gap-2 rounded-2xl bg-paper py-2">
        <div role="group" aria-label="Filtrer" className="flex rounded-lg bg-ink-100 p-1 text-sm font-medium">
          {([["tout", "Tout"], ["depense", "Dépenses"], ["recette", "Recettes"], ["alertes", `Alertes (${t.alerts.length})`]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={clsx("rounded-lg px-3 py-2 transition-[color,background-color,border-color,opacity,transform]", filter === k ? "bg-white text-ink-900 shadow-sm" : "text-ink-500 hover:text-ink-800")}>{l}</button>)}
        </div>
        <label className="flex h-9 min-w-[12rem] flex-1 items-center gap-2 rounded-lg bg-white px-3 ring-1 ring-ink-900/8 sm:max-w-xs"><Search className="size-4 text-ink-400" /><span className="sr-only">Rechercher un poste</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un poste, un fournisseur…" className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></label>
        <span className="flex-1" />
        <div className="relative">
          <button type="button" onClick={() => setColsOpen((v) => !v)} aria-expanded={colsOpen} className="inline-flex h-9 items-center gap-2 rounded-lg bg-white px-3 text-sm font-medium ring-1 ring-ink-900/8 hover:bg-ink-50" data-action="colonnes"><Columns3 className="size-4" />Colonnes</button>
          {colsOpen && <ColumnsMenu b={b} set={set} onClose={() => setColsOpen(false)} />}
        </div>
        <button type="button" onClick={() => set((x) => addCategory(x, "depense").budget)} className="inline-flex h-9 items-center gap-2 rounded-lg bg-white px-3 text-sm font-medium ring-1 ring-ink-900/8 hover:bg-ink-50" data-action="cat-depense"><Plus className="size-4" />Catégorie de dépenses</button>
        <button type="button" onClick={() => set((x) => addCategory(x, "recette").budget)} className="inline-flex h-9 items-center gap-2 rounded-lg bg-white px-3 text-sm font-medium ring-1 ring-ink-900/8 hover:bg-ink-50" data-action="cat-recette"><Plus className="size-4" />Catégorie de recettes</button>
      </div>

      <BudgetTable b={b} set={set} filter={filter} q={q} ctx={ctx} onDetail={setDetail} />
      </div>

      <div className="mt-6 grid min-w-0 grid-cols-1 gap-4 [&>*]:min-w-0">
        <SynthesisPanel s={syn} t={t} b={b} set={set} />
        <TreasuryPanel tr={tr} hasDate={!!ev.date} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2" data-budget-charts>
        <ShareChart b={b} ctx={ctx} />
        <CompareChart b={b} ctx={ctx} />
        <div className="lg:col-span-2"><TimelineChart b={b} ctx={ctx} /></div>
      </div>
      {/* hors du conteneur animé (transform) pour rester au-dessus de l'en-tête et de la barre de navigation */}
      {detailLine && createPortal(<LineDrawer b={b} line={detailLine} r={t.resolved.get(detailLine.id)!} set={set} ctx={ctx} onClose={() => setDetail(null)} />, document.body)}
      {importOpen && createPortal(<ImportDialog b={b} onApply={onImport} onClose={() => setImportOpen(false)} />, document.body)}
    </div>
  );
}

const IconBtn = ({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) => (
  <span className="group/tool relative"><button type="button" aria-label={label} onClick={onClick} disabled={disabled} className="grid size-10 place-items-center rounded-lg bg-white text-ink-700 ring-1 ring-ink-900/8 transition-[color,background-color,border-color,opacity,transform] hover:bg-ink-50 disabled:text-ink-300">{children}</button>
    <span role="tooltip" className="pointer-events-none absolute left-1/2 top-full z-40 mt-2 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink-950/90 px-2 py-1 text-xs font-medium text-white opacity-0 shadow transition-[color,background-color,border-color,opacity,transform] group-hover/tool:opacity-100 group-focus-within/tool:opacity-100">{label}</span></span>
);

function Menu({ label, icon, items, id, dark }: { label: string; icon: React.ReactNode; id: string; dark?: boolean; items: { label: string; icon: React.ReactNode; onClick: () => void; id: string }[] }) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const off = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false); }; document.addEventListener("pointerdown", off); document.addEventListener("keydown", off); return () => { document.removeEventListener("pointerdown", off); document.removeEventListener("keydown", off); }; }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={clsx("inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium", dark ? "bg-pine-700 text-white hover:bg-pine-800 active:bg-pine-900" : "bg-white ring-1 ring-ink-900/8 hover:bg-ink-50")} data-action={id}>{icon}{label}<ChevronDown className="size-4" /></button>
      {open && <div role="menu" className="absolute right-0 top-12 z-40 w-72 rounded-xl bg-[#ffffff] p-2 text-sm shadow-lift ring-1 ring-black/10">{items.map((it) => <button key={it.id} type="button" role="menuitem" onClick={() => { setOpen(false); it.onClick(); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-ink-50" data-action={it.id}>{it.icon}{it.label}</button>)}</div>}
    </div>
  );
}

function Kpi({ label, main, sub, rate, tone, icon }: { label: string; main: string; sub: string; rate?: number | null; tone: "over" | "ok" | "neutral"; icon?: boolean }) {
  const color = tone === "over" ? STATUS.over : tone === "ok" ? STATUS.ok : undefined;
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-ink-900/8" data-kpi={label}>
      <p className="text-xs font-medium text-ink-500">{label}</p>
      <p className="mt-1 flex items-center gap-2 font-display text-2xl font-medium tabular-nums text-ink-950">{icon && color && (tone === "over" ? <CircleAlert className="size-4" style={{ color }} /> : <Check className="size-4" style={{ color }} />)}{main}</p>
      <p className="text-xs text-ink-500">{sub}{tone === "over" && !icon ? " · dépassement" : ""}</p>
      {rate != null && <div className="mt-2"><div className="h-1.5 overflow-hidden rounded-full bg-ink-100" role="progressbar" aria-valuenow={Math.round(rate * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`${label} réalisées à ${Math.round(rate * 100)} %`}><div className="h-full rounded-full" style={{ width: `${Math.min(100, rate * 100)}%`, background: rate > 1.0001 && label === "Dépenses" ? STATUS.over : "#12624b" }} /></div><p className="mt-1 text-xs text-ink-500">{Math.round(rate * 100)} % réalisé</p></div>}
    </div>
  );
}

function ColumnsMenu({ b, set, onClose }: { b: BudgetModel; set: (fn: (b: BudgetModel) => BudgetModel) => void; onClose: () => void }) {
  const [name, setName] = useState(""); const [kind, setKind] = useState<"texte" | "nombre">("texte");
  return (
    <div role="dialog" aria-label="Colonnes du tableau" className="absolute right-0 top-11 z-30 w-[min(20rem,calc(100vw-1.5rem))] rounded-2xl bg-white p-3 text-sm shadow-lift ring-1 ring-black/10" data-columns-menu>
      <div className="mb-2 flex items-center justify-between"><p className="font-medium">Colonnes</p><button type="button" aria-label="Fermer" onClick={onClose} className="grid size-7 place-items-center rounded-lg hover:bg-ink-100"><X className="size-4" /></button></div>
      <p className="text-xs text-ink-500">Poste, Prévisionnel, Réel et Écart sont toujours affichés.</p>
      <ul className="mt-2 grid gap-1">{(Object.keys(BUILTIN_COLUMNS) as BuiltinColumn[]).map((k) => <li key={k}><label className="flex items-center gap-2 rounded-lg px-2 py-1 hover:bg-ink-50"><input type="checkbox" checked={!(b.hidden ?? []).includes(k)} onChange={() => set((x) => toggleBuiltin(x, k))} className="size-4 accent-[var(--color-pine-600)]" />{BUILTIN_COLUMNS[k]}</label></li>)}</ul>
      {b.columns.length > 0 && <><p className="mt-3 text-xs font-medium text-ink-400">Vos colonnes</p>
        <ul className="mt-1 grid gap-1">{b.columns.map((c) => <li key={c.id} className="flex items-center gap-2"><input aria-label="Nom de la colonne" value={c.name} onChange={(e) => set((x) => renameColumn(x, c.id, e.target.value))} className="h-8 min-w-0 flex-1 rounded-lg border border-ink-200 px-2" /><span className="text-xs text-ink-400">{c.kind}</span><button type="button" aria-label={`Supprimer la colonne ${c.name}`} onClick={() => set((x) => removeColumn(x, c.id))} className="grid size-8 place-items-center rounded-lg text-danger hover:bg-danger/10"><Trash2 className="size-4" /></button></li>)}</ul></>}
      <form className="mt-3 grid gap-2 border-t border-ink-900/8 pt-3" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; set((x) => addColumn(x, name.trim(), kind)); setName(""); }}>
        <p className="text-xs font-medium text-ink-400">Ajouter une colonne</p>
        <div className="flex gap-2"><input aria-label="Nom de la nouvelle colonne" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. Quantité, N° de facture" className="h-9 min-w-0 flex-1 rounded-lg border border-ink-200 px-2" />
          <select aria-label="Type de colonne" value={kind} onChange={(e) => setKind(e.target.value as "texte" | "nombre")} className="h-9 rounded-lg border border-ink-200 bg-white px-2"><option value="texte">Texte</option><option value="nombre">Nombre</option></select></div>
        <button className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-pine-600 font-medium text-white hover:bg-pine-700" data-action="ajouter-colonne"><Plus className="size-4" />Ajouter</button>
      </form>
    </div>
  );
}

// ───────────────────────── Tableau ─────────────────────────
const th = "sticky top-0 z-10 whitespace-nowrap border-b border-ink-900/10 bg-[#F1EFE7] px-2 py-3 text-left text-xs font-medium text-ink-700 first:rounded-tl-2xl last:rounded-tr-2xl";
const cellIn = "h-9 w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 text-sm outline-none transition-[color,background-color,border-color,opacity,transform] hover:border-ink-200 focus:border-pine-600 focus:bg-white focus:ring-2 focus:ring-pine-600/20";
const money = "text-right tabular-nums";

function BudgetTable({ b, set, filter, q, ctx, onDetail }: { b: BudgetModel; set: (fn: (b: BudgetModel) => BudgetModel) => void; filter: "tout" | Flow | "alertes"; q: string; ctx: BudgetContext; onDetail: (id: string) => void }) {
  const show = (k: BuiltinColumn) => !(b.hidden ?? []).includes(k);
  const pre = (["qty", "unitPrice"] as BuiltinColumn[]).filter(show), paid = show("paid");
  const cols = (["kind", "vat", "date", "status", "party", "note"] as BuiltinColumn[]).filter(show);
  const t = useMemo(() => budgetTotals(b, ctx), [b, ctx]), R = t.resolved;
  const [drag, setDrag] = useState<string | null>(null); const [over, setOver] = useState<string | null>(null);
  // glisser-déposer à la souris et au doigt depuis la poignée : la ligne survolée reçoit la ligne déplacée (même catégorie ou autre)
  const startDrag = (e: React.PointerEvent, id: string) => {
    e.preventDefault(); setDrag(id); let target: string | null = null;
    const lift = liftFollow(tableRef.current?.querySelector<HTMLElement>(`tr[data-line="${id}"]`) ?? null, e.clientY);
    const move = (ev: PointerEvent) => { lift.move(ev.clientY); const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("tr[data-line]"); target = el?.dataset.line ?? null; setOver(target);
      if (ev.clientY < 90) window.scrollBy(0, -12); else if (ev.clientY > window.innerHeight - 60) window.scrollBy(0, 12); };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); if (target && target !== id) { const t = target; lift.drop(`tr[data-line="${id}"]`, () => set((x) => dropLine(x, id, t))); } else lift.cancel(); setDrag(null); setOver(null); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  };
  const [focusId, setFocusId] = useState<string | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  useEffect(() => { if (!focusId) return; const el = tableRef.current?.querySelector<HTMLInputElement>(`[data-line="${focusId}"] [data-col="label"]`); el?.focus(); setFocusId(null); }, [focusId, b]);
  const match = (l: BudgetLine) => (filter === "alertes" ? !!R.get(l.id)?.alert : true) && (!q.trim() || `${l.label} ${l.party ?? ""} ${l.note ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  const flows: Flow[] = filter === "depense" ? ["depense"] : filter === "recette" ? ["recette"] : ["depense", "recette"];
  const nCols = 5 + pre.length + (paid ? 1 : 0) + cols.length + b.columns.length;
  const W: Record<BuiltinColumn, number> = { qty: 5, unitPrice: 7, paid: 6, kind: 7.5, vat: 6, date: 9.5, status: 8.5, party: 10, note: 12 };
  const minRem = 2 + 14 + 8 + 8 + 7 + [...pre, ...cols].reduce((s, k) => s + W[k], 0) + (paid ? W.paid : 0) + b.columns.length * 8 + 9;
  const after = cols.length + b.columns.length + 1; // colonnes après « Écart » / « % réglé »
  // Entrée : cellule de la même colonne, ligne suivante (comme un tableur)
  const onKey = (e: React.KeyboardEvent<HTMLTableElement>) => {
    const el = e.target as HTMLElement; if (e.key !== "Enter" || el.tagName !== "INPUT") return; e.preventDefault();
    const col = el.dataset.col, rows = [...(tableRef.current?.querySelectorAll<HTMLElement>("tr[data-line]") ?? [])], i = rows.findIndex((r) => r.contains(el));
    const next = rows[i + (e.shiftKey ? -1 : 1)]?.querySelector<HTMLElement>(`[data-col="${col}"]`); (next ?? el).focus(); if (next instanceof HTMLInputElement) next.select();
  };
  const delCategory = async (c: BudgetModel["categories"][number], cats: BudgetModel["categories"]) => { const others = cats.filter((x) => x.id !== c.id); const has = b.lines.some((l) => l.categoryId === c.id); if (!has) { set((x) => removeCategory(x, c.id)); return; } if (others.length && (await ask(`Supprimer « ${c.name} » ? Ses lignes seront déplacées dans « ${others[0].name} ».`, { confirm: "Supprimer", danger: true }))) set((x) => removeCategory(x, c.id, others[0].id)); else if (!others.length && (await ask(`Supprimer « ${c.name} » et ses lignes ?`, { confirm: "Supprimer", danger: true }))) set((x) => removeCategory(x, c.id)); };
  const addAfter = (catId: string, after?: string) => { let id = ""; set((x) => { const r = addLine(x, catId, after); id = r.id; return r.budget; }); setTimeout(() => setFocusId(id), 0); };

  const cardIn = "h-10 w-full min-w-0 rounded-lg border border-ink-200 bg-white px-2 text-sm";
  return (<>
    {/* téléphone : une carte par ligne (mêmes saisies et actions ; le reste dans « Détail ») au lieu d'un tableur à défiler */}
    <div className="mt-3 grid gap-4 md:hidden" data-budget-cards>
      {flows.map((flow) => { const tot = flow === "depense" ? t.depenses : t.recettes; const cats = b.categories.filter((c) => c.flow === flow); return (
        <section key={flow} className="overflow-hidden rounded-2xl bg-white shadow-card ring-1 ring-ink-900/8" data-flow-cards={flow}>
          <header className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 bg-ink-50 px-4 py-3"><h3 className="font-display text-lg font-medium">{FLOW_LABEL[flow].plural}</h3><p className="text-xs tabular-nums text-ink-600">Prévu <b className="text-ink-900">{eur(tot.forecast)}</b> · Réel <b className="text-ink-900">{eur(tot.actual)}</b></p></header>
          {cats.map((c, ci) => { const ct = t.categories.find((x) => x.category.id === c.id)!, lines = b.lines.filter((l) => l.categoryId === c.id && match(l)); if (filter === "alertes" && !lines.length) return null; return (
            <div key={c.id} className="border-t border-ink-900/8 px-3 pb-3 pt-2" data-category-card={c.id}>
              <div className="flex items-center gap-1"><i className="h-6 w-1.5 shrink-0 rounded-full" style={{ background: categoryColor(b, c.id) }} />
                <input aria-label="Nom de la catégorie" value={c.name} onChange={(e) => set((x) => renameCategory(x, c.id, e.target.value))} className={clsx(cellIn, "min-w-0 flex-1 font-medium")} />
                <Act label="Monter la catégorie" onClick={() => set((x) => moveCategory(x, c.id, -1))} disabled={ci === 0}><ArrowUp className="size-4" /></Act>
                <Act label="Descendre la catégorie" onClick={() => set((x) => moveCategory(x, c.id, 1))} disabled={ci === cats.length - 1}><ArrowDown className="size-4" /></Act>
                <Act label="Supprimer la catégorie" danger onClick={() => delCategory(c, cats)}><Trash2 className="size-4" /></Act></div>
              <p className="mb-2 ml-3 flex flex-wrap gap-x-2 text-xs tabular-nums text-ink-600">Prévu {eur(ct.forecast)} · Réel {eur(ct.actual)} · Écart <Diff v={ct.diff || null} flow={flow} alert={ct.alerts > 0} /></p>
              <ul className="grid gap-2">{lines.map((l, li) => { const r = R.get(l.id)!, alert = r.alert; return (
                <li key={l.id} className={clsx("grid gap-2 rounded-xl p-3 ring-1 ring-ink-900/8 [&_input]:h-10 [&_input]:rounded-lg [&_input]:border [&_input]:border-ink-200 [&_input]:bg-white", alert === "depassement" && "bg-danger/[0.04]", alert === "manque" && "bg-warn/[0.06]")} data-line-card={l.id}>
                  <input aria-label="Poste" value={l.label} placeholder={`Nouvelle ${FLOW_LABEL[flow].one}`} onChange={(e) => set((x) => patchLine(x, l.id, { label: e.target.value }))} className={clsx(cardIn, "font-medium")} />
                  {pre.length > 0 && !l.formula && <div className="grid grid-cols-2 gap-2">{pre.map((k) => <div key={k} className="grid gap-1 text-xs text-ink-500"><span>{k === "qty" ? "Quantité" : "Prix unitaire"}</span><OptNum label={k === "qty" ? "Quantité" : "Prix unitaire"} value={k === "qty" ? l.qty : l.unitPrice} euro={k === "unitPrice"} col={k} onChange={(v) => set((x) => patchLine(x, l.id, k === "qty" ? { qty: v } : { unitPrice: v }))} /></div>)}</div>}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="grid gap-1 text-xs text-ink-500"><span>Prévisionnel</span>{r.computed
                      ? <button type="button" onClick={() => onDetail(l.id)} className={clsx("flex h-10 items-center justify-end rounded-lg bg-pine-50 px-2 text-sm font-medium text-pine-800", money)} aria-label={`Prévisionnel calculé ${eur(r.forecast)} : voir le calcul`}>{eur(r.forecast)}</button>
                      : <NumIn label="Prévisionnel" value={l.forecast} onChange={(v) => set((x) => patchLine(x, l.id, { forecast: v }))} col="forecast" />}</div>
                    <div className="grid gap-1 text-xs text-ink-500"><span>Réel</span>{l.payments?.length
                      ? <button type="button" onClick={() => onDetail(l.id)} className={clsx("flex h-10 items-center justify-end rounded-lg bg-ink-50 px-2 text-sm", money)} aria-label={`Réel ${eur(r.actual)} : ${l.payments.length} versement(s), voir le détail`}>{eur(r.actual)}</button>
                      : <NumIn label="Réel" value={l.actual} onChange={(v) => set((x) => patchLine(x, l.id, { actual: v }))} col="actual" />}</div>
                  </div>
                  {b.columns.length > 0 && <div className="grid grid-cols-2 gap-2">{b.columns.map((k) => <div key={k.id} className="grid gap-1 text-xs text-ink-500"><span className="truncate">{k.name || "Colonne"}</span>{k.kind === "nombre"
                    ? <NumIn label={k.name} value={typeof l.extra?.[k.id] === "number" ? (l.extra[k.id] as number) : 0} onChange={(v) => set((x) => patchLine(x, l.id, { extra: { ...(l.extra ?? {}), [k.id]: v } }))} col={k.id} plain />
                    : <input aria-label={k.name} value={String(l.extra?.[k.id] ?? "")} onChange={(e) => set((x) => patchLine(x, l.id, { extra: { ...(l.extra ?? {}), [k.id]: e.target.value } }))} className={cellIn} />}</div>)}</div>}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-600">
                    <span className="inline-flex items-center gap-1">Écart <Diff v={r.diff} flow={flow} alert={!!alert} kind={alert} /></span>
                    <span>{STATUS_LABEL[flow][l.status ?? "prevu"]}{l.date ? ` · ${new Date(l.date).toLocaleDateString("fr-FR", { day: "numeric", month: "short" })}` : ""}{paid && r.paidPct != null ? ` · ${Math.round(r.paidPct * 100)} % réglé` : ""}</span>
                  </div>
                  <div className="-mb-1 flex items-center justify-between border-t border-ink-900/8 pt-1">
                    <button type="button" onClick={() => onDetail(l.id)} className="inline-flex h-10 items-center gap-1 rounded-lg px-2 text-sm font-medium text-pine-700" data-action="detail-ligne"><SlidersHorizontal className="size-4" />Détail</button>
                    <div className="flex">
                      <Act label="Monter" onClick={() => set((x) => moveLine(x, l.id, -1))} disabled={li === 0}><ArrowUp className="size-4" /></Act>
                      <Act label="Descendre" onClick={() => set((x) => moveLine(x, l.id, 1))} disabled={li === lines.length - 1}><ArrowDown className="size-4" /></Act>
                      <Act label="Dupliquer" onClick={() => set((x) => duplicateLine(x, l.id))}><Copy className="size-4" /></Act>
                      <Act label="Supprimer la ligne" danger onClick={() => set((x) => removeLine(x, l.id))}><Trash2 className="size-4" /></Act>
                    </div>
                  </div>
                </li>); })}</ul>
              {filter !== "alertes" && <button type="button" onClick={() => addAfter(c.id)} className="mt-2 inline-flex h-10 items-center gap-1 rounded-lg px-2 text-sm font-medium text-pine-700"><Plus className="size-4" />Ajouter une ligne</button>}
            </div>); })}
        </section>); })}
      {flows.length === 2 && <p className="flex items-baseline justify-between rounded-2xl bg-pine-50 px-4 py-3 font-medium ring-1 ring-pine-700/20" data-solde-card><span>Solde (recettes − dépenses)</span><span className="text-right tabular-nums">{eur(t.solde.forecast)}<span className="block text-xs font-normal text-ink-600">réel {eur(t.solde.actual)}</span></span></p>}
    </div>
    <div className="relative mt-3 hidden overflow-x-auto rounded-2xl bg-white shadow-card ring-1 ring-ink-900/8 md:block">
      <table ref={tableRef} onKeyDown={onKey} style={{ minWidth: `${minRem}rem` }} className="w-full border-separate border-spacing-0 text-sm" data-budget-table>
        <thead><tr>
          <th className={clsx(th, "w-8")}><span className="sr-only">Déplacer</span></th>
          <th className={clsx(th, "sticky left-0 z-20 min-w-[14rem]")}>Poste</th>
          {pre.map((k) => <th key={k} className={clsx(th, money, k === "qty" ? "w-20" : "w-28")}>{k === "qty" ? "Qté" : "Prix unit."}</th>)}
          <th className={clsx(th, money, "w-32")}>Prévisionnel</th><th className={clsx(th, money, "w-32")}>Réel</th><th className={clsx(th, money, "w-28")}>Écart</th>
          {paid && <th className={clsx(th, money, "w-24")}>% réglé</th>}
          {cols.map((k) => <th key={k} className={clsx(th, k === "note" ? "min-w-[12rem]" : k === "party" ? "min-w-[10rem]" : k === "kind" ? "w-28" : k === "vat" ? "w-24" : "w-36")}>{BUILTIN_COLUMNS[k]}</th>)}
          {b.columns.map((c) => <th key={c.id} className={clsx(th, c.kind === "nombre" && money, "min-w-[8rem]")}>{c.name || "Colonne"}</th>)}
          <th className={clsx(th, "w-24")}><span className="sr-only">Actions</span></th>
        </tr></thead>
        {flows.map((flow) => { const tot = flow === "depense" ? t.depenses : t.recettes; const cats = b.categories.filter((c) => c.flow === flow); return (
          <tbody key={flow} data-flow={flow}>
            <tr><td colSpan={nCols + 1} className="border-b border-ink-900/8 bg-ink-50 px-3 py-2"><div className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-display text-base font-medium">{FLOW_LABEL[flow].plural}</span><span className="text-xs text-ink-500">Prévu <b className="tabular-nums text-ink-900">{eur(tot.forecast)}</b> · Réel <b className="tabular-nums text-ink-900">{eur(tot.actual)}</b></span></div></td></tr>
            {cats.map((c, ci) => { const ct = t.categories.find((x) => x.category.id === c.id)!, lines = b.lines.filter((l) => l.categoryId === c.id && match(l)); if (filter === "alertes" && !lines.length) return null; return (
              <Fragment key={c.id}>
                <tr data-category={c.id} className="bg-white">
                  <td className="border-b border-ink-900/8" />
                  <td className="sticky left-0 z-[5] border-b border-ink-900/8 bg-white px-1 py-2"><div className="flex items-center gap-2"><i className="h-5 w-1.5 shrink-0 rounded-full" style={{ background: categoryColor(b, c.id) }} />
                    <input aria-label="Nom de la catégorie" value={c.name} onChange={(e) => set((x) => renameCategory(x, c.id, e.target.value))} className={clsx(cellIn, "font-medium")} data-cat-name /></div></td>
                  {pre.map((k) => <td key={k} className="border-b border-ink-900/8" />)}
                  <td className={clsx("border-b border-ink-900/8 px-2 font-medium", money)}>{eur(ct.forecast)}</td>
                  <td className={clsx("border-b border-ink-900/8 px-2 font-medium", money)}>{eur(ct.actual)}</td>
                  <td className={clsx("border-b border-ink-900/8 px-2 font-medium", money)}><Diff v={ct.diff || null} flow={flow} alert={ct.alerts > 0} /></td>
                  {paid && <td className="border-b border-ink-900/8" />}
                  {cols.map((k) => <td key={k} className="border-b border-ink-900/8" />)}
                  {b.columns.map((k) => <td key={k.id} className={clsx("border-b border-ink-900/8 px-2 text-xs font-medium text-ink-600", money)}>{k.kind === "nombre" && columnSum(b, k.id, c.id) ? columnSum(b, k.id, c.id).toLocaleString("fr-FR") : ""}</td>)}
                  <td className="border-b border-ink-900/8 px-1"><div className="flex justify-end">
                    <Act label="Monter la catégorie" onClick={() => set((x) => moveCategory(x, c.id, -1))} disabled={ci === 0}><ArrowUp className="size-4" /></Act>
                    <Act label="Descendre la catégorie" onClick={() => set((x) => moveCategory(x, c.id, 1))} disabled={ci === cats.length - 1}><ArrowDown className="size-4" /></Act>
                    <Act label="Supprimer la catégorie" danger onClick={() => delCategory(c, cats)}><Trash2 className="size-4" /></Act>
                  </div></td>
                </tr>
                {lines.map((l, li) => { const r = R.get(l.id)!, alert = r.alert; return (
                  <tr key={l.id} data-line={l.id}
                    className={clsx("group/row", drag === l.id && "opacity-40", over === l.id && drag !== l.id && "[&>td]:border-t-2 [&>td]:border-t-pine-600", alert === "depassement" && "bg-danger/[0.04]", alert === "manque" && "bg-warn/[0.06]")}>
                    <td className="border-b border-ink-50 px-1 text-center"><button type="button" tabIndex={-1} onPointerDown={(e) => startDrag(e, l.id)} style={{ touchAction: "none" }} className="inline-grid size-7 cursor-grab place-items-center rounded text-ink-300 hover:bg-ink-100 hover:text-ink-600 active:cursor-grabbing" aria-label={`Glisser pour déplacer ${l.label || "la ligne"}`} title="Glisser pour déplacer"><GripVertical className="size-4" /></button></td>
                    <td className="sticky left-0 z-[5] border-b border-ink-50 bg-white px-1 py-1"><div><input aria-label="Poste" value={l.label} placeholder={`Nouvelle ${FLOW_LABEL[flow].one}`} onChange={(e) => set((x) => patchLine(x, l.id, { label: e.target.value }))} className={cellIn} data-col="label" /></div></td>
                    {pre.map((k) => <td key={k} className="border-b border-ink-50 px-1">{l.formula ? <span className="block px-2 text-right text-ink-300" title="Prévisionnel calculé par formule">—</span>
                      : <OptNum label={k === "qty" ? "Quantité" : "Prix unitaire"} value={k === "qty" ? l.qty : l.unitPrice} euro={k === "unitPrice"} col={k} onChange={(v) => set((x) => patchLine(x, l.id, k === "qty" ? { qty: v } : { unitPrice: v }))} />}</td>)}
                    <td className="border-b border-ink-50 px-1">{r.computed
                      ? <button type="button" onClick={() => onDetail(l.id)} className={clsx("flex h-9 w-full items-center justify-end gap-1 rounded-md px-2 text-sm font-medium text-pine-800 hover:bg-pine-50", money)} title={`Calculé : ${forecastLabel(l)}`} aria-label={`Prévisionnel calculé ${eur(r.forecast)} (${forecastLabel(l)}) — modifier le calcul`} data-col="forecast" data-computed={r.computed}><Calculator className="size-4 shrink-0" aria-hidden="true" />{eur(r.forecast)}</button>
                      : <NumIn label="Prévisionnel" value={l.forecast} onChange={(v) => set((x) => patchLine(x, l.id, { forecast: v }))} col="forecast" />}</td>
                    <td className="border-b border-ink-50 px-1">{l.payments?.length
                      ? <button type="button" onClick={() => onDetail(l.id)} className={clsx("flex h-9 w-full items-center justify-end gap-1 rounded-md px-2 text-sm hover:bg-ink-50", money)} title="Somme des versements" aria-label={`Réel ${eur(r.actual)} : somme de ${l.payments.length} versement(s) — voir les versements`} data-col="actual" data-payments={l.payments.length}><ListChecks className="size-4 shrink-0 text-ink-400" aria-hidden="true" />{eur(r.actual)}</button>
                      : <NumIn label="Réel" value={l.actual} onChange={(v) => set((x) => patchLine(x, l.id, { actual: v }))} col="actual" />}</td>
                    <td className={clsx("border-b border-ink-50 px-2", money)} data-diff={r.diff ?? ""}><Diff v={r.diff} flow={flow} alert={!!alert} kind={alert} /></td>
                    {paid && <td className={clsx("border-b border-ink-50 px-2 text-xs", money)}><Paid r={r} /></td>}
                    {cols.map((k) => <td key={k} className="border-b border-ink-50 px-1">{k === "kind" ? <select aria-label="Fixe ou variable" value={kindOf(l)} onChange={(e) => set((x) => patchLine(x, l.id, { kind: e.target.value as "fixe" | "variable" }))} className={clsx(cellIn, "cursor-pointer")} data-col="kind"><option value="fixe">Fixe</option><option value="variable">Variable</option></select>
                      : k === "vat" ? <select aria-label="Taux de TVA" value={l.vat ?? ""} onChange={(e) => set((x) => patchLine(x, l.id, { vat: e.target.value === "" ? undefined : Number(e.target.value) }))} className={clsx(cellIn, "cursor-pointer")} data-col="vat"><option value="">—</option>{VAT_RATES.map((v) => <option key={v} value={v}>{String(v).replace(".", ",")} %</option>)}</select>
                      : k === "date" ? <input type="date" aria-label="Date" value={l.date ?? ""} onChange={(e) => set((x) => patchLine(x, l.id, { date: e.target.value || undefined }))} className={cellIn} data-col="date" />
                      : k === "status" ? <select aria-label="Statut" value={l.status ?? "prevu"} onChange={(e) => set((x) => patchLine(x, l.id, { status: e.target.value as LineStatus }))} className={clsx(cellIn, "cursor-pointer", l.status === "regle" && "font-medium text-pine-700")} data-col="status">{(["prevu", "engage", "regle"] as LineStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[flow][s]}</option>)}</select>
                      : <input aria-label={BUILTIN_COLUMNS[k]} value={(k === "party" ? l.party : l.note) ?? ""} onChange={(e) => set((x) => patchLine(x, l.id, { [k]: e.target.value }))} className={cellIn} data-col={k} />}</td>)}
                    {b.columns.map((k) => <td key={k.id} className="border-b border-ink-50 px-1">{k.kind === "nombre"
                      ? <NumIn label={k.name} value={typeof l.extra?.[k.id] === "number" ? (l.extra[k.id] as number) : 0} onChange={(v) => set((x) => patchLine(x, l.id, { extra: { ...(l.extra ?? {}), [k.id]: v } }))} col={k.id} plain />
                      : <input aria-label={k.name} value={String(l.extra?.[k.id] ?? "")} onChange={(e) => set((x) => patchLine(x, l.id, { extra: { ...(l.extra ?? {}), [k.id]: e.target.value } }))} className={cellIn} data-col={k.id} />}</td>)}
                    <td className="border-b border-ink-50 px-1"><div className="flex justify-end opacity-60 transition-[color,background-color,border-color,opacity,transform] group-hover/row:opacity-100 group-focus-within/row:opacity-100" data-row-actions>
                      <Act label="Détail, calcul et versements" onClick={() => onDetail(l.id)}><SlidersHorizontal className="size-4" /></Act>
                      <Act label="Monter" onClick={() => set((x) => moveLine(x, l.id, -1))} disabled={li === 0}><ArrowUp className="size-4" /></Act>
                      <Act label="Descendre" onClick={() => set((x) => moveLine(x, l.id, 1))} disabled={li === lines.length - 1}><ArrowDown className="size-4" /></Act>
                      <Act label="Dupliquer" onClick={() => set((x) => duplicateLine(x, l.id))}><Copy className="size-4" /></Act>
                      <Act label="Supprimer la ligne" danger onClick={() => set((x) => removeLine(x, l.id))}><Trash2 className="size-4" /></Act>
                    </div></td>
                  </tr>); })}
                {filter !== "alertes" && <tr><td className="border-b border-ink-900/8" /><td colSpan={nCols} className="border-b border-ink-900/8 px-2 py-1"><button type="button" onClick={() => addAfter(c.id)} className="sticky left-10 z-[4] inline-flex items-center gap-1 rounded-md bg-white px-2 py-1 text-xs font-medium text-pine-700 hover:bg-pine-50" data-action="ajouter-ligne"><Plus className="size-4" />Ajouter une ligne</button></td></tr>}
              </Fragment>); })}
            <tr className="bg-ink-50/70 font-medium" data-total={flow}><td className="border-b border-ink-200" /><td className="sticky left-0 border-b border-ink-200 bg-ink-50 px-3 py-2">Total {FLOW_LABEL[flow].plural.toLowerCase()}</td>
              {pre.map((k) => <td key={k} className="border-b border-ink-200" />)}
              <td className={clsx("border-b border-ink-200 px-2", money)}>{eur(tot.forecast)}</td><td className={clsx("border-b border-ink-200 px-2", money)}>{eur(tot.actual)}</td><td className={clsx("border-b border-ink-200 px-2", money)} title="Somme des écarts des lignes engagées ou avec un réel"><Diff v={tot.diff || null} flow={flow} alert={flow === "depense" ? tot.diff > 0.004 : false} /></td>
              <td colSpan={after + (paid ? 1 : 0)} className="border-b border-ink-200" /></tr>
          </tbody>); })}
        {flows.length === 2 && <tfoot><tr className="font-medium" data-solde><td /><td className="sticky left-0 rounded-bl-2xl border-t-2 border-pine-700 bg-pine-50 px-3 py-3 text-ink-950">Solde (recettes − dépenses)</td>
          {pre.map((k) => <td key={k} className="border-t-2 border-pine-700 bg-pine-50" />)}
          <td className={clsx("border-t-2 border-pine-700 bg-pine-50 px-2 text-ink-950", money)}>{eur(t.solde.forecast)}</td><td className={clsx("border-t-2 border-pine-700 bg-pine-50 px-2 text-ink-950", money)}>{eur(t.solde.actual)}</td>
          <td className="border-t-2 border-pine-700 bg-pine-50" />
          <td colSpan={after + (paid ? 1 : 0)} className="rounded-br-2xl border-t-2 border-pine-700 bg-pine-50" /></tr></tfoot>}
      </table>
    </div>
  </>);
}

function NumIn({ label, value, onChange, col, plain }: { label: string; value: number; onChange: (v: number) => void; col: string; plain?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <div className="relative"><input aria-label={label} inputMode="decimal" data-col={col} value={draft ?? (value ? value.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) : "")} placeholder="0"
    onFocus={(e) => { setDraft(value ? String(value).replace(".", ",") : ""); requestAnimationFrame(() => e.target.select()); }} onChange={(e) => { setDraft(e.target.value); onChange(Math.max(plain ? -1e12 : 0, n(e.target.value))); }} onBlur={() => setDraft(null)}
    className={clsx(cellIn, money, !plain && "pr-6")} />{!plain && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-ink-400">€</span>}</div>;
}
/** Saisie optionnelle (quantité, prix unitaire) : vide = non renseigné. */
function OptNum({ label, value, onChange, col, euro }: { label: string; value: number | undefined; onChange: (v: number | undefined) => void; col: string; euro?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <div className="relative"><input aria-label={label} inputMode="decimal" data-col={col} value={draft ?? (value != null ? value.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) : "")} placeholder="—"
    onFocus={(e) => { setDraft(value != null ? String(value).replace(".", ",") : ""); requestAnimationFrame(() => e.target.select()); }} onChange={(e) => { setDraft(e.target.value); onChange(e.target.value.trim() === "" ? undefined : Math.max(0, n(e.target.value))); }} onBlur={() => setDraft(null)}
    className={clsx(cellIn, money, euro && "pr-6")} />{euro && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-ink-400">€</span>}</div>;
}
function Paid({ r }: { r: ResolvedLine }) {
  if (r.paidPct == null || (!r.engaged && !r.actual)) return <span className="text-ink-300">—</span>;
  const p = Math.round(r.paidPct * 100);
  return <span className="inline-flex flex-col items-end gap-1" title={`${p} % du prévisionnel réglé`}><span className="font-medium tabular-nums">{p} %</span><span className="h-1 w-12 overflow-hidden rounded-full bg-ink-100"><span className="block h-full rounded-full" style={{ width: `${Math.min(100, p)}%`, background: p > 100 ? STATUS.over : "#12624b" }} /></span></span>;
}
function Diff({ v, flow, alert, kind }: { v: number | null; flow: Flow; alert?: boolean; kind?: "depassement" | "manque" | null }) {
  if (v == null) return <span className="text-ink-300" title="Aucun réel saisi et ligne non engagée">—</span>;
  if (!v) return <span className="tabular-nums text-ink-500">0 €</span>;
  const bad = alert, color = bad ? (kind === "manque" || flow === "recette" ? STATUS.short : STATUS.over) : "#55655e";
  return <span className="inline-flex items-center justify-end gap-1 whitespace-nowrap font-medium tabular-nums" style={{ color }} title={bad ? (kind === "manque" || (flow === "recette") ? "Recette inférieure au prévu" : "Dépassement du prévisionnel") : undefined}>{bad && <TriangleAlert className="size-4" aria-hidden="true" />}{v > 0 ? "+" : ""}{eur(v)}{bad && <span className="sr-only">{kind === "manque" || flow === "recette" ? " (manque)" : " (dépassement)"}</span>}</span>;
}
const Act = ({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className={clsx("grid size-7 place-items-center rounded-md transition-[color,background-color,border-color,opacity,transform] disabled:opacity-25", danger ? "text-danger hover:bg-danger/10" : "text-ink-500 hover:bg-ink-100 hover:text-ink-900")}>{children}</button>
);

// ───────────────────────── Résumé (tuile Organisation Trail) ─────────────────────────
export function BudgetSummary({ ev, href }: { ev: EventModel; href: string }) {
  const b = budgetOf(ev), t = budgetTotals(b, budgetContext(ev)), started = !!normalizeBudget(ev.budget);
  const top = t.categories.filter((c) => c.category.flow === "depense" && c.forecast > 0).sort((a, z) => z.forecast - a.forecast).slice(0, 5), max = Math.max(1, ...top.map((c) => c.forecast));
  return (
    <div className="rounded-2xl bg-white p-5 text-ink-950 shadow-card" data-budget-summary>
      <div className="flex flex-wrap items-center justify-between gap-4"><div className="min-w-0"><p className="eyebrow">Page dédiée</p><h3 className="mt-1 text-xl font-semibold">Pilotage budgétaire</h3>
        <p className="mt-1 max-w-xl text-sm text-ink-600">Tableau des dépenses et recettes, prévisionnel et réel, alertes de dépassement et graphiques.{started ? "" : " Le budget de départ reprend vos postes et calcule les inscriptions (participants × tarif)."}</p></div>
        <Link href={href} className="inline-flex h-12 items-center gap-2 rounded-xl bg-pine-700 px-5 font-medium text-white hover:bg-pine-800 active:bg-pine-900" data-action="ouvrir-budget"><Wallet className="size-4" />Ouvrir le budget</Link></div>
      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-[1.25fr_1.25fr_1fr_1fr]">{([["Dépenses prévues", t.depenses.forecast], ["Recettes prévues", t.recettes.forecast], ["Solde prévisionnel", t.solde.forecast], ["Solde réel", t.solde.actual]] as const).map(([l, v]) => <div key={l} className="rounded-xl bg-ink-900/[0.05] p-3"><dt className="text-xs text-ink-500">{l}</dt><dd className="font-display text-lg font-medium tabular-nums" style={{ color: l.startsWith("Solde") && v < 0 ? "#ff9b8f" : undefined }}>{eur(v)}</dd></div>)}</dl>
      {top.length > 0 && <ul className="mt-3 grid gap-2" aria-label="Principales dépenses prévues">{top.map((c) => <li key={c.category.id} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2 text-xs"><span className="truncate text-ink-600">{c.category.name}</span><span className="h-2 overflow-hidden rounded-full bg-ink-900/[0.05]"><span className="block h-full rounded-full" style={{ width: `${(c.forecast / max) * 100}%`, background: categoryColor(b, c.category.id) }} /></span><b className="tabular-nums">{eur(c.forecast, true)}</b></li>)}</ul>}
      {t.alerts.length > 0 && <p className="mt-3 flex items-center gap-2 rounded-xl bg-danger/10 text-[#8a261f] px-3 py-2 text-sm"><TriangleAlert className="size-4" />{t.alerts.length} alerte(s) : {t.alerts.slice(0, 2).map((a) => `${a.line.label || "poste sans nom"} (${a.diff > 0 ? "+" : ""}${eur(a.diff)})`).join(", ")}{t.alerts.length > 2 ? "…" : ""}</p>}
    </div>
  );
}
