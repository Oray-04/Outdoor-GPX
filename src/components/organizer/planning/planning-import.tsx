"use client";
import { undoable, ask, notify } from "@/components/ui/feedback";
import { useAnimatedClose, scrimCls, drawerCls, dialogCls, useDialogFocus } from "@/lib/presence";
import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { ChevronDown, FileSpreadsheet, TriangleAlert, Upload, X, CircleX } from "lucide-react";
import { parseCsv, parseXlsx, colLetter, type Grid } from "@/lib/budget-import";
import { STATE_LABEL, normalizePlanning, type PlanningModel } from "@/lib/planning";
import { PFIELDS, applyPlanningImport, guessPlanningColumns, previewPlanningImport, type PField, type PMap, type PRow } from "@/lib/planning-io";
import { mergeOwners, ownerDuplicates } from "@/lib/planning-people";

/** Menu déroulant simple (Importer / Exporter). */
export function PlanMenu({ label, icon, items, id, dark }: { label: string; icon: React.ReactNode; id: string; dark?: boolean; items: { label: string; icon: React.ReactNode; onClick: () => void; id: string }[] }) {
  const [open, setOpen] = useState(false); const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const off = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false); }; document.addEventListener("pointerdown", off); document.addEventListener("keydown", off); return () => { document.removeEventListener("pointerdown", off); document.removeEventListener("keydown", off); }; }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={clsx("inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-medium", dark ? "bg-pine-700 text-white hover:bg-pine-800 active:bg-pine-900" : "bg-white ring-1 ring-ink-900/8 hover:bg-ink-50")} data-action={id}>{icon}{label}<ChevronDown className="size-4" /></button>
      {open && <div role="menu" className="absolute right-0 top-12 z-40 w-72 rounded-xl bg-[#ffffff] p-2 text-sm shadow-lift ring-1 ring-black/10">{items.map((it) => <button key={it.id} type="button" role="menuitem" onClick={() => { setOpen(false); it.onClick(); }} className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left hover:bg-ink-50" data-action={it.id}>{it.icon}{it.label}</button>)}</div>}
    </div>
  );
}

/** Import CSV / XLSX : correspondance des colonnes, aperçu, rapport d'erreurs par ligne, fusion des responsables en double. */
export function PlanningImportDialog({ p, eventDate, known, onApply, onClose }: { p: PlanningModel; eventDate: string; known: string[]; onApply: (fn: (x: PlanningModel) => PlanningModel, summary: string) => void; onClose: () => void }) {
  const { shown, close } = useAnimatedClose(onClose);
  const focusRef = useDialogFocus();
  const [grid, setGrid] = useState<Grid | null>(null), [file, setFile] = useState(""), [err, setErr] = useState<string | null>(null);
  const [headerRow, setHeaderRow] = useState(0), [map, setMap] = useState<PMap>({}), [mode, setMode] = useState<"ajouter" | "remplacer">("ajouter");
  const [excluded, setExcluded] = useState<Record<number, boolean>>({}), [merge, setMerge] = useState<Record<string, boolean>>({});
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [close]);
  const load = async (f: File) => {
    setErr(null); setExcluded({}); setMerge({});
    try {
      const n = f.name.toLowerCase();
      if (n.endsWith(".xls") || n.endsWith(".ods")) throw new Error("Format non pris en charge : enregistrez le fichier en .xlsx ou en .csv.");
      const g = n.endsWith(".xlsx") || n.endsWith(".xlsm") ? (await parseXlsx(await f.arrayBuffer())).grid : parseCsv(await f.text());
      if (!g.some((r) => r.some((c) => c?.text))) throw new Error("Le fichier est vide.");
      const guess = guessPlanningColumns(g); setGrid(g); setFile(f.name); setHeaderRow(Math.max(0, guess.headerRow)); setMap(guess.map);
    } catch (e) { setGrid(null); setErr((e as Error).message || "Lecture impossible."); }
  };
  const width = grid ? Math.max(0, ...grid.slice(0, 50).map((r) => r.length)) : 0;
  const rows: PRow[] = useMemo(() => (grid ? previewPlanningImport(grid, headerRow, map, { eventDate, poles: p.poles ?? [] }) : []).map((r) => ({ ...r, include: r.errors.length === 0 && (excluded[r.row] === undefined ? !r.suspect : !excluded[r.row]) })), [grid, headerRow, map, eventDate, p.poles, excluded]);
  const kept = rows.filter((r) => r.include);
  // responsables en double : parmi les lignes importées et le planning actuel
  const dups = useMemo(() => ownerDuplicates(normalizePlanning({ ...p, tasks: [...(mode === "remplacer" ? [] : p.tasks), ...kept.map((r) => r.task)] })!, known), [p, kept, known, mode]);
  const headerText = (i: number) => grid?.[headerRow]?.[i]?.text || "";
  const errorsN = rows.filter((r) => r.errors.length).length, warnN = rows.filter((r) => r.warnings.length).length;
  const apply = async () => {
    if (mode === "remplacer" && p.tasks.length && !(await ask(`Remplacer les ${p.tasks.length} tâches actuelles par les ${kept.length} tâches importées ? Annulable avec Ctrl+Z.`, { confirm: "Remplacer", danger: true }))) return;
    const merges = dups.filter((d) => merge[d.variants.join("|")]);
    let unresolved: string[] = [];
    onApply((x) => { const r = applyPlanningImport(x, rows, mode); unresolved = r.unresolved; return merges.reduce((m, d) => mergeOwners(m, d.variants, d.canonical), r.planning); },
      `${kept.length} tâche(s) importée(s)${mode === "remplacer" ? " en remplacement" : ""}${merges.length ? `, ${merges.length} responsable(s) fusionné(s)` : ""}. Ctrl+Z pour annuler.`);
    if (unresolved.length) notify(`Dépendances non retrouvées (intitulé inconnu) : ${unresolved.join(", ")}`);
  };
  const report = () => {
    const lines = ["Ligne;Tâche;Résultat;Détail", ...rows.flatMap((r) => [...r.errors.map((e) => [r.row, r.task.title, "Erreur (non importée)", e]), ...r.warnings.map((w) => [r.row, r.task.title, "À vérifier", w])]).map((c) => c.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(";"))];
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" })); a.download = "rapport-import-planning.csv"; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  };
  return (
    <div className="fixed inset-0 z-[95] grid place-items-center p-2 sm:p-6" onMouseDown={(e) => (e.target === e.currentTarget || (e.target as HTMLElement).hasAttribute("data-scrim")) && close()}>
        <div aria-hidden="true" data-scrim className={`absolute inset-0 bg-ink-950/40 ${scrimCls(shown)}`} />
      <div ref={focusRef} role="dialog" aria-modal="true" aria-labelledby="pimport-titre" className={`relative flex max-h-full w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-[#ffffff] shadow-lift ${dialogCls(shown)}`} data-planning-import>
        <div className="flex items-center gap-2 border-b border-ink-900/8 px-4 py-3"><FileSpreadsheet className="size-4 text-pine-700" /><h2 id="pimport-titre" className="min-w-0 flex-1 text-lg font-medium">Importer un planning (Excel / CSV)</h2><button type="button" aria-label="Fermer" onClick={close} className="grid size-9 place-items-center rounded-lg hover:bg-ink-100"><X className="size-4" /></button></div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 text-sm">
          <label className="flex cursor-pointer flex-wrap items-center gap-3 rounded-xl border-2 border-dashed border-ink-200 p-4 hover:border-pine-600"><Upload className="size-4 text-ink-500" /><span className="min-w-0 flex-1"><b>{file || "Choisir un fichier"}</b><span className="block text-xs text-ink-500">.xlsx (première feuille) ou .csv. Dates JJ/MM/AAAA, avancement « 0,75 », « 75 % » ou « 0 % », statuts et priorités en toutes lettres. Rien n&apos;est modifié avant votre confirmation.</span></span>
            <input type="file" accept=".xlsx,.xlsm,.csv,.txt,.tsv,.xls,.ods" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ""; }} data-import-file /></label>
          {err && <p role="alert" className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-danger">{err}</p>}
          {grid && <>
            <div className="mt-4 grid gap-3 lg:grid-cols-[10rem_1fr]">
              <label className="grid content-start gap-1"><span className="font-medium">Ligne d&apos;en-tête</span><select className="h-9 rounded-lg border border-ink-200 bg-white px-2" value={headerRow} onChange={(e) => setHeaderRow(+e.target.value)}>{grid.slice(0, 20).map((r, i) => <option key={i} value={i}>Ligne {i + 1}{r.find((c) => c?.text) ? ` — ${r.find((c) => c?.text)!.text.slice(0, 16)}` : ""}</option>)}</select></label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7" data-import-map>{(Object.keys(PFIELDS) as PField[]).map((f) => <label key={f} className="grid min-w-0 gap-1"><span className="truncate text-xs font-medium">{PFIELDS[f]}</span>
                <select className="h-9 w-full min-w-0 rounded-lg border border-ink-200 bg-white px-2" value={map[f] ?? ""} onChange={(e) => setMap({ ...map, [f]: e.target.value === "" ? undefined : +e.target.value })} data-map={f}><option value="">—</option>{Array.from({ length: width }, (_, i) => <option key={i} value={i}>{colLetter(i)}{headerText(i) ? ` · ${headerText(i).slice(0, 18)}` : ""}</option>)}</select></label>)}</div>
            </div>
            <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-700" data-import-summary><span><b>{kept.length}</b> tâche(s) retenue(s) sur {rows.length}</span>{errorsN > 0 && <span className="font-medium text-danger">{errorsN} ligne(s) en erreur (non importées)</span>}{warnN > 0 && <span className="font-medium text-warn">{warnN} ligne(s) à vérifier</span>}
              <button type="button" onClick={report} className="font-medium text-pine-700 underline" data-action="rapport">Télécharger le rapport</button></p>
            {dups.length > 0 && <div className="mt-2 rounded-xl bg-warn/10 p-3" data-import-dups><p className="font-medium">Responsables écrits de plusieurs façons (tâches importées et planning actuel) — fusionner à l&apos;import ?</p>
              <ul className="mt-1 grid gap-1">{dups.map((d) => { const k = d.variants.join("|"); return <li key={k}><label className="flex items-center gap-2"><input type="checkbox" checked={!!merge[k]} onChange={(e) => setMerge({ ...merge, [k]: e.target.checked })} className="size-4 accent-[var(--color-pine-600)]" /><span className="whitespace-pre-wrap">{d.variants.map((v) => `« ${v} »`).join(", ")} → <b>{d.canonical}</b> <span className="text-xs text-ink-500">({d.reason})</span></span></label></li>; })}</ul></div>}
            <div className="relative mt-2 overflow-x-auto rounded-xl ring-1 ring-ink-900/8"><table className="w-full min-w-[62rem] text-sm" data-import-preview>
              <thead className="bg-ink-50 text-left text-xs text-ink-500"><tr><th className="w-10 px-2 py-2"><span className="sr-only">Importer</span></th><th className="px-2 py-2">Ligne</th><th className="px-2 py-2">Tâche</th><th className="px-2 py-2">Dates</th><th className="px-2 py-2">Statut</th><th className="px-2 py-2">Av.</th><th className="px-2 py-2">Responsable</th><th className="px-2 py-2">Pôle / groupe</th><th className="px-2 py-2">Erreurs et anomalies</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.row} className={clsx("border-t border-ink-900/8 align-top", r.errors.length ? "bg-danger/[0.05] text-ink-500" : r.warnings.length ? "bg-warn/[0.06]" : "")} data-import-row={r.row}>
                <td className="px-2 py-2"><input type="checkbox" aria-label={`Importer la ligne ${r.row}`} checked={r.include} disabled={r.errors.length > 0} onChange={(e) => setExcluded({ ...excluded, [r.row]: !e.target.checked })} className="size-4 accent-[var(--color-pine-600)]" /></td>
                <td className="px-2 py-2 tabular-nums">{r.row}</td>
                <td className="max-w-[16rem] px-2 py-2"><span className="line-clamp-2 font-medium">{r.task.title || "—"}</span></td>
                <td className="whitespace-nowrap px-2 py-2 tabular-nums">{r.task.start ? `${r.task.start.split("-").reverse().join("/")}${r.task.end !== r.task.start ? ` → ${r.task.end.split("-").reverse().join("/")}` : ""}` : "—"}</td>
                <td className="px-2 py-2">{STATE_LABEL[r.task.state]}{r.task.stateRaw ? <span className="block text-xs text-ink-500">« {r.task.stateRaw} »</span> : null}</td>
                <td className="px-2 py-2 tabular-nums">{r.task.progress} %</td>
                <td className="px-2 py-2">{r.task.owner ?? "—"}</td>
                <td className="px-2 py-2">{r.task.pole ? <span className="block text-xs font-medium">{p.poles?.find((x) => x.id === r.task.pole)?.name}</span> : null}{r.task.group ?? ""}</td>
                <td className="px-2 py-2 text-xs">{r.errors.map((e, k) => <span key={`e${k}`} className="flex gap-1 font-medium text-danger"><CircleX className="mt-1 size-4 shrink-0" />{e}</span>)}{r.warnings.map((w, k) => <span key={`w${k}`} className="flex gap-1 text-ink-700"><TriangleAlert className="mt-1 size-4 shrink-0 text-warn" />{w}</span>)}</td>
              </tr>)}</tbody></table></div>
          </>}
        </div>
        {grid && <div className="flex flex-wrap items-center gap-3 border-t border-ink-900/8 px-4 py-3 text-sm">
          <div role="radiogroup" aria-label="Mode d'import" className="flex flex-wrap gap-3">
            <label className="flex items-center gap-2"><input type="radio" name="pmode" checked={mode === "ajouter"} onChange={() => setMode("ajouter")} className="accent-[var(--color-pine-600)]" />Ajouter aux tâches existantes</label>
            <label className="flex items-center gap-2"><input type="radio" name="pmode" checked={mode === "remplacer"} onChange={() => setMode("remplacer")} className="accent-[var(--color-pine-600)]" data-mode="remplacer" />Remplacer les {p.tasks.length} tâches actuelles</label>
          </div><span className="flex-1" />
          <button type="button" onClick={close} className="h-10 rounded-lg px-4 font-medium hover:bg-ink-100">Annuler</button>
          <button type="button" disabled={!kept.length} onClick={apply} className="h-10 rounded-lg bg-pine-600 px-5 font-medium text-white hover:bg-pine-700 disabled:opacity-40" data-action="confirmer-import">Importer {kept.length} tâche(s)</button>
        </div>}
      </div>
    </div>
  );
}
