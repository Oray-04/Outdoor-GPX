"use client";
import { useAnimatedClose, scrimCls, drawerCls, dialogCls, useSwipeClose, useDialogFocus, useMergedRef } from "@/lib/presence";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { Merge, Plus, Users, X } from "lucide-react";
import type { PlanningModel, Pole } from "@/lib/planning";
import { assignGroupToPole, directory, mergeOwners, ownerDuplicates, patchPole, suggestPole } from "@/lib/planning-people";

type SetP = (fn: (p: PlanningModel) => PlanningModel) => void;
const inp = "h-9 w-full min-w-0 rounded-lg border border-ink-200 bg-white px-3 text-sm";

/** Saisie d'une liste de noms (adjoints, membres) sous forme de pastilles. */
function NameList({ label, names, onChange, listId }: { label: string; names: string[]; onChange: (n: string[]) => void; listId: string }) {
  const [v, setV] = useState("");
  const add = () => { const n = v.replace(/\s+/g, " ").trim(); if (n && !names.some((x) => x.toLowerCase() === n.toLowerCase())) onChange([...names, n]); setV(""); };
  return (
    <div className="grid gap-1"><span className="text-xs font-medium text-ink-600">{label}</span>
      <div className="flex flex-wrap gap-1">{names.map((n) => <span key={n} className="inline-flex items-center gap-1 rounded-md bg-ink-100 py-1 pl-3 pr-1 text-xs font-medium">{n}<button type="button" aria-label={`Retirer ${n} (${label.toLowerCase()})`} onClick={() => onChange(names.filter((x) => x !== n))} className="grid size-5 place-items-center rounded-full hover:bg-ink-200"><X className="size-4" /></button></span>)}</div>
      <div className="flex gap-1"><input list={listId} value={v} onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} placeholder="Nom" aria-label={`Ajouter : ${label.toLowerCase()}`} className={inp} /><button type="button" onClick={add} disabled={!v.trim()} aria-label={`Ajouter à ${label.toLowerCase()}`} className="grid size-9 shrink-0 place-items-center rounded-lg bg-ink-100 disabled:opacity-40"><Plus className="size-4" /></button></div>
    </div>
  );
}

export function PolesPanel({ p, set, known, onClose, onFilter }: { p: PlanningModel; set: SetP; known: string[]; onClose: () => void; onFilter: (poleId: string) => void }) {
  const { shown, close } = useAnimatedClose(onClose);
  const swipe = useSwipeClose(close), focusRef = useDialogFocus(), panelRef = useMergedRef(swipe, focusRef);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [close]);
  const poles = p.poles ?? [], people = directory(p, known), dups = ownerDuplicates(p, known);
  const groups = [...new Set([...p.groups, ...p.tasks.map((t) => t.group).filter((g): g is string => !!g)])];
  const [choice, setChoice] = useState<Record<string, string>>({});
  const poleOfGroup = (g: string) => { const ps = [...new Set(p.tasks.filter((t) => t.group === g).map((t) => t.pole ?? ""))]; return ps.length === 1 ? ps[0] : ps.length ? "mixte" : ""; };
  const up = (id: string, patch: Partial<Pole>) => set((x) => patchPole(x, id, patch));
  return (
    <div className="fixed inset-0 z-[90] flex justify-end" onClick={close}>
        <div aria-hidden="true" data-scrim className={`absolute inset-0 bg-ink-950/30 ${scrimCls(shown)}`} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="poles-titre" onClick={(e) => e.stopPropagation()} className={`relative flex h-full w-full max-w-3xl flex-col bg-[#ffffff] shadow-lift sm:m-3 sm:h-[calc(100%-1.5rem)] sm:rounded-3xl ${drawerCls(shown)}`} data-poles-panel>
        <div className="flex items-center gap-2 border-b border-ink-900/8 p-4"><Users className="size-4 text-pine-700" /><h2 id="poles-titre" className="min-w-0 flex-1 text-xl font-medium">Pôles et responsables</h2><button type="button" aria-label="Fermer" onClick={close} className="grid size-9 place-items-center rounded-lg hover:bg-ink-100"><X className="size-4" /></button></div>
        <datalist id="people">{people.map((n) => <option key={n} value={n} />)}</datalist>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {dups.length > 0 && <section className="mb-5 rounded-2xl bg-warn/10 p-3" data-duplicates>
            <h3 className="font-semibold">Doublons probables de responsables ({dups.length})</h3>
            <p className="text-xs text-ink-600">Variantes d&apos;un même nom saisies librement. Rien n&apos;est fusionné sans votre accord.</p>
            <ul className="mt-2 grid gap-2">{dups.map((d) => { const key = d.variants.join("|"); const to = choice[key] ?? d.canonical; return (
              <li key={key} className="flex flex-wrap items-center gap-2 rounded-xl bg-white p-2 text-sm" data-dup={d.canonical}>
                <span className="min-w-0 flex-1"><b className="whitespace-pre-wrap">{d.variants.map((v) => `« ${v} »`).join(", ")}</b> → <input list="people" value={to} onChange={(e) => setChoice({ ...choice, [key]: e.target.value })} aria-label="Nom retenu" className="ml-1 h-8 w-44 rounded-md border border-ink-200 px-2" /><span className="block text-xs text-ink-500">{d.reason} · {d.tasks} tâche(s)</span></span>
                <button type="button" disabled={!to.trim()} onClick={() => set((x) => mergeOwners(x, d.variants, to))} className="inline-flex h-8 items-center gap-1 rounded-lg bg-pine-700 hover:bg-pine-800 px-3 text-xs font-medium text-white disabled:opacity-40" data-action="fusionner"><Merge className="size-4" />Fusionner</button>
              </li>); })}</ul>
          </section>}

          <section aria-labelledby="poles-liste">
            <h3 id="poles-liste" className="font-semibold">Les 8 pôles</h3>
            <div className="mt-2 grid gap-3 md:grid-cols-2">{poles.map((pl, i) => { const n = p.tasks.filter((t) => t.pole === pl.id).length; return (
              <article key={pl.id} className="grid gap-2 rounded-2xl p-3 ring-1 ring-ink-900/8" data-pole={pl.id}>
                <div className="flex items-center gap-2"><span className="grid size-7 shrink-0 place-items-center rounded-full bg-pine-700 text-xs font-medium text-white">{i + 1}</span><input value={pl.name} onChange={(e) => up(pl.id, { name: e.target.value })} aria-label={`Nom du pôle ${i + 1}`} className={clsx(inp, "font-medium")} /></div>
                <label className="grid gap-1 text-xs font-medium text-ink-600">Responsable<input list="people" value={pl.lead ?? ""} onChange={(e) => up(pl.id, { lead: e.target.value.replace(/\s+/g, " ").trimStart() || undefined })} placeholder="Nom du responsable" className={inp} data-field="lead" /></label>
                <NameList label="Adjoints" names={pl.deputies} onChange={(deputies) => up(pl.id, { deputies })} listId="people" />
                <NameList label="Membres" names={pl.members} onChange={(members) => up(pl.id, { members })} listId="people" />
                <button type="button" onClick={() => onFilter(pl.id)} disabled={!n} className="justify-self-start text-xs font-medium text-pine-700 underline disabled:text-ink-400 disabled:no-underline">{n} tâche(s) · afficher</button>
              </article>); })}</div>
          </section>

          {groups.length > 0 && <section className="mt-5" aria-labelledby="groupes-poles">
            <h3 id="groupes-poles" className="font-semibold">Rattacher les groupes aux pôles</h3>
            <p className="text-xs text-ink-600">Le pôle proposé vient du nom du groupe ; il n&apos;est appliqué qu&apos;en cliquant sur « Appliquer ». Les groupes sont conservés.</p>
            <ul className="mt-2 grid gap-2">{groups.map((g) => { const cur = poleOfGroup(g), sug = suggestPole(g), key = `g:${g}`, val = choice[key] ?? (cur && cur !== "mixte" ? cur : sug ?? ""); return (
              <li key={g} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 border-b border-ink-50 pb-2 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_auto] sm:border-0 sm:pb-0" data-group-pole={g}>
                <span className="col-span-2 truncate sm:col-span-1"><b>{g}</b> <span className="text-xs text-ink-500">· {p.tasks.filter((t) => t.group === g).length} tâche(s){cur === "mixte" ? " · pôles mélangés" : cur ? ` · ${poles.find((x) => x.id === cur)?.name ?? cur}` : ""}{!cur && sug ? " · proposé" : ""}</span></span>
                <select value={val} onChange={(e) => setChoice({ ...choice, [key]: e.target.value })} aria-label={`Pôle du groupe ${g}`} className={inp}><option value="">Aucun pôle</option>{poles.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
                <button type="button" disabled={val === cur} onClick={() => set((x) => assignGroupToPole(x, g, val || undefined))} className="h-9 rounded-lg px-3 text-xs font-medium ring-1 ring-ink-900/8 hover:bg-ink-50 disabled:opacity-40" data-action="appliquer-pole">Appliquer</button>
              </li>); })}</ul>
          </section>}
        </div>
      </div>
    </div>
  );
}
