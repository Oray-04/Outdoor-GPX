import { totalParticipants, type EventModel, type Race } from "./events";
import { BUDGET_LINES } from "./race-prep";

/**
 * Budget de l'événement : postes de dépenses et de recettes regroupés par catégories.
 * Chaque ligne a un prévisionnel (saisi, quantité × prix unitaire, ou formule) et un réel (saisi, ou somme des versements).
 * Enregistré avec l'événement (sur l'appareil, et dans le compte s'il y en a un).
 */
export type Flow = "depense" | "recette";
/** Avancement d'une ligne : prévu → engagé (commandé / promis) → réglé (payé / encaissé). */
export type LineStatus = "prevu" | "engage" | "regle";
export type CostKind = "fixe" | "variable";
/** Prévisionnel calculé : % des dépenses, % des recettes d'inscription, ou montant par participant. */
export type FormulaType = "pct-depenses" | "pct-inscriptions" | "par-participant";
export interface LineFormula { type: FormulaType; value: number }
export interface Payment { id: string; amount: number; date?: string; label?: string }
export interface BudgetCategory { id: string; name: string; flow: Flow; /** recettes d'inscription (base des formules « % des inscriptions » et du seuil d'équilibre) */ registration?: boolean }
export interface BudgetColumn { id: string; name: string; kind: "texte" | "nombre" }
export interface BudgetLine {
  id: string; categoryId: string; label: string;
  /** prévisionnel saisi ; ignoré si `qty` × `unitPrice` ou `formula` est défini */
  forecast: number;
  /** réel saisi ; ignoré s'il y a des versements */
  actual: number;
  qty?: number; unitPrice?: number; formula?: LineFormula;
  kind?: CostKind;
  /** taux de TVA (%) : 0, 5,5, 10 ou 20 */
  vat?: number;
  payments?: Payment[];
  date?: string; status?: LineStatus; party?: string; note?: string;
  extra?: Record<string, string | number>;
  /** ligne générée automatiquement (ex. « race:<id> » pour les inscriptions d'une course) */
  source?: string;
}
export type BuiltinColumn = "qty" | "unitPrice" | "kind" | "vat" | "paid" | "date" | "status" | "party" | "note";
export interface BudgetModel {
  v: 1; categories: BudgetCategory[]; lines: BudgetLine[]; columns: BudgetColumn[]; hidden?: BuiltinColumn[];
  /** les montants saisis sont-ils TTC (par défaut) ou HT ? */
  mode?: "ttc" | "ht";
  updatedAt?: number;
}
/** Contexte de calcul tiré de l'événement. */
export interface BudgetContext { participants: number }
/** Participants totaux de l'événement (somme des courses, sinon effectif global) — les mêmes que pour le coût par participant. */
export const budgetContext = (ev: Pick<EventModel, "races" | "prep">): BudgetContext => ({ participants: totalParticipants(ev) ?? 0 });

export const FLOW_LABEL: Record<Flow, { plural: string; one: string }> = { depense: { plural: "Dépenses", one: "dépense" }, recette: { plural: "Recettes", one: "recette" } };
export const STATUS_LABEL: Record<Flow, Record<LineStatus, string>> = {
  depense: { prevu: "Prévu", engage: "Engagé", regle: "Payé" },
  recette: { prevu: "Prévu", engage: "Confirmé", regle: "Encaissé" },
};
export const BUILTIN_COLUMNS: Record<BuiltinColumn, string> = { qty: "Quantité", unitPrice: "Prix unitaire", kind: "Fixe / variable", vat: "TVA", paid: "% réglé", date: "Date", status: "Statut", party: "Fournisseur / financeur", note: "Note" };
export const VAT_RATES = [0, 5.5, 10, 20];
export const FORMULA_LABEL: Record<FormulaType, { label: string; unit: string }> = {
  "pct-depenses": { label: "% du total des dépenses", unit: "%" },
  "pct-inscriptions": { label: "% des recettes d'inscription", unit: "%" },
  "par-participant": { label: "Participants × montant", unit: "€ / participant" },
};

let seq = 0;
export const bid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Montant d'inscription d'une course : tarif numérique, sinon premier nombre du texte « tarif / note ». */
export function feeAmount(fee?: string): number | null {
  const m = fee?.replace(/\s/g, "").match(/(\d+(?:[.,]\d{1,2})?)/);
  return m ? Number(m[1].replace(",", ".")) : null;
}
export const raceFee = (r: Pick<Race, "price" | "fee">): number | null => (r.price != null && r.price >= 0 ? r.price : feeAmount(r.fee));

// ── Budget de départ ──
const DEFAULT_CATEGORIES: [string, string, Flow][] = [
  ["securite", "Sécurité et secours", "depense"], ["parcours", "Parcours et balisage", "depense"], ["chrono", "Chronométrage et dossards", "depense"],
  ["ravitos", "Ravitaillements", "depense"], ["recompenses", "Récompenses et lots", "depense"], ["communication", "Communication et imprimés", "depense"],
  ["logistique", "Logistique et aménagements", "depense"], ["admin", "Assurance et administratif", "depense"], ["accueil", "Accueil et réceptions", "depense"],
  ["autres-dep", "Autres dépenses", "depense"],
  ["inscriptions", "Inscriptions", "recette"], ["subventions", "Subventions", "recette"], ["partenaires", "Partenaires et mécénat", "recette"],
  ["ventes", "Buvette et ventes", "recette"], ["autres-rec", "Autres recettes", "recette"],
];
const LEGACY_TO_CATEGORY: Record<string, string> = { medical: "securite", securite: "securite", parcours: "parcours", dossards: "chrono", chrono: "chrono", recompenses: "recompenses", imprimes: "communication", zones: "logistique", ravitos: "ravitos", communication: "communication", receptions: "accueil", assurance: "admin", autres: "autres-dep" };
/** Catégories types, postes de l'ancien budget (montants repris) et inscriptions par course (participants × tarif). */
export function defaultBudget(ev: Pick<EventModel, "races" | "prep">): BudgetModel {
  const categories: BudgetCategory[] = DEFAULT_CATEGORIES.map(([id, name, flow]) => ({ id, name, flow, ...(id === "inscriptions" ? { registration: true } : {}) }));
  const legacy = ev.prep?.budget ?? {};
  const lines: BudgetLine[] = BUDGET_LINES.map((l) => ({ id: bid("l"), categoryId: LEGACY_TO_CATEGORY[l.id] ?? "autres-dep", label: l.label, forecast: Math.max(0, Number(legacy[l.id]) || 0), actual: 0, status: "prevu" as const }));
  return syncRegistrations({ v: 1, categories, lines, columns: [], hidden: ["vat"] }, ev.races).budget;
}

/**
 * Crée ou met à jour, dans la catégorie « Inscriptions », une ligne par course : quantité = participants, prix unitaire = tarif.
 * Les lignes existantes d'une course (même source) sont mises à jour, jamais dupliquées ; les autres lignes ne sont pas touchées.
 */
export function syncRegistrations(b: BudgetModel, races: Race[]): { budget: BudgetModel; created: number; updated: number; skipped: string[] } {
  let cats = b.categories, cat = cats.find((c) => c.registration) ?? cats.find((c) => c.flow === "recette" && /inscription/i.test(c.name));
  if (!cat) { cat = { id: bid("c"), name: "Inscriptions", flow: "recette", registration: true }; cats = [...cats, cat]; }
  else if (!cat.registration) cats = cats.map((c) => (c.id === cat!.id ? { ...c, registration: true } : c));
  let lines = [...b.lines], created = 0, updated = 0; const skipped: string[] = [];
  for (const r of races) {
    const fee = raceFee(r), n = r.participants ?? 0, source = `race:${r.id}`, i = lines.findIndex((l) => l.source === source);
    if (fee == null || n <= 0) { skipped.push(r.label); if (i < 0) { lines.push({ id: bid("l"), categoryId: cat.id, label: `Inscriptions — ${r.label}`, forecast: 0, actual: 0, status: "prevu", kind: "variable", source, note: "Renseignez le tarif et les participants de la course" }); created++; } continue; }
    const patch = { label: `Inscriptions — ${r.label}`, qty: n, unitPrice: fee, kind: "variable" as const, note: undefined };
    if (i >= 0) { lines[i] = { ...lines[i], ...patch, categoryId: lines[i].categoryId }; updated++; }
    else { lines.push({ id: bid("l"), categoryId: cat.id, forecast: 0, actual: 0, status: "prevu", source, ...patch }); created++; }
  }
  return { budget: { ...b, categories: cats, lines }, created, updated, skipped };
}

// ── Nettoyage (données synchronisées, anciennes ou importées) ──
const num = (x: unknown) => { const n = Number(x); return Number.isFinite(n) ? r2(n) : 0; };
const optNum = (x: unknown) => (x === "" || x == null ? undefined : Number.isFinite(Number(x)) ? r2(Number(x)) : undefined);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export function normalizeBudget(raw: unknown): BudgetModel | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Partial<BudgetModel>;
  const categories = (Array.isArray(r.categories) ? r.categories : []).filter((c): c is BudgetCategory => !!c && typeof c.id === "string" && (c.flow === "depense" || c.flow === "recette"))
    .map((c) => ({ id: c.id, name: String(c.name ?? "").slice(0, 80), flow: c.flow, ...(c.registration || (c.id === "inscriptions" && c.flow === "recette") ? { registration: true } : {}) }));
  const cats = new Set(categories.map((c) => c.id));
  const columns = (Array.isArray(r.columns) ? r.columns : []).filter((c): c is BudgetColumn => !!c && typeof c.id === "string").map((c) => ({ id: c.id, name: String(c.name ?? "").slice(0, 40), kind: c.kind === "nombre" ? "nombre" as const : "texte" as const }));
  const lines = (Array.isArray(r.lines) ? r.lines : []).filter((l): l is BudgetLine => !!l && typeof l.id === "string" && cats.has(l.categoryId)).map((l) => {
    const qty = optNum(l.qty), unitPrice = optNum(l.unitPrice), vat = optNum(l.vat);
    const f = l.formula && typeof l.formula === "object" && l.formula.type in FORMULA_LABEL && Number.isFinite(Number(l.formula.value)) ? { type: l.formula.type, value: r2(Number(l.formula.value)) } : undefined;
    const payments = (Array.isArray(l.payments) ? l.payments : []).filter((p): p is Payment => !!p && Number.isFinite(Number(p.amount))).map((p) => ({ id: typeof p.id === "string" ? p.id : bid("p"), amount: r2(Number(p.amount)), ...(typeof p.date === "string" && ISO.test(p.date) ? { date: p.date } : {}), ...(typeof p.label === "string" && p.label ? { label: p.label.slice(0, 80) } : {}) }));
    return {
      id: l.id, categoryId: l.categoryId, label: String(l.label ?? "").slice(0, 160), forecast: num(l.forecast), actual: num(l.actual),
      ...(qty != null ? { qty } : {}), ...(unitPrice != null ? { unitPrice } : {}), ...(f ? { formula: f } : {}),
      ...(l.kind === "fixe" || l.kind === "variable" ? { kind: l.kind } : {}), ...(vat != null && vat >= 0 && vat <= 100 ? { vat } : {}),
      ...(payments.length ? { payments } : {}),
      ...(typeof l.date === "string" && ISO.test(l.date) ? { date: l.date } : {}),
      ...(l.status === "prevu" || l.status === "engage" || l.status === "regle" ? { status: l.status } : {}),
      ...(typeof l.party === "string" ? { party: l.party.slice(0, 120) } : {}), ...(typeof l.note === "string" ? { note: l.note.slice(0, 500) } : {}),
      ...(typeof l.source === "string" ? { source: l.source.slice(0, 80) } : {}),
      ...(l.extra && typeof l.extra === "object" ? { extra: Object.fromEntries(Object.entries(l.extra).filter(([k]) => columns.some((c) => c.id === k)).map(([k, v]) => [k, typeof v === "number" ? v : String(v).slice(0, 200)])) } : {}),
    };
  });
  const hidden = (Array.isArray(r.hidden) ? r.hidden : []).filter((h): h is BuiltinColumn => h in BUILTIN_COLUMNS);
  return { v: 1, categories, lines, columns, hidden, ...(r.mode === "ht" ? { mode: "ht" as const } : {}), updatedAt: typeof r.updatedAt === "number" ? r.updatedAt : undefined };
}
/** Budget de l'événement, ou budget de départ s'il n'en a pas encore. */
export const budgetOf = (ev: Pick<EventModel, "races" | "prep" | "budget">): BudgetModel => normalizeBudget(ev.budget) ?? defaultBudget(ev);

// ── Résolution des lignes : prévisionnel calculé, réel, écart, alerte ──
export const flowOf = (b: BudgetModel, l: BudgetLine): Flow => b.categories.find((c) => c.id === l.categoryId)?.flow ?? "depense";
export const isRegistration = (b: BudgetModel, l: BudgetLine) => !!b.categories.find((c) => c.id === l.categoryId)?.registration;
export const kindOf = (l: BudgetLine): CostKind => l.kind ?? (l.formula?.type === "par-participant" ? "variable" : "fixe");
export interface ResolvedLine {
  forecast: number; actual: number;
  /** comment le prévisionnel est obtenu */
  computed: "qty" | FormulaType | null;
  /** un réel est saisi, des versements existent, ou la ligne est engagée / réglée */
  engaged: boolean;
  /** écart réel − prévu, seulement si la ligne est engagée */
  diff: number | null;
  alert: "depassement" | "manque" | null;
  /** part réglée (réel ÷ prévu) */
  paidPct: number | null;
}
/**
 * Calcule toutes les lignes sans boucle : d'abord les montants saisis et quantité × prix, puis « participants × montant »,
 * puis « % des inscriptions » (base : lignes d'inscription non calculées en %), enfin « % des dépenses »
 * (base : toutes les dépenses sauf les lignes « % des dépenses » — une telle ligne ne s'inclut jamais elle-même).
 */
export function resolveLines(b: BudgetModel, ctx: BudgetContext = { participants: 0 }): Map<string, ResolvedLine> {
  const fc = new Map<string, number>(), how = new Map<string, ResolvedLine["computed"]>();
  for (const l of b.lines) {
    if (l.formula) continue;
    if (l.qty != null && l.unitPrice != null) { fc.set(l.id, r2(l.qty * l.unitPrice)); how.set(l.id, "qty"); } else { fc.set(l.id, l.forecast); how.set(l.id, null); }
  }
  for (const l of b.lines) if (l.formula?.type === "par-participant") { fc.set(l.id, r2(Math.max(0, ctx.participants) * l.formula.value)); how.set(l.id, "par-participant"); }
  const regBase = b.lines.filter((l) => isRegistration(b, l) && (!l.formula || l.formula.type === "par-participant")).reduce((s, l) => s + (fc.get(l.id) ?? 0), 0);
  for (const l of b.lines) if (l.formula?.type === "pct-inscriptions") { fc.set(l.id, r2((regBase * l.formula.value) / 100)); how.set(l.id, "pct-inscriptions"); }
  const depBase = b.lines.filter((l) => flowOf(b, l) === "depense" && l.formula?.type !== "pct-depenses").reduce((s, l) => s + (fc.get(l.id) ?? 0), 0);
  for (const l of b.lines) if (l.formula?.type === "pct-depenses") { fc.set(l.id, r2((depBase * l.formula.value) / 100)); how.set(l.id, "pct-depenses"); }
  const out = new Map<string, ResolvedLine>();
  for (const l of b.lines) {
    const forecast = fc.get(l.id) ?? 0, actual = l.payments?.length ? r2(l.payments.reduce((s, p) => s + p.amount, 0)) : l.actual;
    const engaged = actual !== 0 || !!l.payments?.length || l.status === "engage" || l.status === "regle";
    const flow = flowOf(b, l);
    const alert = flow === "depense" ? (engaged && actual > forecast + 0.004 ? "depassement" : null) : l.status === "regle" && actual < forecast - 0.004 ? "manque" : null;
    out.set(l.id, { forecast, actual, computed: how.get(l.id) ?? null, engaged, diff: engaged ? r2(actual - forecast) : null, alert, paidPct: forecast > 0 ? actual / forecast : null });
  }
  return out;
}
export const lineAlert = (b: BudgetModel, l: BudgetLine, ctx?: BudgetContext) => resolveLines(b, ctx).get(l.id)?.alert ?? null;

// ── TVA ──
/** Montant HT et TTC d'une ligne selon le mode de saisie (un seul calcul, pas de double conversion). */
export function vatPair(b: BudgetModel, l: BudgetLine, amount: number): { ht: number; ttc: number } {
  const rate = (l.vat ?? 0) / 100;
  return b.mode === "ht" ? { ht: amount, ttc: r2(amount * (1 + rate)) } : { ht: r2(amount / (1 + rate)), ttc: amount };
}

// ── Totaux ──
export interface Amounts { forecast: number; actual: number; diff: number; rate: number | null }
export interface CategoryTotals extends Amounts { category: BudgetCategory; lines: number; alerts: number }
export interface BudgetTotals {
  depenses: Amounts; recettes: Amounts;
  /** solde = recettes − dépenses */
  solde: { forecast: number; actual: number };
  categories: CategoryTotals[];
  alerts: { line: BudgetLine; kind: "depassement" | "manque"; diff: number }[];
  /** totaux dans les deux modes */
  ht: { depenses: { forecast: number; actual: number }; recettes: { forecast: number; actual: number } };
  ttc: { depenses: { forecast: number; actual: number }; recettes: { forecast: number; actual: number } };
  resolved: Map<string, ResolvedLine>;
}
export function budgetTotals(b: BudgetModel, ctx: BudgetContext = { participants: 0 }): BudgetTotals {
  const R = resolveLines(b, ctx);
  const agg = (ls: BudgetLine[]): Amounts => { const f = ls.reduce((s, l) => s + R.get(l.id)!.forecast, 0), a = ls.reduce((s, l) => s + R.get(l.id)!.actual, 0), d = ls.reduce((s, l) => s + (R.get(l.id)!.diff ?? 0), 0); return { forecast: r2(f), actual: r2(a), diff: r2(d), rate: f > 0 ? a / f : null }; };
  const dep = b.lines.filter((l) => flowOf(b, l) === "depense"), rec = b.lines.filter((l) => flowOf(b, l) === "recette");
  const depenses = agg(dep), recettes = agg(rec);
  const categories = b.categories.map((c) => { const ls = b.lines.filter((l) => l.categoryId === c.id); return { category: c, lines: ls.length, alerts: ls.filter((l) => R.get(l.id)!.alert).length, ...agg(ls) }; });
  const alerts = b.lines.map((l) => ({ line: l, r: R.get(l.id)! })).filter((x) => x.r.alert).map((x) => ({ line: x.line, kind: x.r.alert!, diff: x.r.diff ?? 0 })).sort((a, z) => Math.abs(z.diff) - Math.abs(a.diff));
  const both = (ls: BudgetLine[], k: "ht" | "ttc") => ({ forecast: r2(ls.reduce((s, l) => s + vatPair(b, l, R.get(l.id)!.forecast)[k], 0)), actual: r2(ls.reduce((s, l) => s + vatPair(b, l, R.get(l.id)!.actual)[k], 0)) });
  return { depenses, recettes, solde: { forecast: r2(recettes.forecast - depenses.forecast), actual: r2(recettes.actual - depenses.actual) }, categories, alerts, ht: { depenses: both(dep, "ht"), recettes: both(rec, "ht") }, ttc: { depenses: both(dep, "ttc"), recettes: both(rec, "ttc") }, resolved: R };
}
export const columnSum = (b: BudgetModel, colId: string, categoryId?: string) => r2(b.lines.filter((l) => !categoryId || l.categoryId === categoryId).reduce((s, l) => s + (typeof l.extra?.[colId] === "number" ? (l.extra[colId] as number) : 0), 0));

// ── Synthèse ──
export interface BudgetSynthesis {
  participants: number;
  /** recettes ÷ dépenses */
  coverage: { forecast: number | null; actual: number | null };
  resultPerParticipant: { forecast: number | null; actual: number | null };
  registration: { forecast: number; actual: number }; other: { forecast: number; actual: number };
  fixed: number; variable: number;
  /** recette moyenne d'inscription par coureur − coût variable moyen par coureur */
  contribution: number | null;
  /** participants nécessaires pour couvrir les coûts fixes ; null = non calculable (contribution ≤ 0 ou pas de participants) */
  breakEven: number | null;
}
export function synthesis(b: BudgetModel, ctx: BudgetContext): BudgetSynthesis {
  const t = budgetTotals(b, ctx), R = t.resolved, n = ctx.participants;
  const sumF = (pred: (l: BudgetLine) => boolean, k: "forecast" | "actual" = "forecast") => r2(b.lines.filter(pred).reduce((s, l) => s + R.get(l.id)![k], 0));
  const reg = (l: BudgetLine) => flowOf(b, l) === "recette" && isRegistration(b, l), oth = (l: BudgetLine) => flowOf(b, l) === "recette" && !isRegistration(b, l);
  const fixed = sumF((l) => flowOf(b, l) === "depense" && kindOf(l) === "fixe"), variable = sumF((l) => flowOf(b, l) === "depense" && kindOf(l) === "variable");
  const regF = sumF(reg), contribution = n > 0 ? regF / n - variable / n : null;
  return {
    participants: n,
    coverage: { forecast: t.depenses.forecast > 0 ? t.recettes.forecast / t.depenses.forecast : null, actual: t.depenses.actual > 0 ? t.recettes.actual / t.depenses.actual : null },
    resultPerParticipant: { forecast: n > 0 ? r2(t.solde.forecast / n) : null, actual: n > 0 ? r2(t.solde.actual / n) : null },
    registration: { forecast: regF, actual: sumF(reg, "actual") }, other: { forecast: sumF(oth), actual: sumF(oth, "actual") },
    fixed, variable, contribution: contribution == null ? null : r2(contribution),
    breakEven: contribution != null && contribution > 0 ? Math.max(0, Math.ceil(fixed / contribution - 1e-9)) : null,
  };
}

// ── Plan de trésorerie ──
export interface TreasuryRow { key: string; label: string; range: string; planned: { dep: number; rec: number; net: number; cum: number }; actual: { dep: number; rec: number; net: number; cum: number } }
const toDay = (s: string) => { const [y, m, d] = s.split("-").map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
const fromDay = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10);
/** Périodes autour de l'épreuve (jours relatifs au jour J). */
export const TREASURY_PERIODS: { key: string; label: string; from: number; to: number }[] = [
  { key: "m6", label: "M-6 et avant", from: -Infinity, to: -91 }, { key: "m3", label: "M-3", from: -90, to: -61 }, { key: "m2", label: "M-2", from: -60, to: -31 },
  { key: "m1", label: "M-1", from: -30, to: -8 }, { key: "course", label: "Semaine de course", from: -7, to: 7 }, { key: "m+1", label: "M+1 et après", from: 8, to: Infinity },
];
/**
 * Flux par période : prévus à la date de la ligne, réels à la date de chaque versement (ou de la ligne).
 * Les montants sans date sont comptés à part (`undated`), hors cumul.
 */
export function treasury(b: BudgetModel, eventDate: string, ctx: BudgetContext): { rows: TreasuryRow[]; undated: { planned: number; actual: number } } | null {
  if (!ISO.test(eventDate)) return null;
  const R = resolveLines(b, ctx), j = toDay(eventDate), undated = { planned: 0, actual: 0 };
  const rows = TREASURY_PERIODS.map((p) => ({ key: p.key, label: p.label, range: `${Number.isFinite(p.from) ? fromDay(j + p.from) : "…"} → ${Number.isFinite(p.to) ? fromDay(j + p.to) : "…"}`, planned: { dep: 0, rec: 0, net: 0, cum: 0 }, actual: { dep: 0, rec: 0, net: 0, cum: 0 } }));
  const at = (date: string) => { const d = toDay(date) - j; return rows[TREASURY_PERIODS.findIndex((p) => d >= p.from && d <= p.to)]; };
  for (const l of b.lines) {
    const r = R.get(l.id)!, k = flowOf(b, l) === "depense" ? "dep" : "rec";
    if (r.forecast) { if (l.date) at(l.date).planned[k] += r.forecast; else undated.planned += flowOf(b, l) === "depense" ? -r.forecast : r.forecast; }
    if (l.payments?.length) for (const p of l.payments) { const d = p.date ?? l.date; if (d) at(d).actual[k] += p.amount; else undated.actual += k === "dep" ? -p.amount : p.amount; }
    else if (l.actual) { if (l.date) at(l.date).actual[k] += l.actual; else undated.actual += k === "dep" ? -l.actual : l.actual; }
  }
  let cp = 0, ca = 0;
  for (const row of rows) { for (const s of [row.planned, row.actual]) { s.dep = r2(s.dep); s.rec = r2(s.rec); s.net = r2(s.rec - s.dep); } cp = r2(cp + row.planned.net); ca = r2(ca + row.actual.net); row.planned.cum = cp; row.actual.cum = ca; }
  return { rows, undated: { planned: r2(undated.planned), actual: r2(undated.actual) } };
}

/** Évolution : cumul des montants réels datés (versements compris), dépenses et recettes, jour par jour. */
export function timeline(b: BudgetModel): { date: string; depenses: number; recettes: number }[] {
  const byDay = new Map<string, { d: number; r: number }>();
  const add = (date: string | undefined, amount: number, dep: boolean) => { if (!date || !amount) return; const e = byDay.get(date) ?? { d: 0, r: 0 }; if (dep) e.d += amount; else e.r += amount; byDay.set(date, e); };
  for (const l of b.lines) { const dep = flowOf(b, l) === "depense"; if (l.payments?.length) l.payments.forEach((p) => add(p.date ?? l.date, p.amount, dep)); else add(l.date, l.actual, dep); }
  let d = 0, r = 0;
  return [...byDay.entries()].sort(([a], [z]) => a.localeCompare(z)).map(([date, e]) => { d += e.d; r += e.r; return { date, depenses: r2(d), recettes: r2(r) }; });
}
export const undatedActual = (b: BudgetModel) => r2(b.lines.reduce((s, l) => s + (l.payments?.length ? l.payments.filter((p) => !(p.date ?? l.date)).reduce((x, p) => x + p.amount, 0) : !l.date ? l.actual : 0), 0));

// ── Modifications ──
export const patchLine = (b: BudgetModel, id: string, p: Partial<BudgetLine>): BudgetModel => ({ ...b, lines: b.lines.map((l) => (l.id === id ? { ...l, ...p } : l)) });
export const addLine = (b: BudgetModel, categoryId: string, after?: string): { budget: BudgetModel; id: string } => {
  const line: BudgetLine = { id: bid("l"), categoryId, label: "", forecast: 0, actual: 0, status: "prevu" };
  const lines = [...b.lines], i = after ? lines.findIndex((l) => l.id === after) : -1;
  if (i >= 0) lines.splice(i + 1, 0, line); else { const last = lines.map((l) => l.categoryId).lastIndexOf(categoryId); lines.splice(last >= 0 ? last + 1 : lines.length, 0, line); }
  return { budget: { ...b, lines }, id: line.id };
};
export const removeLine = (b: BudgetModel, id: string): BudgetModel => ({ ...b, lines: b.lines.filter((l) => l.id !== id) });
export const duplicateLine = (b: BudgetModel, id: string): BudgetModel => { const i = b.lines.findIndex((l) => l.id === id); if (i < 0) return b; const lines = [...b.lines]; const { source: _s, ...rest } = b.lines[i]; void _s; lines.splice(i + 1, 0, { ...rest, id: bid("l"), label: `${b.lines[i].label} (copie)`, payments: b.lines[i].payments?.map((p) => ({ ...p, id: bid("p") })) }); return { ...b, lines }; };
export function moveLine(b: BudgetModel, id: string, dir: -1 | 1): BudgetModel {
  const l = b.lines.find((x) => x.id === id); if (!l) return b;
  const same = b.lines.filter((x) => x.categoryId === l.categoryId), k = same.indexOf(l), j = k + dir; if (j < 0 || j >= same.length) return b;
  const a = b.lines.indexOf(l), z = b.lines.indexOf(same[j]), lines = [...b.lines]; [lines[a], lines[z]] = [lines[z], lines[a]];
  return { ...b, lines };
}
export function dropLine(b: BudgetModel, id: string, targetId: string): BudgetModel {
  if (id === targetId) return b; const l = b.lines.find((x) => x.id === id), t = b.lines.find((x) => x.id === targetId); if (!l || !t) return b;
  const rest = b.lines.filter((x) => x.id !== id), i = rest.indexOf(t), from = b.lines.indexOf(l), to = b.lines.indexOf(t);
  rest.splice(from < to ? i + 1 : i, 0, { ...l, categoryId: t.categoryId });
  return { ...b, lines: rest };
}
export const addPayment = (b: BudgetModel, id: string, p: Omit<Payment, "id">): BudgetModel => ({ ...b, lines: b.lines.map((l) => (l.id === id ? { ...l, payments: [...(l.payments ?? []), { id: bid("p"), ...p }] } : l)) });
export const patchPayment = (b: BudgetModel, id: string, pid: string, p: Partial<Payment>): BudgetModel => ({ ...b, lines: b.lines.map((l) => (l.id === id ? { ...l, payments: (l.payments ?? []).map((x) => (x.id === pid ? { ...x, ...p } : x)) } : l)) });
export const removePayment = (b: BudgetModel, id: string, pid: string): BudgetModel => ({ ...b, lines: b.lines.map((l) => { if (l.id !== id) return l; const payments = (l.payments ?? []).filter((x) => x.id !== pid); return payments.length ? { ...l, payments } : (({ payments: _p, ...rest }) => { void _p; return rest; })(l); }) });
/** Mode de calcul du prévisionnel : valeur saisie, quantité × prix, ou formule. */
export function setForecastMode(b: BudgetModel, id: string, mode: "valeur" | "qty" | FormulaType, value?: number): BudgetModel {
  return { ...b, lines: b.lines.map((l) => {
    if (l.id !== id) return l;
    const { qty: _q, unitPrice: _u, formula: _f, ...base } = l; void _q; void _u; void _f;
    if (mode === "valeur") return base;
    if (mode === "qty") return { ...base, qty: l.qty ?? 1, unitPrice: l.unitPrice ?? l.forecast };
    return { ...base, formula: { type: mode, value: value ?? l.formula?.value ?? (mode === "par-participant" ? 1 : 10) } };
  }) };
}
export const addCategory = (b: BudgetModel, flow: Flow, name = "Nouvelle catégorie"): { budget: BudgetModel; id: string } => { const id = bid("c"); return { budget: { ...b, categories: [...b.categories, { id, name, flow }] }, id }; };
export const renameCategory = (b: BudgetModel, id: string, name: string): BudgetModel => ({ ...b, categories: b.categories.map((c) => (c.id === id ? { ...c, name } : c)) });
export function removeCategory(b: BudgetModel, id: string, moveTo?: string): BudgetModel {
  return { ...b, categories: b.categories.filter((c) => c.id !== id), lines: moveTo ? b.lines.map((l) => (l.categoryId === id ? { ...l, categoryId: moveTo } : l)) : b.lines.filter((l) => l.categoryId !== id) };
}
export function moveCategory(b: BudgetModel, id: string, dir: -1 | 1): BudgetModel {
  const c = b.categories.find((x) => x.id === id); if (!c) return b;
  const same = b.categories.filter((x) => x.flow === c.flow), k = same.indexOf(c), j = k + dir; if (j < 0 || j >= same.length) return b;
  const a = b.categories.indexOf(c), z = b.categories.indexOf(same[j]), categories = [...b.categories]; [categories[a], categories[z]] = [categories[z], categories[a]];
  return { ...b, categories };
}
export const addColumn = (b: BudgetModel, name: string, kind: BudgetColumn["kind"]): BudgetModel => ({ ...b, columns: [...b.columns, { id: bid("k"), name, kind }] });
export const renameColumn = (b: BudgetModel, id: string, name: string): BudgetModel => ({ ...b, columns: b.columns.map((c) => (c.id === id ? { ...c, name } : c)) });
export const removeColumn = (b: BudgetModel, id: string): BudgetModel => ({ ...b, columns: b.columns.filter((c) => c.id !== id), lines: b.lines.map((l) => { if (!l.extra || !(id in l.extra)) return l; const { [id]: _x, ...extra } = l.extra; void _x; return { ...l, extra }; }) });
export const toggleBuiltin = (b: BudgetModel, k: BuiltinColumn): BudgetModel => { const h = b.hidden ?? []; return { ...b, hidden: h.includes(k) ? h.filter((x) => x !== k) : [...h, k] }; };

/** Description lisible du mode de calcul d'une ligne. */
export function forecastLabel(l: BudgetLine): string | null {
  if (l.formula) return l.formula.type === "par-participant" ? `Participants × ${String(l.formula.value).replace(".", ",")} €` : `${String(l.formula.value).replace(".", ",")} % ${l.formula.type === "pct-depenses" ? "du total des dépenses" : "des recettes d'inscription"}`;
  if (l.qty != null && l.unitPrice != null) return `${String(l.qty).replace(".", ",")} × ${String(l.unitPrice).replace(".", ",")} €`;
  return null;
}

// ── Export tableur simple (CSV français) ──
const cell = (v: string | number | undefined) => { const s = v == null ? "" : typeof v === "number" ? String(v).replace(".", ",") : v; const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s) ? `'${s}` : s; return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
export function budgetCsv(b: BudgetModel, ctx: BudgetContext = { participants: 0 }): string {
  const R = resolveLines(b, ctx);
  const head = ["Type", "Catégorie", "Poste", "Fixe / variable", "Quantité", "Prix unitaire (€)", "Prévisionnel (€)", "Calcul", "Réel (€)", "Écart (€)", "TVA (%)", "Date", "Statut", "Fournisseur / financeur", "Versements", "Note", ...b.columns.map((c) => c.name)];
  const rows: (string | number | undefined)[][] = [];
  for (const c of b.categories) for (const l of b.lines.filter((x) => x.categoryId === c.id)) { const r = R.get(l.id)!; rows.push([FLOW_LABEL[c.flow].one, c.name, l.label, kindOf(l), l.qty, l.unitPrice, r.forecast, forecastLabel(l) ?? "", r.actual, r.diff ?? "", l.vat, l.date, STATUS_LABEL[c.flow][l.status ?? "prevu"], l.party, (l.payments ?? []).map((p) => `${p.label ?? "Versement"} : ${String(p.amount).replace(".", ",")} €${p.date ? ` (${p.date})` : ""}`).join(" | "), l.note, ...b.columns.map((k) => l.extra?.[k.id])]); }
  const t = budgetTotals(b, ctx);
  rows.push([], ["Total", "Dépenses", "", "", "", "", t.depenses.forecast, "", t.depenses.actual, t.depenses.diff], ["Total", "Recettes", "", "", "", "", t.recettes.forecast, "", t.recettes.actual, t.recettes.diff], ["Solde", "Recettes − dépenses", "", "", "", "", t.solde.forecast, "", t.solde.actual]);
  return "﻿" + [head, ...rows].map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}
