"use client";
import { undoable, ask } from "@/components/ui/feedback";
import { useAnimatedClose, scrimCls, drawerCls, dialogCls, useSwipeClose, useDialogFocus, useMergedRef } from "@/lib/presence";
import { useEffect } from "react";
import { CircleAlert, Link2, Plus, Wand2, X } from "lucide-react";
import { addDep, fixConflicts, type DepIssue, type DepSuggestion, type PlanningModel } from "@/lib/planning";

type SetP = (fn: (p: PlanningModel) => PlanningModel) => void;

/** Dépendances à vérifier (impossibles ou incohérentes) et dépendances proposées dans un même pôle. */
export function DepsPanel({ p, issues, suggestions, set, onOpen, onClose }: { p: PlanningModel; issues: DepIssue[]; suggestions: DepSuggestion[]; set: SetP; onOpen: (id: string) => void; onClose: () => void }) {
  const { shown, close } = useAnimatedClose(onClose);
  const swipe = useSwipeClose(close), focusRef = useDialogFocus(), panelRef = useMergedRef(swipe, focusRef);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [close]);
  const title = (id: string) => p.tasks.find((t) => t.id === id)?.title ?? id;
  const scopeName = (s: string) => (s.startsWith("pole:") ? p.poles?.find((x) => x.id === s.slice(5))?.name ?? s.slice(5) : `Groupe ${s.slice(7)}`);
  const scopes = [...new Set(suggestions.map((s) => s.scope))];
  const overlaps = issues.filter((i) => i.kind === "chevauchement").length;
  return (
    <div className="fixed inset-0 z-[90] flex justify-end" onClick={close}>
        <div aria-hidden="true" data-scrim className={`absolute inset-0 bg-ink-950/30 ${scrimCls(shown)}`} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="deps-titre" onClick={(e) => e.stopPropagation()} className={`relative flex h-full w-full max-w-2xl flex-col bg-[#ffffff] shadow-lift sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-3xl ${drawerCls(shown)}`} data-deps-panel>
        <div className="flex items-center gap-2 border-b border-ink-900/8 p-4"><Link2 className="size-4 text-pine-700" /><h2 id="deps-titre" className="min-w-0 flex-1 text-xl font-medium">Dépendances</h2><button type="button" aria-label="Fermer" onClick={close} className="grid size-9 place-items-center rounded-lg hover:bg-ink-100"><X className="size-4" /></button></div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 text-sm">
          <section aria-labelledby="deps-issues">
            <h3 id="deps-issues" className="font-semibold">À vérifier ({issues.length})</h3>
            {!issues.length ? <p className="mt-1 text-ink-500">Aucune dépendance impossible ou incohérente.</p> : <>
              <ul className="mt-2 grid gap-2">{issues.map((i, k) => <li key={k} className="flex items-start gap-2 rounded-xl px-3 py-2 ring-1" style={{ background: i.severity === "impossible" ? "#fbe6e4" : "#fdf0dc" }} data-dep-issue={i.kind}>
                <CircleAlert className="mt-1 size-4 shrink-0" style={{ color: i.severity === "impossible" ? "#a12a21" : "#8a4b00" }} />
                <span className="min-w-0 flex-1"><b>{i.severity === "impossible" ? "Impossible" : "Incohérente"}</b> · {i.message}</span>
                <button type="button" onClick={() => onOpen(i.task)} className="shrink-0 text-xs font-medium text-pine-700 underline">Ouvrir</button></li>)}</ul>
              {overlaps > 0 && <button type="button" onClick={() => set(fixConflicts)} className="mt-2 inline-flex h-9 items-center gap-2 rounded-lg bg-pine-700 hover:bg-pine-800 px-4 text-sm font-medium text-white" data-action="recaler"><Wand2 className="size-4" />Repousser {overlaps === 1 ? "la tâche qui commence" : `les ${overlaps} tâches qui commencent`} trop tôt</button>}
              <p className="mt-1 text-xs text-ink-500">Les boucles et les statuts incohérents se corrigent à la main, depuis le détail de la tâche.</p>
            </>}
          </section>
          <section className="mt-5" aria-labelledby="deps-sugg">
            <h3 id="deps-sugg" className="font-semibold">Proposées ({suggestions.length})</h3>
            <p className="text-xs text-ink-600">Entre tâches d&apos;un même pôle (à défaut, d&apos;un même groupe), compatibles avec les dates : enchaînements types reconnus dans les titres, puis tâche précédente du pôle. Aucune n&apos;est créée sans votre accord.</p>
            {scopes.map((sc) => { const list = suggestions.filter((s) => s.scope === sc); return (
              <div key={sc} className="mt-3" data-dep-scope={sc}>
                <div className="flex items-center justify-between gap-2"><p className="text-xs font-medium text-ink-500">{scopeName(sc)}</p>
                  {list.length > 1 && <button type="button" onClick={async () => { if ((await ask(`Créer les ${list.length} dépendances proposées pour « ${scopeName(sc)} » ?`, { confirm: "Créer", danger: false }))) set((x) => list.reduce((m, s) => addDep(m, s.task, s.dep), x)); }} className="text-xs font-medium text-pine-700 underline">Tout ajouter</button>}</div>
                <ul className="mt-1 grid gap-1">{list.map((s) => <li key={`${s.task}|${s.dep}`} className="flex items-center gap-2 rounded-lg px-2 py-2 ring-1 ring-ink-900/8" data-dep-suggestion>
                  <span className="min-w-0 flex-1">« {title(s.task)} » <span className="text-ink-500">après</span> « {title(s.dep)} »<span className="block text-xs text-ink-500">{s.reason}</span></span>
                  <button type="button" onClick={() => set((x) => addDep(x, s.task, s.dep))} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg px-3 text-xs font-medium ring-1 ring-ink-900/8 hover:bg-ink-50" data-action="ajouter-dependance"><Plus className="size-4" />Ajouter</button></li>)}</ul>
              </div>); })}
          </section>
        </div>
      </div>
    </div>
  );
}
