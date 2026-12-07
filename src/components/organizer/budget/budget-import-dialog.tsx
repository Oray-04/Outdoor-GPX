"use client";
import { undoable, ask } from "@/components/ui/feedback";
import { useAnimatedClose, scrimCls, drawerCls, dialogCls, useDialogFocus } from "@/lib/presence";
import { useMemo, useState } from "react";
import clsx from "clsx";
import { FileSpreadsheet, TriangleAlert, Upload, X } from "lucide-react";
import { IMPORT_FIELDS, guessColumns, parseCsv, parseXlsx, previewImport, colLetter, type ColumnMap, type Grid, type ImportField, type ImportRow } from "@/lib/budget-import";
import { FLOW_LABEL, type BudgetModel } from "@/lib/budget";
import { eur } from "./budget-charts";

/** Import d'un budget tableur : aperçu, correspondance des colonnes, catégories proposées, confirmation. */
export function ImportDialog({ b, onApply, onClose }: { b: BudgetModel; onApply: (rows: ImportRow[], mode: "ajouter" | "remplacer") => void; onClose: () => void }) {
  const { shown, close } = useAnimatedClose(onClose);
  const focusRef = useDialogFocus();
  const [grid, setGrid] = useState<Grid | null>(null), [file, setFile] = useState(""), [err, setErr] = useState<string | null>(null);
  const [headerRow, setHeaderRow] = useState(0), [map, setMap] = useState<ColumnMap>({}), [mode, setMode] = useState<"ajouter" | "remplacer">("ajouter");
  const [edits, setEdits] = useState<Record<number, Partial<ImportRow>>>({});
  const load = async (f: File) => {
    setErr(null); setEdits({});
    try {
      const name = f.name.toLowerCase();
      if (name.endsWith(".xls") || name.endsWith(".ods")) throw new Error("Format non pris en charge : enregistrez le fichier en .xlsx ou en .csv depuis votre tableur.");
      const g = name.endsWith(".xlsx") || name.endsWith(".xlsm") ? (await parseXlsx(await f.arrayBuffer())).grid : parseCsv(await f.text());
      if (!g.some((r) => r.some((c) => c.text))) throw new Error("Le fichier est vide.");
      const guess = guessColumns(g); setGrid(g); setFile(f.name); setHeaderRow(Math.max(0, guess.headerRow)); setMap(guess.map);
    } catch (e) { setGrid(null); setErr((e as Error).message || "Lecture impossible."); }
  };
  const width = grid ? Math.max(0, ...grid.slice(0, 50).map((r) => r.length)) : 0;
  const base = useMemo(() => (grid ? previewImport(grid, headerRow, map, b.categories) : []), [grid, headerRow, map, b.categories]);
  const rows = base.map((r) => ({ ...r, ...edits[r.row] }));
  const kept = rows.filter((r) => r.include), flagged = rows.filter((r) => r.issues.length).length;
  const headerText = (i: number) => grid?.[headerRow]?.[i]?.text || "";
  return (
    <div className="fixed inset-0 z-[95] grid place-items-center p-2 sm:p-6" onMouseDown={(e) => (e.target === e.currentTarget || (e.target as HTMLElement).hasAttribute("data-scrim")) && close()}>
        <div aria-hidden="true" data-scrim className={`absolute inset-0 bg-ink-950/40 ${scrimCls(shown)}`} />
      <div ref={focusRef} role="dialog" aria-modal="true" aria-labelledby="import-titre" className={`relative flex max-h-full w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-[#ffffff] shadow-lift ${dialogCls(shown)}`} data-import-dialog>
        <div className="flex items-center gap-2 border-b border-ink-900/8 px-4 py-3"><FileSpreadsheet className="size-4 text-pine-700" /><h2 id="import-titre" className="min-w-0 flex-1 text-lg font-medium">Importer un budget Excel / CSV</h2>
          <button type="button" aria-label="Fermer" onClick={close} className="grid size-9 place-items-center rounded-lg hover:bg-ink-100"><X className="size-4" /></button></div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 text-sm">
          <label className="flex cursor-pointer flex-wrap items-center gap-3 rounded-xl border-2 border-dashed border-ink-200 p-4 hover:border-pine-600">
            <Upload className="size-4 text-ink-500" /><span className="min-w-0 flex-1"><b>{file || "Choisir un fichier"}</b><span className="block text-xs text-ink-500">.xlsx ou .csv (séparateur ; , ou tabulation). Première feuille du classeur. Rien n&apos;est modifié avant votre confirmation.</span></span>
            <input type="file" accept=".xlsx,.xlsm,.csv,.txt,.tsv,.xls,.ods" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void load(f); e.target.value = ""; }} data-import-file />
          </label>
          {err && <p role="alert" className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-danger">{err}</p>}
          {grid && <>
            <div className="mt-4 grid gap-3 sm:grid-cols-[10rem_1fr]">
              <label className="grid gap-1"><span className="font-medium">Ligne d&apos;en-tête</span><select className="h-9 rounded-lg border border-ink-200 bg-white px-2" value={headerRow} onChange={(e) => setHeaderRow(+e.target.value)}>{grid.slice(0, 20).map((r, i) => <option key={i} value={i}>Ligne {i + 1}{r.find((c) => c.text) ? ` — ${r.find((c) => c.text)!.text.slice(0, 18)}` : ""}</option>)}</select></label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" data-import-map>{(Object.keys(IMPORT_FIELDS) as ImportField[]).map((f) => <label key={f} className="grid min-w-0 gap-1"><span className="font-medium">{IMPORT_FIELDS[f]}</span>
                <select className="h-9 w-full min-w-0 rounded-lg border border-ink-200 bg-white px-2" value={map[f] ?? ""} onChange={(e) => setMap({ ...map, [f]: e.target.value === "" ? undefined : +e.target.value })} data-map={f}><option value="">—</option>{Array.from({ length: width }, (_, i) => <option key={i} value={i}>{colLetter(i)}{headerText(i) ? ` · ${headerText(i).slice(0, 20)}` : ""}</option>)}</select></label>)}</div>
            </div>
            <p className="mt-3 text-ink-600"><b>{kept.length}</b> ligne(s) retenue(s) sur {rows.length} · total {eur(kept.reduce((s, r) => s + r.forecast, 0))}{flagged ? <> · <span className="font-medium text-warn">{flagged} à vérifier</span></> : null}. Catégories proposées d&apos;après le libellé : modifiables ligne par ligne.</p>
            <div className="relative mt-2 overflow-x-auto rounded-xl ring-1 ring-ink-900/8"><table className="w-full min-w-[46rem] text-sm" data-import-preview>
              <thead className="bg-ink-50 text-left text-xs text-ink-500"><tr><th className="w-10 px-2 py-2"><span className="sr-only">Importer</span></th><th className="px-2 py-2">Ligne</th><th className="px-2 py-2">Poste</th><th className="px-2 py-2">Catégorie</th><th className="px-2 py-2 text-right">Qté</th><th className="px-2 py-2 text-right">PU</th><th className="px-2 py-2 text-right">Total</th><th className="px-2 py-2">À vérifier</th></tr></thead>
              <tbody>{rows.map((r) => <tr key={r.row} className={clsx("border-t border-ink-900/8 align-top", !r.include && "text-ink-400", r.issues.length && r.include && "bg-warn/[0.06]")} data-import-row={r.row}>
                <td className="px-2 py-2"><input type="checkbox" aria-label={`Importer la ligne ${r.row}`} checked={r.include} onChange={(e) => setEdits({ ...edits, [r.row]: { ...edits[r.row], include: e.target.checked } })} className="size-4 accent-[var(--color-pine-600)]" /></td>
                <td className="px-2 py-2 tabular-nums text-ink-500">{r.row}</td>
                <td className="max-w-[16rem] px-2 py-2"><span className="line-clamp-2">{r.label}</span>{r.note && <span className="block truncate text-xs text-ink-500">{r.note}</span>}</td>
                <td className="px-2 py-1"><select aria-label={`Catégorie de la ligne ${r.row}`} className="h-8 max-w-[12rem] rounded-md border border-ink-200 bg-white px-1 text-sm" value={r.categoryId} onChange={(e) => setEdits({ ...edits, [r.row]: { ...edits[r.row], categoryId: e.target.value } })}>
                  {(["depense", "recette"] as const).map((fl) => <optgroup key={fl} label={FLOW_LABEL[fl].plural}>{b.categories.filter((c) => c.flow === fl).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</optgroup>)}</select></td>
                <td className="px-2 py-2 text-right tabular-nums">{r.qty ?? ""}</td><td className="px-2 py-2 text-right tabular-nums">{r.unitPrice != null ? eur(r.unitPrice) : ""}</td><td className="px-2 py-2 text-right font-medium tabular-nums">{eur(r.forecast)}</td>
                <td className="px-2 py-2 text-xs">{r.issues.map((i, k) => <span key={k} className="flex gap-1 text-ink-700"><TriangleAlert className="mt-1 size-4 shrink-0 text-warn" aria-hidden="true" />{i}</span>)}</td>
              </tr>)}</tbody>
            </table></div>
          </>}
        </div>
        {grid && <div className="flex flex-wrap items-center gap-3 border-t border-ink-900/8 px-4 py-3 text-sm">
          <div role="radiogroup" aria-label="Mode d'import" className="flex flex-wrap gap-3">
            <label className="flex items-center gap-2"><input type="radio" name="imode" checked={mode === "ajouter"} onChange={() => setMode("ajouter")} className="accent-[var(--color-pine-600)]" />Ajouter aux lignes existantes</label>
            <label className="flex items-center gap-2"><input type="radio" name="imode" checked={mode === "remplacer"} onChange={() => setMode("remplacer")} className="accent-[var(--color-pine-600)]" data-mode="remplacer" />Remplacer les {b.lines.length} lignes actuelles</label>
          </div>
          <span className="flex-1" />
          <button type="button" onClick={close} className="h-10 rounded-lg px-4 font-medium hover:bg-ink-100">Annuler</button>
          <button type="button" disabled={!kept.length} onClick={async () => { if (mode === "remplacer" && b.lines.length && !(await ask(`Remplacer les ${b.lines.length} lignes du budget par les ${kept.length} lignes importées ? Les catégories sont conservées. Vous pourrez annuler avec Ctrl+Z.`, { confirm: "Remplacer", danger: true }))) return; onApply(rows, mode); }} className="h-10 rounded-lg bg-pine-600 px-5 font-medium text-white hover:bg-pine-700 disabled:opacity-40" data-action="confirmer-import">Importer {kept.length} ligne(s)</button>
        </div>}
      </div>
    </div>
  );
}
