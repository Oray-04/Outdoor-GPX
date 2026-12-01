"use client";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowLeft, ArrowDown, ArrowUp, Columns3, Copy, Download, GripVertical, Plus, Redo2, Search, Trash2, TriangleAlert, Undo2, X, Check, CircleAlert, Wallet } from "lucide-react";
import { eventsRepo } from "@/lib/repo";
import { manageHref } from "@/lib/url";
import { download, safeName } from "@/lib/formats";
import { totalParticipants, type EventModel } from "@/lib/events";
import {
  BUILTIN_COLUMNS, FLOW_LABEL, STATUS_LABEL, addCategory, addColumn, addLine, budgetCsv, budgetOf, budgetTotals, columnSum, defaultBudget, dropLine, duplicateLine, lineAlert,
  moveCategory, moveLine, normalizeBudget, patchLine, removeCategory, removeColumn, removeLine, renameCategory, renameColumn, toggleBuiltin,
  type BudgetLine, type BudgetModel, type BuiltinColumn, type Flow, type LineStatus,
} from "@/lib/budget";
import { CompareChart, ShareChart, TimelineChart, STATUS, categoryColor, eur } from "./budget-charts";

type Save = (fn: (e: EventModel) => EventModel) => void;

/** Budget de l'événement + sauvegarde automatique ; le budget de départ est enregistré dès l'ouverture (identifiants stables). */
export function useBudget(ev: EventModel, save: Save) {
  useEffect(() => { if (!normalizeBudget(ev.budget)) save((e) => (normalizeBudget(e.budget) ? e : { ...e, budget: { ...defaultBudget(e), updatedAt: Date.now() } })); }, [ev.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const b = useMemo(() => budgetOf(ev), [ev]);
  const set = useCallback((fn: (b: BudgetModel) => BudgetModel) => save((e) => ({ ...e, budget: { ...fn(budgetOf(e)), updatedAt: Date.now() } })), [save]);
  return { b, set };
}

const n = (s: string) => { const v = Number(s.replace(/\s/g, "").replace(",", ".")); return Number.isFinite(v) ? Math.round(v * 100) / 100 : 0; };

export function BudgetPage({ id }: { id: string }) {
  const ev = eventsRepo.useAll().find((e) => e.id === id);
  if (!ev) return <div className="mx-auto max-w-xl px-4 py-24 text-center"><h1 className="text-3xl font-bold">Événement introuvable</h1><p className="mt-2 text-ink-600">Les événements sont enregistrés sur cet appareil.</p><Link href="/organisateurs" className="mt-6 inline-block font-semibold text-pine-700 underline">Retour</Link></div>;
  return <BudgetWorkspace ev={ev} />;
}

function BudgetWorkspace({ ev }: { ev: EventModel }) {
  const save: Save = useCallback((fn) => { const cur = eventsRepo.get(ev.id) ?? ev; eventsRepo.upsert(fn(cur)); }, [ev]);
  const { b, set: rawSet } = useBudget(ev, save);
  // historique : annuler / rétablir (Ctrl+Z / Ctrl+Y)
  const past = useRef<BudgetModel[]>([]), future = useRef<BudgetModel[]>([]); const [, bump] = useState(0);
  const bRef = useRef(b); bRef.current = b;
  const set = useCallback((fn: (b: BudgetModel) => BudgetModel) => { past.current = [...past.current.slice(-79), bRef.current]; future.current = []; rawSet(fn); bump((x) => x + 1); }, [rawSet]);
  const undo = useCallback(() => { const p = past.current.pop(); if (!p) return; future.current.push(bRef.current); rawSet(() => p); bump((x) => x + 1); }, [rawSet]);
  const redo = useCallback(() => { const f = future.current.pop(); if (!f) return; past.current.push(bRef.current); rawSet(() => f); bump((x) => x + 1); }, [rawSet]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (!(e.ctrlKey || e.metaKey)) return; const t = e.target as HTMLElement; if (t.tagName === "INPUT" && (t as HTMLInputElement).type === "text" && e.key === "z" && !e.shiftKey && (t as HTMLInputElement).value) return; if (e.key === "z" && !e.shiftKey) { e.preventDefault(); undo(); } else if (e.key === "y" || (e.key === "z" && e.shiftKey)) { e.preventDefault(); redo(); } }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [undo, redo]);

  const t = useMemo(() => budgetTotals(b), [b]);
  const [filter, setFilter] = useState<"tout" | Flow | "alertes">("tout");
  const [q, setQ] = useState("");
  const [colsOpen, setColsOpen] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  useEffect(() => { if (b.updatedAt) setSavedAt(b.updatedAt); }, [b.updatedAt]);
  const participants = totalParticipants(ev);

  return (
    <div className="mx-auto max-w-[96rem] px-3 py-5 sm:px-6" data-budget>
      <Link href={`${manageHref(ev.id)}#rubrique-budget`} className="inline-flex items-center gap-1.5 text-sm text-ink-500 hover:text-ink-900"><ArrowLeft className="size-4" />{ev.name} — organisation</Link>
      <header className="mt-2 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0"><p className="eyebrow">Organisation Trail · Budget</p><h1 className="text-3xl sm:text-4xl">Budget de l&apos;événement</h1>
          <p className="mt-1 text-sm text-ink-600">Prévisionnel et réel, dépenses et recettes : tout se calcule au fil de la saisie. Enregistrement automatique{savedAt ? <span className="text-ink-400"> · {new Date(savedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</span> : null}.</p></div>
        <div className="flex flex-wrap gap-2">
          <IconBtn label="Annuler (Ctrl+Z)" onClick={undo} disabled={!past.current.length}><Undo2 className="size-4" /></IconBtn>
          <IconBtn label="Rétablir (Ctrl+Y)" onClick={redo} disabled={!future.current.length}><Redo2 className="size-4" /></IconBtn>
          <button type="button" onClick={() => download(`${safeName(ev.name)}-budget.csv`, budgetCsv(b), "text/csv;charset=utf-8")} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-ink-950 px-4 text-sm font-semibold text-white hover:bg-ink-800" data-action="budget-csv"><Download className="size-4" />Exporter (Excel)</button>
        </div>
      </header>

      {/* Indicateurs clés */}
      <section aria-label="Indicateurs" className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-5" data-budget-kpis>
        <Kpi label="Dépenses" main={eur(t.depenses.forecast)} sub={`Réel ${eur(t.depenses.actual)}`} rate={t.depenses.rate} tone={t.depenses.actual > t.depenses.forecast ? "over" : "neutral"} />
        <Kpi label="Recettes" main={eur(t.recettes.forecast)} sub={`Réel ${eur(t.recettes.actual)}`} rate={t.recettes.rate} tone="neutral" />
        <Kpi label="Solde prévisionnel" main={eur(t.solde.forecast)} sub="recettes − dépenses prévues" tone={t.solde.forecast < 0 ? "over" : "ok"} icon />
        <Kpi label="Solde réel" main={eur(t.solde.actual)} sub="à ce jour" tone={t.solde.actual < 0 ? "over" : "ok"} icon />
        <button type="button" onClick={() => setFilter(filter === "alertes" ? "tout" : "alertes")} aria-pressed={filter === "alertes"} className={clsx("col-span-2 rounded-2xl p-4 text-left ring-1 transition lg:col-span-1", t.alerts.length ? "bg-danger/5 ring-danger/30 hover:bg-danger/10" : "bg-white ring-ink-100")} data-budget-alerts>
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Alertes</p>
          <p className="mt-1 flex items-center gap-1.5 font-display text-2xl font-bold">{t.alerts.length ? <TriangleAlert className="size-5" style={{ color: STATUS.over }} /> : <Check className="size-5" style={{ color: STATUS.ok }} />}{t.alerts.length}</p>
          <p className="text-xs text-ink-500">{t.alerts.length ? `${t.alerts.filter((a) => a.kind === "depassement").length} dépassement(s), ${t.alerts.filter((a) => a.kind === "manque").length} manque(s) · ${filter === "alertes" ? "voir tout" : "les afficher"}` : "aucun dépassement"}</p>
        </button>
      </section>
      {participants ? <p className="mt-2 text-xs text-ink-500">Pour {participants} participants prévus : dépenses de {eur(Math.round((t.depenses.forecast / participants) * 100) / 100)} par participant (prévisionnel){t.depenses.actual ? `, ${eur(Math.round((t.depenses.actual / participants) * 100) / 100)} en réel` : ""}.</p> : null}

      {/* Barre d'outils du tableau (collante tant que le tableau est à l'écran) */}
      <div>
      <div className="sticky top-16 z-20 mt-5 flex flex-wrap items-center gap-2 rounded-2xl bg-paper/90 py-2 backdrop-blur">
        <div role="group" aria-label="Filtrer" className="flex rounded-full bg-ink-100 p-0.5 text-sm font-semibold">
          {([["tout", "Tout"], ["depense", "Dépenses"], ["recette", "Recettes"], ["alertes", `Alertes (${t.alerts.length})`]] as const).map(([k, l]) => <button key={k} type="button" aria-pressed={filter === k} onClick={() => setFilter(k)} className={clsx("rounded-full px-3 py-1.5 transition", filter === k ? "bg-white text-ink-900 shadow-sm" : "text-ink-500 hover:text-ink-800")}>{l}</button>)}
        </div>
        <label className="flex h-9 min-w-[12rem] flex-1 items-center gap-2 rounded-full bg-white px-3 ring-1 ring-ink-200 sm:max-w-xs"><Search className="size-4 text-ink-400" /><span className="sr-only">Rechercher un poste</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un poste, un fournisseur…" className="min-w-0 flex-1 bg-transparent text-sm outline-none" /></label>
        <span className="flex-1" />
        <div className="relative">
          <button type="button" onClick={() => setColsOpen((v) => !v)} aria-expanded={colsOpen} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3 text-sm font-semibold ring-1 ring-ink-200 hover:bg-ink-50" data-action="colonnes"><Columns3 className="size-4" />Colonnes</button>
          {colsOpen && <ColumnsMenu b={b} set={set} onClose={() => setColsOpen(false)} />}
        </div>
        <button type="button" onClick={() => set((x) => addCategory(x, "depense").budget)} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3 text-sm font-semibold ring-1 ring-ink-200 hover:bg-ink-50" data-action="cat-depense"><Plus className="size-4" />Catégorie de dépenses</button>
        <button type="button" onClick={() => set((x) => addCategory(x, "recette").budget)} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white px-3 text-sm font-semibold ring-1 ring-ink-200 hover:bg-ink-50" data-action="cat-recette"><Plus className="size-4" />Catégorie de recettes</button>
      </div>

      <BudgetTable b={b} set={set} filter={filter} q={q} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2" data-budget-charts>
        <ShareChart b={b} />
        <CompareChart b={b} />
        <div className="lg:col-span-2"><TimelineChart b={b} /></div>
      </div>
    </div>
  );
}

const IconBtn = ({ label, onClick, disabled, children }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) => (
  <span className="group/tool relative"><button type="button" aria-label={label} onClick={onClick} disabled={disabled} className="grid size-10 place-items-center rounded-full bg-white text-ink-700 ring-1 ring-ink-200 transition hover:bg-ink-50 disabled:text-ink-300">{children}</button>
    <span role="tooltip" className="pointer-events-none absolute left-1/2 top-full z-40 mt-1.5 -translate-x-1/2 whitespace-nowrap rounded-md bg-ink-950/90 px-2 py-1 text-[11px] font-semibold text-white opacity-0 shadow transition group-hover/tool:opacity-100 group-focus-within/tool:opacity-100">{label}</span></span>
);

function Kpi({ label, main, sub, rate, tone, icon }: { label: string; main: string; sub: string; rate?: number | null; tone: "over" | "ok" | "neutral"; icon?: boolean }) {
  const color = tone === "over" ? STATUS.over : tone === "ok" ? STATUS.ok : undefined;
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-ink-100" data-kpi={label}>
      <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</p>
      <p className="mt-1 flex items-center gap-1.5 font-display text-2xl font-bold tabular-nums text-ink-950">{icon && color && (tone === "over" ? <CircleAlert className="size-5" style={{ color }} /> : <Check className="size-5" style={{ color }} />)}{main}</p>
      <p className="text-xs text-ink-500">{sub}{tone === "over" && !icon ? " · dépassement" : ""}</p>
      {rate != null && <div className="mt-2"><div className="h-1.5 overflow-hidden rounded-full bg-ink-100" role="progressbar" aria-valuenow={Math.round(rate * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={`${label} réalisées à ${Math.round(rate * 100)} %`}><div className="h-full rounded-full" style={{ width: `${Math.min(100, rate * 100)}%`, background: rate > 1.0001 && label === "Dépenses" ? STATUS.over : "#12624b" }} /></div><p className="mt-0.5 text-[11px] text-ink-500">{Math.round(rate * 100)} % réalisé</p></div>}
    </div>
  );
}

function ColumnsMenu({ b, set, onClose }: { b: BudgetModel; set: (fn: (b: BudgetModel) => BudgetModel) => void; onClose: () => void }) {
  const [name, setName] = useState(""); const [kind, setKind] = useState<"texte" | "nombre">("texte");
  return (
    <div role="dialog" aria-label="Colonnes du tableau" className="absolute right-0 top-11 z-30 w-[min(20rem,calc(100vw-1.5rem))] rounded-2xl bg-white p-3 text-sm shadow-lift ring-1 ring-black/10" data-columns-menu>
      <div className="mb-2 flex items-center justify-between"><p className="font-bold">Colonnes</p><button type="button" aria-label="Fermer" onClick={onClose} className="grid size-7 place-items-center rounded-full hover:bg-ink-100"><X className="size-4" /></button></div>
      <p className="text-xs text-ink-500">Poste, Prévisionnel, Réel et Écart sont toujours affichés.</p>
      <ul className="mt-2 grid gap-1">{(Object.keys(BUILTIN_COLUMNS) as BuiltinColumn[]).map((k) => <li key={k}><label className="flex items-center gap-2 rounded-lg px-1.5 py-1 hover:bg-ink-50"><input type="checkbox" checked={!(b.hidden ?? []).includes(k)} onChange={() => set((x) => toggleBuiltin(x, k))} className="size-4 accent-[var(--color-pine-600)]" />{BUILTIN_COLUMNS[k]}</label></li>)}</ul>
      {b.columns.length > 0 && <><p className="mt-3 text-xs font-bold uppercase tracking-wider text-ink-400">Vos colonnes</p>
        <ul className="mt-1 grid gap-1">{b.columns.map((c) => <li key={c.id} className="flex items-center gap-1.5"><input aria-label="Nom de la colonne" value={c.name} onChange={(e) => set((x) => renameColumn(x, c.id, e.target.value))} className="h-8 min-w-0 flex-1 rounded-lg border border-ink-200 px-2" /><span className="text-[11px] text-ink-400">{c.kind}</span><button type="button" aria-label={`Supprimer la colonne ${c.name}`} onClick={() => set((x) => removeColumn(x, c.id))} className="grid size-8 place-items-center rounded-lg text-danger hover:bg-danger/10"><Trash2 className="size-4" /></button></li>)}</ul></>}
      <form className="mt-3 grid gap-1.5 border-t border-ink-100 pt-3" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; set((x) => addColumn(x, name.trim(), kind)); setName(""); }}>
        <p className="text-xs font-bold uppercase tracking-wider text-ink-400">Ajouter une colonne</p>
        <div className="flex gap-1.5"><input aria-label="Nom de la nouvelle colonne" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. Quantité, N° de facture" className="h-9 min-w-0 flex-1 rounded-lg border border-ink-200 px-2" />
          <select aria-label="Type de colonne" value={kind} onChange={(e) => setKind(e.target.value as "texte" | "nombre")} className="h-9 rounded-lg border border-ink-200 bg-white px-1.5"><option value="texte">Texte</option><option value="nombre">Nombre</option></select></div>
        <button className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-pine-600 font-semibold text-white hover:bg-pine-700" data-action="ajouter-colonne"><Plus className="size-4" />Ajouter</button>
      </form>
    </div>
  );
}

// ───────────────────────── Tableau ─────────────────────────
const th = "sticky top-0 z-10 whitespace-nowrap bg-ink-950 px-2 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-white first:rounded-tl-2xl last:rounded-tr-2xl";
const cellIn = "h-9 w-full min-w-0 rounded-md border border-transparent bg-transparent px-2 text-sm outline-none transition hover:border-ink-200 focus:border-pine-600 focus:bg-white focus:ring-2 focus:ring-pine-600/20";
const money = "text-right tabular-nums";

function BudgetTable({ b, set, filter, q }: { b: BudgetModel; set: (fn: (b: BudgetModel) => BudgetModel) => void; filter: "tout" | Flow | "alertes"; q: string }) {
  const show = (k: BuiltinColumn) => !(b.hidden ?? []).includes(k);
  const cols = (["date", "status", "party", "note"] as BuiltinColumn[]).filter(show);
  const t = useMemo(() => budgetTotals(b), [b]);
  const [drag, setDrag] = useState<string | null>(null); const [over, setOver] = useState<string | null>(null);
  // glisser-déposer à la souris et au doigt depuis la poignée : la ligne survolée reçoit la ligne déplacée (même catégorie ou autre)
  const startDrag = (e: React.PointerEvent, id: string) => {
    e.preventDefault(); setDrag(id); let target: string | null = null;
    const move = (ev: PointerEvent) => { const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest<HTMLElement>("tr[data-line]"); target = el?.dataset.line ?? null; setOver(target);
      if (ev.clientY < 90) window.scrollBy(0, -12); else if (ev.clientY > window.innerHeight - 60) window.scrollBy(0, 12); };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); if (target && target !== id) set((x) => dropLine(x, id, target!)); setDrag(null); setOver(null); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  };
  const [focusId, setFocusId] = useState<string | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);
  useEffect(() => { if (!focusId) return; const el = tableRef.current?.querySelector<HTMLInputElement>(`[data-line="${focusId}"] [data-col="label"]`); el?.focus(); setFocusId(null); }, [focusId, b]);
  const match = (l: BudgetLine) => (filter === "alertes" ? !!lineAlert(b, l) : true) && (!q.trim() || `${l.label} ${l.party ?? ""} ${l.note ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  const flows: Flow[] = filter === "depense" ? ["depense"] : filter === "recette" ? ["recette"] : ["depense", "recette"];
  const nCols = 5 + cols.length + b.columns.length;
  // Entrée : cellule de la même colonne, ligne suivante (comme un tableur)
  const onKey = (e: React.KeyboardEvent<HTMLTableElement>) => {
    const el = e.target as HTMLElement; if (e.key !== "Enter" || el.tagName !== "INPUT") return; e.preventDefault();
    const col = el.dataset.col, rows = [...(tableRef.current?.querySelectorAll<HTMLElement>("tr[data-line]") ?? [])], i = rows.findIndex((r) => r.contains(el));
    const next = rows[i + (e.shiftKey ? -1 : 1)]?.querySelector<HTMLElement>(`[data-col="${col}"]`); (next ?? el).focus(); if (next instanceof HTMLInputElement) next.select();
  };
  const addAfter = (catId: string, after?: string) => { let id = ""; set((x) => { const r = addLine(x, catId, after); id = r.id; return r.budget; }); setTimeout(() => setFocusId(id), 0); };

  return (
    <div className="mt-3 overflow-x-auto rounded-2xl bg-white shadow-card ring-1 ring-ink-100">
      <table ref={tableRef} onKeyDown={onKey} className="w-full min-w-[46rem] border-separate border-spacing-0 text-sm" data-budget-table>
        <thead><tr>
          <th className={clsx(th, "w-8")}><span className="sr-only">Déplacer</span></th>
          <th className={clsx(th, "sticky left-0 z-20 min-w-[14rem]")}>Poste</th>
          <th className={clsx(th, money, "w-32")}>Prévisionnel</th><th className={clsx(th, money, "w-32")}>Réel</th><th className={clsx(th, money, "w-28")}>Écart</th>
          {cols.map((k) => <th key={k} className={clsx(th, k === "note" ? "min-w-[12rem]" : k === "party" ? "min-w-[10rem]" : "w-36")}>{BUILTIN_COLUMNS[k]}</th>)}
          {b.columns.map((c) => <th key={c.id} className={clsx(th, c.kind === "nombre" && money, "min-w-[8rem]")}>{c.name || "Colonne"}</th>)}
          <th className={clsx(th, "w-24")}><span className="sr-only">Actions</span></th>
        </tr></thead>
        {flows.map((flow) => { const tot = flow === "depense" ? t.depenses : t.recettes; const cats = b.categories.filter((c) => c.flow === flow); return (
          <tbody key={flow} data-flow={flow}>
            <tr><td colSpan={nCols + 1} className="border-b border-ink-100 bg-ink-50 px-3 py-2"><div className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-display text-base font-bold">{FLOW_LABEL[flow].plural}</span><span className="text-xs text-ink-500">Prévu <b className="tabular-nums text-ink-900">{eur(tot.forecast)}</b> · Réel <b className="tabular-nums text-ink-900">{eur(tot.actual)}</b></span></div></td></tr>
            {cats.map((c, ci) => { const ct = t.categories.find((x) => x.category.id === c.id)!, lines = b.lines.filter((l) => l.categoryId === c.id && match(l)); if (filter === "alertes" && !lines.length) return null; return (
              <Fragment key={c.id}>
                <tr data-category={c.id} className="bg-white">
                  <td className="border-b border-ink-100" />
                  <td className="sticky left-0 z-[5] border-b border-ink-100 bg-white px-1 py-1.5"><div className="flex items-center gap-1.5"><i className="h-5 w-1.5 shrink-0 rounded-full" style={{ background: categoryColor(b, c.id) }} />
                    <input aria-label="Nom de la catégorie" value={c.name} onChange={(e) => set((x) => renameCategory(x, c.id, e.target.value))} className={clsx(cellIn, "font-bold")} data-cat-name /></div></td>
                  <td className={clsx("border-b border-ink-100 px-2 font-semibold", money)}>{eur(ct.forecast)}</td>
                  <td className={clsx("border-b border-ink-100 px-2 font-semibold", money)}>{eur(ct.actual)}</td>
                  <td className={clsx("border-b border-ink-100 px-2 font-semibold", money)}><Diff v={ct.diff} flow={flow} alert={ct.alerts > 0} /></td>
                  {cols.map((k) => <td key={k} className="border-b border-ink-100" />)}
                  {b.columns.map((k) => <td key={k.id} className={clsx("border-b border-ink-100 px-2 text-xs font-semibold text-ink-600", money)}>{k.kind === "nombre" && columnSum(b, k.id, c.id) ? columnSum(b, k.id, c.id).toLocaleString("fr-FR") : ""}</td>)}
                  <td className="border-b border-ink-100 px-1"><div className="flex justify-end">
                    <Act label="Monter la catégorie" onClick={() => set((x) => moveCategory(x, c.id, -1))} disabled={ci === 0}><ArrowUp className="size-3.5" /></Act>
                    <Act label="Descendre la catégorie" onClick={() => set((x) => moveCategory(x, c.id, 1))} disabled={ci === cats.length - 1}><ArrowDown className="size-3.5" /></Act>
                    <Act label="Supprimer la catégorie" danger onClick={() => { const others = cats.filter((x) => x.id !== c.id); const has = b.lines.some((l) => l.categoryId === c.id); if (!has) { set((x) => removeCategory(x, c.id)); return; } if (others.length && confirm(`Supprimer « ${c.name} » ? Ses lignes seront déplacées dans « ${others[0].name} ».`)) set((x) => removeCategory(x, c.id, others[0].id)); else if (!others.length && confirm(`Supprimer « ${c.name} » et ses lignes ?`)) set((x) => removeCategory(x, c.id)); }}><Trash2 className="size-3.5" /></Act>
                  </div></td>
                </tr>
                {lines.map((l, li) => { const alert = lineAlert(b, l); return (
                  <tr key={l.id} data-line={l.id}
                    className={clsx("group/row", drag === l.id && "opacity-40", over === l.id && drag !== l.id && "[&>td]:border-t-2 [&>td]:border-t-pine-600", alert === "depassement" && "bg-danger/[0.04]", alert === "manque" && "bg-warn/[0.06]")}>
                    <td className="border-b border-ink-50 px-1 text-center"><button type="button" tabIndex={-1} onPointerDown={(e) => startDrag(e, l.id)} style={{ touchAction: "none" }} className="inline-grid size-7 cursor-grab place-items-center rounded text-ink-300 hover:bg-ink-100 hover:text-ink-600 active:cursor-grabbing" aria-label={`Glisser pour déplacer ${l.label || "la ligne"}`} title="Glisser pour déplacer"><GripVertical className="size-4" /></button></td>
                    <td className="sticky left-0 z-[5] border-b border-ink-50 bg-white px-1 py-0.5"><div><input aria-label="Poste" value={l.label} placeholder={`Nouvelle ${FLOW_LABEL[flow].one}`} onChange={(e) => set((x) => patchLine(x, l.id, { label: e.target.value }))} className={cellIn} data-col="label" /></div></td>
                    <td className="border-b border-ink-50 px-1"><NumIn label="Prévisionnel" value={l.forecast} onChange={(v) => set((x) => patchLine(x, l.id, { forecast: v }))} col="forecast" /></td>
                    <td className="border-b border-ink-50 px-1"><NumIn label="Réel" value={l.actual} onChange={(v) => set((x) => patchLine(x, l.id, { actual: v }))} col="actual" /></td>
                    <td className={clsx("border-b border-ink-50 px-2", money)}><Diff v={Math.round((l.actual - l.forecast) * 100) / 100} flow={flow} alert={!!alert} kind={alert} /></td>
                    {cols.map((k) => <td key={k} className="border-b border-ink-50 px-1">{k === "date" ? <input type="date" aria-label="Date" value={l.date ?? ""} onChange={(e) => set((x) => patchLine(x, l.id, { date: e.target.value || undefined }))} className={cellIn} data-col="date" />
                      : k === "status" ? <select aria-label="Statut" value={l.status ?? "prevu"} onChange={(e) => set((x) => patchLine(x, l.id, { status: e.target.value as LineStatus }))} className={clsx(cellIn, "cursor-pointer", l.status === "regle" && "font-semibold text-pine-700")} data-col="status">{(["prevu", "engage", "regle"] as LineStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[flow][s]}</option>)}</select>
                      : <input aria-label={BUILTIN_COLUMNS[k]} value={(k === "party" ? l.party : l.note) ?? ""} onChange={(e) => set((x) => patchLine(x, l.id, { [k]: e.target.value }))} className={cellIn} data-col={k} />}</td>)}
                    {b.columns.map((k) => <td key={k.id} className="border-b border-ink-50 px-1">{k.kind === "nombre"
                      ? <NumIn label={k.name} value={typeof l.extra?.[k.id] === "number" ? (l.extra[k.id] as number) : 0} onChange={(v) => set((x) => patchLine(x, l.id, { extra: { ...(l.extra ?? {}), [k.id]: v } }))} col={k.id} plain />
                      : <input aria-label={k.name} value={String(l.extra?.[k.id] ?? "")} onChange={(e) => set((x) => patchLine(x, l.id, { extra: { ...(l.extra ?? {}), [k.id]: e.target.value } }))} className={cellIn} data-col={k.id} />}</td>)}
                    <td className="border-b border-ink-50 px-1"><div className="flex justify-end opacity-60 transition group-hover/row:opacity-100 group-focus-within/row:opacity-100">
                      <Act label="Monter" onClick={() => set((x) => moveLine(x, l.id, -1))} disabled={li === 0}><ArrowUp className="size-3.5" /></Act>
                      <Act label="Descendre" onClick={() => set((x) => moveLine(x, l.id, 1))} disabled={li === lines.length - 1}><ArrowDown className="size-3.5" /></Act>
                      <Act label="Dupliquer" onClick={() => set((x) => duplicateLine(x, l.id))}><Copy className="size-3.5" /></Act>
                      <Act label="Supprimer la ligne" danger onClick={() => set((x) => removeLine(x, l.id))}><Trash2 className="size-3.5" /></Act>
                    </div></td>
                  </tr>); })}
                {filter !== "alertes" && <tr><td className="border-b border-ink-100" /><td colSpan={nCols} className="border-b border-ink-100 px-2 py-1"><button type="button" onClick={() => addAfter(c.id)} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-xs font-semibold text-pine-700 hover:bg-pine-50" data-action="ajouter-ligne"><Plus className="size-3.5" />Ajouter une ligne</button></td></tr>}
              </Fragment>); })}
            <tr className="bg-ink-50/70 font-bold"><td className="border-b border-ink-200" /><td className="sticky left-0 border-b border-ink-200 bg-ink-50 px-3 py-2">Total {FLOW_LABEL[flow].plural.toLowerCase()}</td>
              <td className={clsx("border-b border-ink-200 px-2", money)}>{eur(tot.forecast)}</td><td className={clsx("border-b border-ink-200 px-2", money)}>{eur(tot.actual)}</td><td className={clsx("border-b border-ink-200 px-2", money)}><Diff v={tot.diff} flow={flow} alert={flow === "depense" ? tot.actual > tot.forecast : false} /></td>
              <td colSpan={cols.length + b.columns.length + 1} className="border-b border-ink-200" /></tr>
          </tbody>); })}
        {flows.length === 2 && <tfoot><tr className="font-bold" data-solde><td /><td className="sticky left-0 rounded-bl-2xl bg-ink-950 px-3 py-3 text-white">Solde (recettes − dépenses)</td>
          <td className={clsx("bg-ink-950 px-2 text-white", money)}>{eur(t.solde.forecast)}</td><td className={clsx("bg-ink-950 px-2 text-white", money)}>{eur(t.solde.actual)}</td>
          <td className={clsx("bg-ink-950 px-2", money)} style={{ color: t.solde.actual - t.solde.forecast < 0 ? "#ff9b8f" : "#8fe0b8" }}>{t.solde.actual - t.solde.forecast >= 0 ? "+" : ""}{eur(Math.round((t.solde.actual - t.solde.forecast) * 100) / 100)}</td>
          <td colSpan={cols.length + b.columns.length + 1} className="rounded-br-2xl bg-ink-950" /></tr></tfoot>}
      </table>
    </div>
  );
}

function NumIn({ label, value, onChange, col, plain }: { label: string; value: number; onChange: (v: number) => void; col: string; plain?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <div className="relative"><input aria-label={label} inputMode="decimal" data-col={col} value={draft ?? (value ? value.toLocaleString("fr-FR", { maximumFractionDigits: 2 }) : "")} placeholder="0"
    onFocus={(e) => { setDraft(value ? String(value).replace(".", ",") : ""); requestAnimationFrame(() => e.target.select()); }} onChange={(e) => { setDraft(e.target.value); onChange(Math.max(plain ? -1e12 : 0, n(e.target.value))); }} onBlur={() => setDraft(null)}
    className={clsx(cellIn, money, !plain && "pr-6")} />{!plain && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-ink-400">€</span>}</div>;
}
function Diff({ v, flow, alert, kind }: { v: number; flow: Flow; alert?: boolean; kind?: "depassement" | "manque" | null }) {
  if (!v) return <span className="text-ink-300">—</span>;
  const bad = alert, color = bad ? (kind === "manque" || flow === "recette" ? STATUS.short : STATUS.over) : "#55655e";
  return <span className="inline-flex items-center justify-end gap-1 whitespace-nowrap font-semibold tabular-nums" style={{ color }} title={bad ? (kind === "manque" || (flow === "recette") ? "Recette inférieure au prévu" : "Dépassement du prévisionnel") : undefined}>{bad && <TriangleAlert className="size-3.5" aria-hidden="true" />}{v > 0 ? "+" : ""}{eur(v)}{bad && <span className="sr-only">{kind === "manque" || flow === "recette" ? " (manque)" : " (dépassement)"}</span>}</span>;
}
const Act = ({ label, onClick, disabled, danger, children }: { label: string; onClick: () => void; disabled?: boolean; danger?: boolean; children: React.ReactNode }) => (
  <button type="button" aria-label={label} title={label} onClick={onClick} disabled={disabled} className={clsx("grid size-7 place-items-center rounded-md transition disabled:opacity-25", danger ? "text-danger hover:bg-danger/10" : "text-ink-500 hover:bg-ink-100 hover:text-ink-900")}>{children}</button>
);

// ───────────────────────── Résumé (tuile Organisation Trail) ─────────────────────────
export function BudgetSummary({ ev, href }: { ev: EventModel; href: string }) {
  const b = budgetOf(ev), t = budgetTotals(b), started = !!normalizeBudget(ev.budget);
  const top = t.categories.filter((c) => c.category.flow === "depense" && c.forecast > 0).sort((a, z) => z.forecast - a.forecast).slice(0, 5), max = Math.max(1, ...top.map((c) => c.forecast));
  return (
    <div className="rounded-2xl bg-ink-950 p-5 text-white shadow-lift" data-budget-summary>
      <div className="flex flex-wrap items-center justify-between gap-4"><div className="min-w-0"><p className="eyebrow !text-brass-400">Page dédiée</p><h3 className="mt-1 text-xl font-bold">Pilotage budgétaire</h3>
        <p className="mt-1 max-w-xl text-sm text-white/70">Tableau des dépenses et recettes, prévisionnel et réel, alertes de dépassement et graphiques.{started ? "" : " Le budget de départ reprend vos postes et calcule les inscriptions (participants × tarif)."}</p></div>
        <Link href={href} className="inline-flex h-12 items-center gap-2 rounded-xl bg-white px-5 font-semibold text-ink-950 hover:bg-brass-400" data-action="ouvrir-budget"><Wallet className="size-5" />Ouvrir le budget</Link></div>
      <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">{([["Dépenses prévues", t.depenses.forecast], ["Recettes prévues", t.recettes.forecast], ["Solde prévisionnel", t.solde.forecast], ["Solde réel", t.solde.actual]] as const).map(([l, v]) => <div key={l} className="rounded-xl bg-white/10 p-3"><dt className="text-[11px] uppercase tracking-wide text-white/60">{l}</dt><dd className="font-display text-lg font-bold tabular-nums" style={{ color: l.startsWith("Solde") && v < 0 ? "#ff9b8f" : undefined }}>{eur(v)}</dd></div>)}</dl>
      {top.length > 0 && <ul className="mt-3 grid gap-1.5" aria-label="Principales dépenses prévues">{top.map((c) => <li key={c.category.id} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2 text-xs"><span className="truncate text-white/80">{c.category.name}</span><span className="h-2 overflow-hidden rounded-full bg-white/10"><span className="block h-full rounded-full" style={{ width: `${(c.forecast / max) * 100}%`, background: categoryColor(b, c.category.id) }} /></span><b className="tabular-nums">{eur(c.forecast, true)}</b></li>)}</ul>}
      {t.alerts.length > 0 && <p className="mt-3 flex items-center gap-1.5 rounded-xl bg-danger/25 px-3 py-2 text-sm"><TriangleAlert className="size-4" />{t.alerts.length} alerte(s) : {t.alerts.slice(0, 2).map((a) => `${a.line.label || "poste sans nom"} (${a.diff > 0 ? "+" : ""}${eur(a.diff)})`).join(", ")}{t.alerts.length > 2 ? "…" : ""}</p>}
    </div>
  );
}
