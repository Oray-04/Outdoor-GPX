"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { TriangleAlert } from "lucide-react";
import { budgetTotals, timeline, undatedActual, type BudgetContext, type BudgetModel, type Flow } from "@/lib/budget";

/**
 * Graphiques du budget, calculés à partir du tableau (mis à jour à chaque saisie).
 * Palette catégorielle de référence, teintes attribuées dans un ordre fixe à chaque catégorie (jamais au rang) ;
 * au-delà de 7 catégories, le reste est regroupé dans « Autres ». Une seule échelle par graphique.
 */
export const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const OTHER = "#9aa39f", GRID = "#e3e7e1", INK2 = "#55655e", FORECAST = SERIES[0], ACTUAL = SERIES[1];
export const STATUS = { over: "#c0362c", short: "#b7791f", ok: "#1e7a58" };
export const eur = (n: number, compact = false) => (compact && Math.abs(n) >= 10000 ? `${(n / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} k€` : n.toLocaleString("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: Number.isInteger(n) ? 0 : 2 }));
/** Couleur d'une catégorie : rang fixe dans la liste de son type (dépenses / recettes). */
export const categoryColor = (b: BudgetModel, id: string) => { const c = b.categories.find((x) => x.id === id); if (!c) return OTHER; const i = b.categories.filter((x) => x.flow === c.flow).indexOf(c); return i < 7 ? SERIES[i] : OTHER; };

/** Pas de graduation « rond » : 1, 2, 2,5 ou 5 × une puissance de 10. */
const niceStep = (v: number) => { const p = 10 ** Math.floor(Math.log10(Math.max(1, v))), f = v / p; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p; };

function useWidth() {
  const ref = useRef<HTMLDivElement>(null); const [w, setW] = useState(0);
  useEffect(() => { const el = ref.current; if (!el) return; const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth); return () => ro.disconnect(); }, []);
  return { ref, w };
}
const Seg = <T extends string>({ value, onChange, items, label }: { value: T; onChange: (v: T) => void; items: [T, string][]; label: string }) => (
  <div role="group" aria-label={label} data-seg className="flex rounded-lg bg-ink-100 p-1 text-xs font-medium">{items.map(([k, l]) => <button key={k} type="button" aria-pressed={value === k} onClick={() => onChange(k)} className={clsx("rounded-lg px-3 py-1 transition-[color,background-color,border-color,opacity,transform]", value === k ? "bg-white text-ink-900 shadow-sm" : "text-ink-500 hover:text-ink-800")}>{l}</button>)}</div>
);
const Panel = ({ title, sub, controls, children, id }: { title: string; sub?: string; controls?: React.ReactNode; children: React.ReactNode; id: string }) => (
  <section aria-labelledby={id} className="min-w-0 rounded-3xl bg-white p-4 shadow-card ring-1 ring-ink-900/8 sm:p-5" data-budget-chart={id}>
    <div className="mb-3 flex flex-wrap items-start justify-between gap-2"><div><h3 id={id} className="font-semibold text-ink-900">{title}</h3>{sub && <p className="text-xs text-ink-500">{sub}</p>}</div>{controls}</div>
    {children}
  </section>
);
const Tip = ({ x, y, children, w }: { x: number; y: number; w: number; children: React.ReactNode }) => (
  <div role="tooltip" className="pointer-events-none absolute z-10 rounded-lg bg-ink-950/95 px-3 py-2 text-xs text-white shadow-lift" style={{ left: Math.min(Math.max(8, x), w - 180), top: Math.max(0, y - 8), transform: "translateY(-100%)", width: "max-content", maxWidth: 220 }}>{children}</div>
);

/** Répartition par catégorie (anneau), dépenses ou recettes, prévu ou réel. */
export function ShareChart({ b, ctx }: { b: BudgetModel; ctx?: BudgetContext }) {
  const [flow, setFlow] = useState<Flow>("depense"); const [k, setK] = useState<"forecast" | "actual">("forecast"); const [hi, setHi] = useState<string | null>(null);
  const t = useMemo(() => budgetTotals(b, ctx), [b, ctx]);
  const cats = t.categories.filter((c) => c.category.flow === flow);
  const slices = useMemo(() => {
    const main = cats.slice(0, 7).map((c) => ({ id: c.category.id, name: c.category.name, value: c[k], color: categoryColor(b, c.category.id) }));
    const rest = cats.slice(7).reduce((s, c) => s + c[k], 0);
    return [...main, ...(rest > 0 ? [{ id: "autres", name: "Autres catégories", value: rest, color: OTHER }] : [])].filter((s) => s.value > 0);
  }, [cats, k, b]);
  const total = slices.reduce((s, x) => s + x.value, 0), R = 70, r = 46, C = 90;
  let a0 = -Math.PI / 2; const gap = slices.length > 1 ? 0.025 : 0;
  const arcs = slices.map((s) => { const a = (s.value / total) * Math.PI * 2, from = a0 + gap / 2, to = a0 + a - gap / 2; a0 += a; const large = to - from > Math.PI ? 1 : 0, p = (rr: number, ang: number) => `${C + rr * Math.cos(ang)},${C + rr * Math.sin(ang)}`;
    return { ...s, d: slices.length === 1 ? `M${C - R},${C}a${R},${R} 0 1,0 ${2 * R},0a${R},${R} 0 1,0 ${-2 * R},0M${C - r},${C}a${r},${r} 0 1,1 ${2 * r},0a${r},${r} 0 1,1 ${-2 * r},0` : `M${p(R, from)}A${R},${R} 0 ${large} 1 ${p(R, to)}L${p(r, to)}A${r},${r} 0 ${large} 0 ${p(r, from)}Z` }; });
  const h = slices.find((s) => s.id === hi);
  return (
    <Panel id="ch-repartition" title={flow === "depense" ? "Répartition des dépenses" : "Répartition des recettes"} sub={k === "forecast" ? "Montants prévisionnels" : "Montants réels"}
      controls={<div className="flex flex-wrap gap-2"><Seg label="Type" value={flow} onChange={setFlow} items={[["depense", "Dépenses"], ["recette", "Recettes"]]} /><Seg label="Montants" value={k} onChange={setK} items={[["forecast", "Prévu"], ["actual", "Réel"]]} /></div>}>
      {!total ? <p className="grid h-44 place-items-center rounded-2xl bg-ink-50 text-sm text-ink-500">Aucun montant {k === "forecast" ? "prévisionnel" : "réel"} saisi.</p> : (
        <div className="grid items-center gap-4 sm:grid-cols-[180px_minmax(0,1fr)]">
          <svg viewBox="0 0 180 180" className="mx-auto w-full max-w-[180px]" role="img" aria-label={`Répartition : ${slices.map((s) => `${s.name} ${Math.round((s.value / total) * 100)} %`).join(", ")}`}>
            {arcs.map((s) => <path key={s.id} d={s.d} fill={s.color} fillRule="evenodd" opacity={hi && hi !== s.id ? 0.35 : 1} stroke="#fff" strokeWidth={hi === s.id ? 2 : 0} onMouseEnter={() => setHi(s.id)} onMouseLeave={() => setHi(null)} className="cursor-pointer transition-opacity" />)}
            <text x={C} y={C - 4} textAnchor="middle" fontSize="15" fontWeight="700" fill="#0d1b17">{eur(h ? h.value : total, true)}</text>
            <text x={C} y={C + 13} textAnchor="middle" fontSize="10" fill={INK2}>{h ? `${Math.round((h.value / total) * 100)} %` : "total"}</text>
          </svg>
          <ul className="grid gap-1 text-sm" aria-label="Légende">{slices.map((s) => <li key={s.id} onMouseEnter={() => setHi(s.id)} onMouseLeave={() => setHi(null)} className={clsx("flex items-center gap-2 rounded-lg px-2 py-1", hi === s.id && "bg-ink-50")}>
            <i className="size-2.5 shrink-0 rounded-sm" style={{ background: s.color }} /><span className="min-w-0 flex-1 truncate text-ink-800">{s.name}</span><span className="tabular-nums text-ink-500">{Math.round((s.value / total) * 100)} %</span><b className="w-20 text-right tabular-nums text-ink-900">{eur(s.value, true)}</b></li>)}</ul>
        </div>)}
    </Panel>
  );
}

/** Prévu et réel par catégorie (barres horizontales groupées), écarts et dépassements signalés. */
export function CompareChart({ b, ctx }: { b: BudgetModel; ctx?: BudgetContext }) {
  const [flow, setFlow] = useState<Flow>("depense"); const [tip, setTip] = useState<{ x: number; y: number; id: string } | null>(null);
  const { ref, w } = useWidth();
  const cats = budgetTotals(b, ctx).categories.filter((c) => c.category.flow === flow && (c.forecast || c.actual));
  const W = Math.max(280, w), labelW = Math.min(150, W * 0.36), right = 74, barH = 9, rowH = 34, H = cats.length * rowH + 22;
  const raw = Math.max(1, ...cats.flatMap((c) => [c.forecast, c.actual])), step = niceStep(raw / 2), max = step * Math.ceil(raw / step), x = (v: number) => (v / max) * (W - labelW - right - 8);
  const sel = cats.find((c) => c.category.id === tip?.id);
  return (
    <Panel id="ch-comparaison" title="Prévu et réel par catégorie" sub={flow === "depense" ? "Un réel au-dessus du prévu est un dépassement" : "Un réel encaissé en dessous du prévu est un manque"} controls={<Seg label="Type" value={flow} onChange={setFlow} items={[["depense", "Dépenses"], ["recette", "Recettes"]]} />}>
      <div className="mb-2 flex flex-wrap gap-4 text-xs text-ink-600" aria-label="Légende"><span className="inline-flex items-center gap-2"><i className="h-2 w-4 rounded-sm" style={{ background: FORECAST }} />Prévisionnel</span><span className="inline-flex items-center gap-2"><i className="h-2 w-4 rounded-sm" style={{ background: ACTUAL }} />Réel</span></div>
      <div ref={ref} className="relative">
        {!cats.length ? <p className="grid h-32 place-items-center rounded-2xl bg-ink-50 text-sm text-ink-500">Aucun montant saisi.</p> : w > 0 && (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={cats.map((c) => `${c.category.name} : prévu ${eur(c.forecast)}, réel ${eur(c.actual)}`).join(" ; ")} onMouseLeave={() => setTip(null)}>
            {Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step).map((v) => <line key={v} x1={labelW + x(v)} x2={labelW + x(v)} y1={0} y2={H - 18} stroke={GRID} />)}
            {Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step).map((v, i, arr) => <text key={v} x={labelW + x(v)} y={H - 4} fontSize="10" textAnchor={i === 0 ? "start" : i === arr.length - 1 ? "end" : "middle"} fill={INK2}>{eur(v, true)}</text>)}
            {cats.map((c, i) => { const y0 = i * rowH + 4, over = flow === "depense" ? c.actual > c.forecast + 0.004 : c.alerts > 0; return (
              <g key={c.category.id} onMouseEnter={(e) => { const box = (e.currentTarget.ownerSVGElement as SVGSVGElement).getBoundingClientRect(); setTip({ x: e.clientX - box.left, y: e.clientY - box.top, id: c.category.id }); }} className="cursor-default">
                <rect x={0} y={y0 - 3} width={W} height={rowH - 2} fill={tip?.id === c.category.id ? "#f4f6f3" : "transparent"} rx={6} />
                <text x={labelW - 8} y={y0 + 14} fontSize="12" textAnchor="end" fill="#0d1b17">{c.category.name.length > 22 ? c.category.name.slice(0, 21) + "…" : c.category.name}</text>
                <rect x={labelW} y={y0 + 2} width={Math.max(c.forecast ? 2 : 0, x(c.forecast))} height={barH} rx={3} fill={FORECAST} />
                <rect x={labelW} y={y0 + 2 + barH + 2} width={Math.max(c.actual ? 2 : 0, x(c.actual))} height={barH} rx={3} fill={ACTUAL} />
                <text x={W - right + 6} y={y0 + 15} fontSize="11" fontWeight="600" fill={over ? STATUS.over : INK2}>{over ? "▲ " : ""}{c.diff >= 0 ? "+" : ""}{eur(c.diff, true)}</text>
              </g>); })}
          </svg>)}
        {tip && sel && <Tip x={tip.x} y={tip.y} w={W}><b>{sel.category.name}</b><br />Prévu : {eur(sel.forecast)}<br />Réel : {eur(sel.actual)}<br />Écart : {sel.diff >= 0 ? "+" : ""}{eur(sel.diff)}{sel.rate != null ? ` (${Math.round(sel.rate * 100)} % réalisé)` : ""}</Tip>}
      </div>
    </Panel>
  );
}

/** Évolution : cumul des montants réels datés, comparés aux totaux prévisionnels (une seule échelle en euros). */
export function TimelineChart({ b, ctx }: { b: BudgetModel; ctx?: BudgetContext }) {
  const pts = useMemo(() => timeline(b), [b]); const t = useMemo(() => budgetTotals(b, ctx), [b, ctx]); const undated = undatedActual(b);
  const { ref, w } = useWidth(); const [hv, setHv] = useState<number | null>(null);
  const W = Math.max(280, w), H = 220, M = { l: 66, r: 14, t: 14, b: 26 };
  const days = pts.map((p) => Date.parse(p.date)), d0 = Math.min(...days), d1 = Math.max(...days, d0 + 86400000);
  const raw = Math.max(1, t.depenses.forecast, t.recettes.forecast, ...pts.map((p) => Math.max(p.depenses, p.recettes))), step = niceStep(raw / 4), max = step * Math.ceil((raw * 1.04) / step);
  const X = (d: number) => M.l + ((d - d0) / (d1 - d0)) * (W - M.l - M.r), Y = (v: number) => H - M.b - (v / max) * (H - M.t - M.b);
  const path = (k: "depenses" | "recettes") => pts.map((p, i) => `${i ? "L" : "M"}${X(Date.parse(p.date)).toFixed(1)},${Y(i ? pts[i - 1][k] : 0).toFixed(1)}L${X(Date.parse(p.date)).toFixed(1)},${Y(p[k]).toFixed(1)}`).join("");
  const fmtD = (d: number) => new Date(d).toLocaleDateString("fr-FR", { day: "numeric", month: "short" });
  const yt = Array.from({ length: Math.round(max / step) + 1 }, (_, i) => i * step), p = hv != null ? pts[hv] : null;
  return (
    <Panel id="ch-evolution" title="Évolution du budget" sub="Cumul des dépenses et recettes réelles, selon leur date ; tirets : totaux prévisionnels">
      <div className="mb-2 flex flex-wrap gap-4 text-xs text-ink-600" aria-label="Légende"><span className="inline-flex items-center gap-2"><i className="h-0.5 w-4" style={{ background: ACTUAL }} />Dépenses réelles</span><span className="inline-flex items-center gap-2"><i className="h-0.5 w-4" style={{ background: FORECAST }} />Recettes réelles</span><span className="inline-flex items-center gap-2"><i className="w-4 border-t-2 border-dashed border-ink-400" />Prévisionnel</span></div>
      <div ref={ref} className="relative">
        {pts.length === 0 ? <p className="grid h-40 place-items-center rounded-2xl bg-ink-50 p-4 text-center text-sm text-ink-500">Saisissez une date et un montant réel sur vos lignes pour suivre l&apos;évolution.</p> : w > 0 && (
          <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Au ${fmtD(d1)} : dépenses réelles ${eur(pts.at(-1)!.depenses)}, recettes réelles ${eur(pts.at(-1)!.recettes)}`}
            onMouseMove={(e) => { const box = e.currentTarget.getBoundingClientRect(), mx = e.clientX - box.left; let bi = 0, bd = Infinity; pts.forEach((q, i) => { const d = Math.abs(X(Date.parse(q.date)) - mx); if (d < bd) { bd = d; bi = i; } }); setHv(bi); }} onMouseLeave={() => setHv(null)}>
            {yt.map((v) => <g key={v}><line x1={M.l} x2={W - M.r} y1={Y(v)} y2={Y(v)} stroke={GRID} /><text x={M.l - 6} y={Y(v) + 4} fontSize="10" textAnchor="end" fill={INK2}>{eur(v, true)}</text></g>)}
            <text x={M.l} y={H - 6} fontSize="10" fill={INK2}>{fmtD(d0)}</text><text x={W - M.r} y={H - 6} fontSize="10" textAnchor="end" fill={INK2}>{fmtD(d1)}</text>
            {t.depenses.forecast > 0 && <line x1={M.l} x2={W - M.r} y1={Y(t.depenses.forecast)} y2={Y(t.depenses.forecast)} stroke={ACTUAL} strokeWidth={1.5} strokeDasharray="5 4" />}
            {t.recettes.forecast > 0 && <line x1={M.l} x2={W - M.r} y1={Y(t.recettes.forecast)} y2={Y(t.recettes.forecast)} stroke={FORECAST} strokeWidth={1.5} strokeDasharray="5 4" />}
            <path d={path("recettes")} fill="none" stroke={FORECAST} strokeWidth={2} strokeLinejoin="round" />
            <path d={path("depenses")} fill="none" stroke={ACTUAL} strokeWidth={2} strokeLinejoin="round" />
            {p && <><line x1={X(Date.parse(p.date))} x2={X(Date.parse(p.date))} y1={M.t} y2={H - M.b} stroke="#0d1b17" strokeOpacity={0.25} />
              <circle cx={X(Date.parse(p.date))} cy={Y(p.recettes)} r={4.5} fill={FORECAST} stroke="#fff" strokeWidth={2} /><circle cx={X(Date.parse(p.date))} cy={Y(p.depenses)} r={4.5} fill={ACTUAL} stroke="#fff" strokeWidth={2} /></>}
          </svg>)}
        {p && <Tip x={X(Date.parse(p.date))} y={Y(Math.max(p.depenses, p.recettes))} w={W}><b>{new Date(p.date).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}</b><br />Dépenses cumulées : {eur(p.depenses)}<br />Recettes cumulées : {eur(p.recettes)}<br />Solde : {eur(p.recettes - p.depenses)}</Tip>}
      </div>
      {undated > 0 && <p className="mt-2 flex items-center gap-2 text-xs text-ink-500"><TriangleAlert className="size-4 text-warn" />{eur(undated)} de montants réels sans date ne figurent pas dans l&apos;évolution.</p>}
    </Panel>
  );
}
