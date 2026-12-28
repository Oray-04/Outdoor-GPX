"use client";
import { useAnimatedClose, drawerCls, useSwipeClose, useDialogFocus, useMergedRef } from "@/lib/presence";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { Calculator, Check, CloudOff, Cloud, Plus, RefreshCw, Trash2, TriangleAlert, X } from "lucide-react";
import { useSync } from "@/lib/sync";
import {
  FORMULA_LABEL, STATUS_LABEL, VAT_RATES, addPayment, flowOf, forecastLabel, kindOf, patchLine, patchPayment, removePayment, setForecastMode,
  type BudgetContext, type BudgetLine, type BudgetModel, type BudgetSynthesis, type BudgetTotals, type FormulaType, type LineStatus, type ResolvedLine, type TreasuryRow,
} from "@/lib/budget";
import { STATUS, eur } from "./budget-charts";

type SetB = (fn: (b: BudgetModel) => BudgetModel) => void;
const fr = (v: number, d = 2) => v.toLocaleString("fr-FR", { maximumFractionDigits: d });
const pct = (v: number | null) => (v == null ? "N/A" : `${fr(v * 100, 1)} %`);
const num = (s: string) => { const v = Number(s.replace(/\s/g, "").replace(",", ".")); return Number.isFinite(v) ? Math.round(v * 100) / 100 : null; };
const field = "h-10 w-full min-w-0 rounded-lg border border-ink-200 bg-white px-3 text-sm";

/** Saisie décimale française tolérante (brouillon conservé pendant la frappe). Vide → undefined. */
export function DecIn({ label, value, onChange, suffix, className, min = 0, id }: { label: string; value: number | undefined; onChange: (v: number | undefined) => void; suffix?: string; className?: string; min?: number; id?: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <div className={clsx("relative", className)}><input id={id} aria-label={label} inputMode="decimal" value={draft ?? (value != null ? String(value).replace(".", ",") : "")}
    onFocus={() => setDraft(value != null ? String(value).replace(".", ",") : "")} onBlur={() => setDraft(null)}
    onChange={(e) => { setDraft(e.target.value); const v = e.target.value.trim() === "" ? undefined : num(e.target.value); if (v === null) return; onChange(v == null ? undefined : Math.max(min, v)); }}
    className={clsx(field, "text-right tabular-nums", suffix && "pr-9")} />{suffix && <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-ink-400">{suffix}</span>}</div>;
}

// ───────────────────────── Détail d'une ligne ─────────────────────────
export function LineDrawer({ b, line, r, set, onClose, ctx }: { b: BudgetModel; line: BudgetLine; r: ResolvedLine; set: SetB; onClose: () => void; ctx: BudgetContext }) {
  const { shown, close } = useAnimatedClose(onClose);
  const swipe = useSwipeClose(close), focusRef = useDialogFocus(false), panelRef = useMergedRef(swipe, focusRef);
  const flow = flowOf(b, line), mode: "valeur" | "qty" | FormulaType = line.formula?.type ?? (line.qty != null && line.unitPrice != null ? "qty" : "valeur");
  const p = (x: Partial<BudgetLine>) => set((y) => patchLine(y, line.id, x));
  const [pay, setPay] = useState<{ amount?: number; date: string; label: string }>({ date: "", label: "" });
  const cats = b.categories.filter((c) => c.flow === flow);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [close]);
  return (
    <div ref={panelRef} role="dialog" aria-modal="false" aria-label={`Détail du poste ${line.label || "sans nom"}`} className={`fixed inset-y-0 right-0 z-[90] flex w-full max-w-md flex-col bg-white shadow-lift ring-1 ring-black/10 ${drawerCls(shown)}`} data-line-drawer>
      <div className="flex items-center gap-2 border-b border-ink-900/8 px-4 py-3"><p className="min-w-0 flex-1 truncate font-display text-lg font-medium">{line.label || "Poste sans nom"}</p>
        <button type="button" aria-label="Fermer le détail" onClick={close} className="grid size-9 place-items-center rounded-lg hover:bg-ink-100"><X className="size-4" /></button></div>
      <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto px-4 py-4 text-sm">
        <label className="grid gap-1"><span className="font-medium">Poste</span><input className={field} value={line.label} onChange={(e) => p({ label: e.target.value })} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="grid min-w-0 gap-1"><span className="font-medium">Catégorie</span><select className={field} value={line.categoryId} onChange={(e) => p({ categoryId: e.target.value })}>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label className="grid min-w-0 gap-1"><span className="font-medium">Type de coût</span><select className={field} value={kindOf(line)} onChange={(e) => p({ kind: e.target.value as "fixe" | "variable" })} data-field="kind"><option value="fixe">Fixe</option><option value="variable">Variable</option></select></label>
        </div>

        <fieldset className="grid gap-2 rounded-xl bg-ink-50 p-3" data-field="forecast-mode">
          <legend className="sr-only">Calcul du prévisionnel</legend>
          <p className="font-medium">Prévisionnel</p>
          <select aria-label="Mode de calcul du prévisionnel" className={field} value={mode} onChange={(e) => set((y) => setForecastMode(y, line.id, e.target.value as "valeur"))}>
            <option value="valeur">Montant saisi</option><option value="qty">Quantité × prix unitaire</option>
            {(Object.keys(FORMULA_LABEL) as FormulaType[]).map((k) => <option key={k} value={k}>{FORMULA_LABEL[k].label}</option>)}
          </select>
          {mode === "valeur" && <DecIn label="Montant prévisionnel" value={line.forecast} onChange={(v) => p({ forecast: v ?? 0 })} suffix="€" />}
          {mode === "qty" && <div className="grid grid-cols-2 gap-2"><label className="grid gap-1 text-xs text-ink-600">Quantité<DecIn label="Quantité" value={line.qty} onChange={(v) => p({ qty: v ?? 0 })} /></label><label className="grid gap-1 text-xs text-ink-600">Prix unitaire<DecIn label="Prix unitaire" value={line.unitPrice} onChange={(v) => p({ unitPrice: v ?? 0 })} suffix="€" /></label></div>}
          {line.formula && <label className="grid gap-1 text-xs text-ink-600">{line.formula.type === "par-participant" ? `Montant par participant (${ctx.participants} participants prévus)` : line.formula.type === "pct-depenses" ? "Pourcentage du total des autres dépenses" : "Pourcentage des recettes d'inscription"}
            <DecIn label="Valeur de la formule" value={line.formula.value} onChange={(v) => p({ formula: { type: line.formula!.type, value: v ?? 0 } })} suffix={FORMULA_LABEL[line.formula.type].unit === "%" ? "%" : "€"} /></label>}
          <p className="flex items-center gap-2 text-ink-700">{r.computed && <Calculator className="size-4 text-pine-700" aria-hidden="true" />}<b className="tabular-nums">{eur(r.forecast)}</b>{forecastLabel(line) && <span className="text-xs text-ink-500">· {forecastLabel(line)}</span>}</p>
          {line.formula?.type === "pct-depenses" && <p className="text-xs text-ink-500">Calculé sur toutes les dépenses sauf les lignes « % du total des dépenses » (dont celle-ci).</p>}
          {line.formula?.type === "par-participant" && !ctx.participants && <p className="text-xs text-warn">Renseignez les participants prévus de chaque course sur la fiche événement.</p>}
        </fieldset>

        <section className="grid gap-2" data-field="payments">
          <div className="flex items-baseline justify-between"><p className="font-medium">{flow === "depense" ? "Règlements" : "Versements reçus"}</p><p className="text-xs text-ink-500">Réel {eur(r.actual)}{r.paidPct != null ? ` · ${fr(r.paidPct * 100, 0)} % réglé` : ""}</p></div>
          {line.payments?.length ? <ul className="grid gap-2">{line.payments.map((x) => <li key={x.id} className="grid grid-cols-[minmax(0,1fr)_7rem_2rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_6.5rem_8.5rem_2rem]">
            <input aria-label="Libellé du versement" className={clsx(field, "h-9")} value={x.label ?? ""} placeholder="Versement" onChange={(e) => set((y) => patchPayment(y, line.id, x.id, { label: e.target.value || undefined }))} />
            <DecIn label="Montant du versement" value={x.amount} onChange={(v) => set((y) => patchPayment(y, line.id, x.id, { amount: v ?? 0 }))} suffix="€" />
            <input type="date" aria-label="Date du versement" className={clsx(field, "order-last col-span-2 h-9 px-2 sm:order-none sm:col-span-1")} value={x.date ?? ""} onChange={(e) => set((y) => patchPayment(y, line.id, x.id, { date: e.target.value || undefined }))} />
            <button type="button" aria-label="Supprimer le versement" onClick={() => set((y) => removePayment(y, line.id, x.id))} className="grid size-8 place-items-center rounded-lg text-danger hover:bg-danger/10"><Trash2 className="size-4" /></button></li>)}</ul>
            : <p className="text-xs text-ink-500">Sans versement, le réel est le montant saisi dans le tableau. Dès qu&apos;un versement est ajouté, le réel devient leur somme (acompte, solde, versement 1/2…).</p>}
          <form className="grid grid-cols-[minmax(0,1fr)_7rem_2rem] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_6.5rem_8.5rem_2rem]" onSubmit={(e) => { e.preventDefault(); if (!pay.amount) return; set((y) => addPayment(y, line.id, { amount: pay.amount!, ...(pay.date ? { date: pay.date } : {}), ...(pay.label ? { label: pay.label } : {}) })); setPay({ date: "", label: "" }); }}>
            <input aria-label="Libellé du nouveau versement" className={clsx(field, "h-9")} placeholder={line.payments?.length ? "Solde" : "Acompte"} value={pay.label} onChange={(e) => setPay({ ...pay, label: e.target.value })} />
            <DecIn label="Montant du nouveau versement" value={pay.amount} onChange={(v) => setPay({ ...pay, amount: v })} suffix="€" />
            <input type="date" aria-label="Date du nouveau versement" className={clsx(field, "order-last col-span-2 h-9 px-2 sm:order-none sm:col-span-1")} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} />
            <button aria-label="Ajouter le versement" className="grid size-8 place-items-center rounded-lg bg-pine-600 text-white hover:bg-pine-700" data-action="ajouter-versement"><Plus className="size-4" /></button>
          </form>
        </section>

        <div className="grid grid-cols-2 gap-3">
          <label className="grid min-w-0 gap-1"><span className="font-medium">Statut</span><select className={field} value={line.status ?? "prevu"} onChange={(e) => p({ status: e.target.value as LineStatus })}>{(["prevu", "engage", "regle"] as LineStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[flow][s]}</option>)}</select></label>
          <label className="grid min-w-0 gap-1"><span className="font-medium">TVA</span><select className={field} value={line.vat ?? ""} onChange={(e) => p({ vat: e.target.value === "" ? undefined : Number(e.target.value) })} data-field="vat"><option value="">Non renseignée</option>{VAT_RATES.map((v) => <option key={v} value={v}>{String(v).replace(".", ",")} %</option>)}</select></label>
          <label className="grid min-w-0 gap-1"><span className="font-medium">Date prévue</span><input type="date" className={field} value={line.date ?? ""} onChange={(e) => p({ date: e.target.value || undefined })} /></label>
          <label className="grid min-w-0 gap-1"><span className="font-medium">{flow === "depense" ? "Fournisseur" : "Financeur"}</span><input className={field} value={line.party ?? ""} onChange={(e) => p({ party: e.target.value })} /></label>
        </div>
        <label className="grid gap-1"><span className="font-medium">Note</span><textarea rows={3} className={clsx(field, "h-auto py-2")} value={line.note ?? ""} onChange={(e) => p({ note: e.target.value })} /></label>
        {line.source?.startsWith("race:") && <p className="rounded-lg bg-ink-50 px-3 py-2 text-xs text-ink-600">Ligne générée depuis une course : « Générer les recettes d&apos;inscription » met à jour sa quantité et son prix.</p>}
      </div>
    </div>
  );
}

// ───────────────────────── Synthèse ─────────────────────────
export function SynthesisPanel({ s, t, b, set }: { s: BudgetSynthesis; t: BudgetTotals; b: BudgetModel; set: SetB }) {
  const ttc = b.mode !== "ht";
  const Card = ({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "over" | "ok" }) => (
    <div className="rounded-xl bg-white p-3 ring-1 ring-ink-900/8" data-synth={label}><p className="text-xs font-medium text-ink-500">{label}</p>
      <p className="mt-1 flex items-center gap-1 font-display text-xl font-medium tabular-nums" style={{ color: tone === "over" ? STATUS.over : undefined }}>{tone === "over" && <TriangleAlert className="size-4" aria-hidden="true" />}{tone === "ok" && <Check className="size-4" style={{ color: STATUS.ok }} aria-hidden="true" />}{value}</p>{sub && <p className="text-xs text-ink-500">{sub}</p>}</div>);
  return (
    <section aria-labelledby="synthese-titre" className="rounded-2xl bg-ink-50 p-4 ring-1 ring-ink-900/8" data-budget-synthesis>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 id="synthese-titre" className="text-xl font-medium">Synthèse</h2>
        <div role="group" aria-label="Montants saisis en" className="flex items-center gap-2 text-sm"><span className="text-ink-600">Montants saisis en</span><div data-seg className="flex rounded-lg bg-ink-200/70 p-1 font-medium">{(["ttc", "ht"] as const).map((m) => <button key={m} type="button" aria-pressed={(m === "ttc") === ttc} onClick={() => set((x) => ({ ...x, mode: m === "ht" ? "ht" : undefined }))} className={clsx("rounded-lg px-3 py-1", (m === "ttc") === ttc ? "bg-white shadow-sm" : "text-ink-500")} data-mode={m}>{m.toUpperCase()}</button>)}</div></div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">
        <Card label="Taux de couverture" value={pct(s.coverage.forecast)} sub={`réel ${pct(s.coverage.actual)} · recettes ÷ dépenses`} tone={s.coverage.forecast != null ? (s.coverage.forecast < 1 ? "over" : "ok") : undefined} />
        <Card label="Résultat par participant" value={s.resultPerParticipant.forecast == null ? "N/A" : eur(s.resultPerParticipant.forecast)} sub={s.participants ? `${s.participants} participants prévus` : "participants non renseignés"} />
        <Card label="Recettes d'inscription" value={eur(s.registration.forecast)} sub={`réel ${eur(s.registration.actual)}`} />
        <Card label="Recettes hors inscription" value={eur(s.other.forecast)} sub={`réel ${eur(s.other.actual)}`} />
        <Card label="Coûts fixes / variables" value={`${eur(s.fixed, true)} / ${eur(s.variable, true)}`} sub="dépenses prévues" />
        <Card label="Seuil d'équilibre" value={s.breakEven == null ? "N/A" : `${s.breakEven.toLocaleString("fr-FR")} part.`} sub={s.contribution == null ? "participants non renseignés" : s.contribution <= 0 ? `contribution par coureur ${eur(s.contribution)} ≤ 0` : `contribution ${eur(s.contribution)} par coureur`} tone={s.breakEven != null && s.participants ? (s.breakEven > s.participants ? "over" : "ok") : undefined} />
      </div>
      <p className="mt-2 text-xs text-ink-500">Seuil d&apos;équilibre = coûts fixes ÷ (recette moyenne d&apos;inscription par coureur − coût variable moyen par coureur). Une ligne est « variable » si elle dépend du nombre de coureurs (choix dans la colonne « Fixe / variable »).</p>
      <div className="relative mt-3 overflow-x-auto"><table className="w-full text-sm sm:min-w-[30rem]" data-vat-table>
        <thead><tr className="text-left text-xs text-ink-500"><th className="py-1 font-medium">Totaux</th><th className="py-1 text-right font-medium">Prévu HT</th><th className="py-1 text-right font-medium">Prévu TTC</th><th className="py-1 text-right font-medium">Réel HT</th><th className="py-1 text-right font-medium">Réel TTC</th></tr></thead>
        <tbody className="tabular-nums">{(["depenses", "recettes"] as const).map((k) => <tr key={k} className="border-t border-ink-200"><td className="py-2 font-medium">{k === "depenses" ? "Dépenses" : "Recettes"}</td>{[t.ht[k].forecast, t.ttc[k].forecast, t.ht[k].actual, t.ttc[k].actual].map((v, i) => <td key={i} className="py-2 text-right">{eur(v)}</td>)}</tr>)}</tbody>
      </table><p className="mt-1 text-xs text-ink-500">Converti avec le taux de TVA de chaque ligne (colonne « TVA ») ; une ligne sans taux est comptée sans TVA.</p></div>
    </section>
  );
}

// ───────────────────────── Plan de trésorerie ─────────────────────────
export function TreasuryPanel({ tr, hasDate }: { tr: { rows: TreasuryRow[]; undated: { planned: number; actual: number } } | null; hasDate: boolean }) {
  const signed = (v: number) => <span style={{ color: v < 0 ? STATUS.over : undefined }}>{v > 0 ? "+" : ""}{eur(v)}</span>;
  return (
    <section aria-labelledby="treso-titre" className="rounded-2xl bg-white p-4 shadow-card ring-1 ring-ink-900/8" data-budget-treasury>
      <h2 id="treso-titre" className="text-xl font-medium">Plan de trésorerie</h2>
      <p className="mt-1 text-sm text-ink-600">Par période autour du jour de course : flux prévus à la date de chaque ligne, flux réels à la date de chaque versement (ou de la ligne).</p>
      {!tr ? <p className="mt-3 rounded-lg bg-warn/10 px-3 py-2 text-sm">{hasDate ? "Date de l'événement invalide." : "Renseignez la date de l'événement pour calculer le plan de trésorerie."}</p> : <>
        {/* téléphone : une carte par période, prévu et réel côte à côte */}
        <ul className="mt-3 grid gap-2 md:hidden" data-treasury-cards>{tr.rows.map((r) => <li key={r.key} className={clsx("rounded-xl p-3 ring-1 ring-ink-900/8", r.key === "course" && "bg-pine-50")}>
          <p className="flex items-baseline justify-between gap-2"><b>{r.label}</b><span className="text-xs text-ink-500">{r.range.replace(/(\d{4})-(\d{2})-(\d{2})/g, "$3/$2/$1")}</span></p>
          <dl className="mt-2 grid grid-cols-[auto_1fr_1fr] gap-x-3 gap-y-1 text-sm tabular-nums">
            <dt className="text-xs text-ink-500" /><dd className="text-right text-xs font-medium text-ink-500">Prévu</dd><dd className="text-right text-xs font-medium text-ink-500">Réel</dd>
            <dt className="text-ink-600">Dépenses</dt><dd className="text-right">{r.planned.dep ? eur(r.planned.dep) : "—"}</dd><dd className="text-right">{r.actual.dep ? eur(r.actual.dep) : "—"}</dd>
            <dt className="text-ink-600">Recettes</dt><dd className="text-right">{r.planned.rec ? eur(r.planned.rec) : "—"}</dd><dd className="text-right">{r.actual.rec ? eur(r.actual.rec) : "—"}</dd>
            <dt className="text-ink-600">Net</dt><dd className="text-right">{signed(r.planned.net)}</dd><dd className="text-right">{signed(r.actual.net)}</dd>
            <dt className="font-medium">Cumul</dt><dd className="text-right font-medium">{signed(r.planned.cum)}</dd><dd className="text-right font-medium">{signed(r.actual.cum)}</dd>
          </dl></li>)}</ul>
        <div className="relative mt-3 hidden overflow-x-auto md:block"><table className="w-full min-w-[44rem] border-separate border-spacing-0 text-sm" data-treasury-table>
          <thead><tr className="text-xs text-ink-500"><th className="py-2 text-left font-medium" rowSpan={2}>Période</th><th className="border-b border-ink-900/8 py-1 text-center font-medium" colSpan={4}>Prévu</th><th className="border-b border-ink-900/8 py-1 text-center font-medium" colSpan={4}>Réel</th></tr>
            <tr className="text-xs text-ink-500">{["Dépenses", "Recettes", "Net", "Cumul", "Dépenses", "Recettes", "Net", "Cumul"].map((h, i) => <th key={i} className={clsx("py-1 text-right font-medium", i === 4 && "pl-4")}>{h}</th>)}</tr></thead>
          <tbody className="tabular-nums">{tr.rows.map((r) => <tr key={r.key} className={clsx(r.key === "course" && "bg-pine-50")} data-period={r.key}>
            <td className="border-t border-ink-900/8 py-2 pr-2"><b>{r.label}</b><span className="block text-xs text-ink-500">{r.range.replace(/(\d{4})-(\d{2})-(\d{2})/g, "$3/$2/$1")}</span></td>
            <td className="border-t border-ink-900/8 text-right">{r.planned.dep ? eur(r.planned.dep) : "—"}</td><td className="border-t border-ink-900/8 text-right">{r.planned.rec ? eur(r.planned.rec) : "—"}</td><td className="border-t border-ink-900/8 text-right">{signed(r.planned.net)}</td><td className="border-t border-ink-900/8 text-right font-medium">{signed(r.planned.cum)}</td>
            <td className="border-t border-ink-900/8 pl-4 text-right">{r.actual.dep ? eur(r.actual.dep) : "—"}</td><td className="border-t border-ink-900/8 text-right">{r.actual.rec ? eur(r.actual.rec) : "—"}</td><td className="border-t border-ink-900/8 text-right">{signed(r.actual.net)}</td><td className="border-t border-ink-900/8 text-right font-medium">{signed(r.actual.cum)}</td>
          </tr>)}</tbody>
        </table></div>
        {(tr.undated.planned !== 0 || tr.undated.actual !== 0) && <p className="mt-2 text-xs text-ink-500">Sans date (hors cumul) : prévu {signed(tr.undated.planned)}, réel {signed(tr.undated.actual)}. Datez les lignes pour les placer dans le plan.</p>}
      </>}
    </section>
  );
}

// ───────────────────────── Stockage ─────────────────────────
export function StorageNotice({ onBackup }: { onBackup: () => void }) {
  const sync = useSync();
  const on = sync.status !== "off";
  return (
    <div className={clsx("mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3 py-2 text-sm", on && sync.status !== "error" ? "bg-pine-50 text-pine-900" : "bg-warn/10 text-ink-800")} data-storage-notice>
      {on ? <Cloud className="size-4 shrink-0" aria-hidden="true" /> : <CloudOff className="size-4 shrink-0" aria-hidden="true" />}
      <p className="min-w-[min(100%,16rem)] flex-1">{!on ? <><b>Données stockées dans ce navigateur.</b> Elles ne sont pas sauvegardées ailleurs : effacer les données du site ou changer d&apos;appareil les fait perdre. Exportez une sauvegarde régulièrement.</>
        : sync.status === "error" ? <><b>Synchronisation en échec</b> ({sync.error}). Les données restent dans ce navigateur.</>
        : <><b>Données stockées dans ce navigateur et synchronisées avec votre compte</b>{sync.lastSync ? ` · dernière synchronisation ${new Date(sync.lastSync).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : ""}.</>}</p>
      {on && <button type="button" onClick={() => void sync.syncNow()} disabled={sync.status === "syncing"} className="inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline disabled:opacity-50"><RefreshCw className={clsx("size-4", sync.status === "syncing" && "animate-spin")} />Synchroniser</button>}
      <button type="button" onClick={onBackup} className="font-medium underline underline-offset-2" data-action="sauvegarde-json">Exporter une sauvegarde</button>
    </div>
  );
}
