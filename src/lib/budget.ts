import type { EventModel } from "./events";
import { BUDGET_LINES } from "./race-prep";

/**
 * Budget de l'événement : tableau de postes (dépenses et recettes) regroupés par catégories, avec un montant
 * prévisionnel et un montant réel par ligne. Enregistré avec l'événement (sur l'appareil, et dans le compte s'il y en a un).
 */
export type Flow = "depense" | "recette";
/** Avancement d'une ligne : prévu → engagé (commandé / promis) → réglé (payé / encaissé). */
export type LineStatus = "prevu" | "engage" | "regle";
export interface BudgetCategory { id: string; name: string; flow: Flow }
export interface BudgetColumn { id: string; name: string; kind: "texte" | "nombre" }
export interface BudgetLine {
  id: string; categoryId: string; label: string; forecast: number; actual: number;
  /** date de la dépense ou de la recette (AAAA-MM-JJ), pour l'évolution */
  date?: string; status?: LineStatus;
  /** fournisseur, financeur ou partenaire */
  party?: string; note?: string;
  /** valeurs des colonnes personnalisées */
  extra?: Record<string, string | number>;
}
export type BuiltinColumn = "date" | "status" | "party" | "note";
export interface BudgetModel { v: 1; categories: BudgetCategory[]; lines: BudgetLine[]; columns: BudgetColumn[]; hidden?: BuiltinColumn[]; updatedAt?: number }

export const FLOW_LABEL: Record<Flow, { plural: string; one: string }> = { depense: { plural: "Dépenses", one: "dépense" }, recette: { plural: "Recettes", one: "recette" } };
export const STATUS_LABEL: Record<Flow, Record<LineStatus, string>> = {
  depense: { prevu: "Prévu", engage: "Engagé", regle: "Payé" },
  recette: { prevu: "Prévu", engage: "Confirmé", regle: "Encaissé" },
};
export const BUILTIN_COLUMNS: Record<BuiltinColumn, string> = { date: "Date", status: "Statut", party: "Fournisseur / financeur", note: "Note" };

let seq = 0;
export const bid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/** Montant d'inscription lu dans le champ « tarif » d'une course (« 25 € », « 18,50 », « 30 € (35 € sur place) » → 25, 18.5, 30). */
export function feeAmount(fee?: string): number | null {
  const m = fee?.replace(/\s/g, "").match(/(\d+(?:[.,]\d{1,2})?)/);
  return m ? Number(m[1].replace(",", ".")) : null;
}

/** Catégories proposées au départ (modifiables, supprimables). */
const DEFAULT_CATEGORIES: [string, string, Flow][] = [
  ["securite", "Sécurité et secours", "depense"], ["parcours", "Parcours et balisage", "depense"], ["chrono", "Chronométrage et dossards", "depense"],
  ["ravitos", "Ravitaillements", "depense"], ["recompenses", "Récompenses et lots", "depense"], ["communication", "Communication et imprimés", "depense"],
  ["logistique", "Logistique et aménagements", "depense"], ["admin", "Assurance et administratif", "depense"], ["accueil", "Accueil et réceptions", "depense"],
  ["autres-dep", "Autres dépenses", "depense"],
  ["inscriptions", "Inscriptions", "recette"], ["subventions", "Subventions", "recette"], ["partenaires", "Partenaires et mécénat", "recette"],
  ["ventes", "Buvette et ventes", "recette"], ["autres-rec", "Autres recettes", "recette"],
];
/** Ancien budget (postes fixes de la préparation) → catégorie et libellé. */
const LEGACY_TO_CATEGORY: Record<string, string> = { medical: "securite", securite: "securite", parcours: "parcours", dossards: "chrono", chrono: "chrono", recompenses: "recompenses", imprimes: "communication", zones: "logistique", ravitos: "ravitos", communication: "communication", receptions: "accueil", assurance: "admin", autres: "autres-dep" };

/**
 * Budget de départ : catégories types, postes de l'ancien budget (montants repris en prévisionnel) et une ligne
 * « Inscriptions » par course, calculée participants × tarif quand ces deux informations sont renseignées.
 */
export function defaultBudget(ev: Pick<EventModel, "races" | "prep">): BudgetModel {
  const categories = DEFAULT_CATEGORIES.map(([id, name, flow]) => ({ id, name, flow }));
  const legacy = ev.prep?.budget ?? {};
  const lines: BudgetLine[] = BUDGET_LINES.map((l) => ({ id: bid("l"), categoryId: LEGACY_TO_CATEGORY[l.id] ?? "autres-dep", label: l.label, forecast: Math.max(0, Number(legacy[l.id]) || 0), actual: 0, status: "prevu" as const }));
  for (const r of ev.races) {
    const fee = feeAmount(r.fee), n = r.participants ?? 0;
    lines.push({ id: bid("l"), categoryId: "inscriptions", label: `Inscriptions — ${r.label}`, forecast: fee != null && n > 0 ? Math.round(fee * n * 100) / 100 : 0, actual: 0, status: "prevu", note: fee != null && n > 0 ? `${n} participants × ${String(fee).replace(".", ",")} €` : "Renseignez le tarif et les participants de la course" });
  }
  return { v: 1, categories, lines, columns: [], hidden: [] };
}

// ── Nettoyage (données synchronisées ou anciennes) ──
const num = (x: unknown) => { const n = Number(x); return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0; };
export function normalizeBudget(raw: unknown): BudgetModel | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Partial<BudgetModel>;
  const categories = (Array.isArray(r.categories) ? r.categories : []).filter((c): c is BudgetCategory => !!c && typeof c.id === "string" && (c.flow === "depense" || c.flow === "recette")).map((c) => ({ id: c.id, name: String(c.name ?? "").slice(0, 80), flow: c.flow }));
  const cats = new Set(categories.map((c) => c.id));
  const columns = (Array.isArray(r.columns) ? r.columns : []).filter((c): c is BudgetColumn => !!c && typeof c.id === "string").map((c) => ({ id: c.id, name: String(c.name ?? "").slice(0, 40), kind: c.kind === "nombre" ? "nombre" as const : "texte" as const }));
  const lines = (Array.isArray(r.lines) ? r.lines : []).filter((l): l is BudgetLine => !!l && typeof l.id === "string" && cats.has(l.categoryId)).map((l) => ({
    id: l.id, categoryId: l.categoryId, label: String(l.label ?? "").slice(0, 160), forecast: num(l.forecast), actual: num(l.actual),
    ...(typeof l.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(l.date) ? { date: l.date } : {}),
    ...(l.status === "prevu" || l.status === "engage" || l.status === "regle" ? { status: l.status } : {}),
    ...(typeof l.party === "string" ? { party: l.party.slice(0, 120) } : {}), ...(typeof l.note === "string" ? { note: l.note.slice(0, 500) } : {}),
    ...(l.extra && typeof l.extra === "object" ? { extra: Object.fromEntries(Object.entries(l.extra).filter(([k]) => columns.some((c) => c.id === k)).map(([k, v]) => [k, typeof v === "number" ? v : String(v).slice(0, 200)])) } : {}),
  }));
  const hidden = (Array.isArray(r.hidden) ? r.hidden : []).filter((h): h is BuiltinColumn => h in BUILTIN_COLUMNS);
  return { v: 1, categories, lines, columns, hidden, updatedAt: typeof r.updatedAt === "number" ? r.updatedAt : undefined };
}
/** Budget de l'événement, ou budget de départ s'il n'en a pas encore. */
export const budgetOf = (ev: Pick<EventModel, "races" | "prep" | "budget">): BudgetModel => normalizeBudget(ev.budget) ?? defaultBudget(ev);

// ── Calculs ──
export interface Amounts { forecast: number; actual: number; diff: number; rate: number | null }
const amounts = (forecast: number, actual: number): Amounts => ({ forecast: r2(forecast), actual: r2(actual), diff: r2(actual - forecast), rate: forecast > 0 ? actual / forecast : null });
const r2 = (n: number) => Math.round(n * 100) / 100;
export const flowOf = (b: BudgetModel, l: BudgetLine): Flow => b.categories.find((c) => c.id === l.categoryId)?.flow ?? "depense";
/**
 * Alerte d'une ligne : dépense réelle au-dessus du prévu (dépassement), ou recette réglée en dessous du prévu (manque).
 * Une recette non encore encaissée n'est pas un manque.
 */
export function lineAlert(b: BudgetModel, l: BudgetLine): "depassement" | "manque" | null {
  if (flowOf(b, l) === "depense") return l.actual > l.forecast + 0.004 ? "depassement" : null;
  return l.status === "regle" && l.actual < l.forecast - 0.004 ? "manque" : null;
}
export interface CategoryTotals extends Amounts { category: BudgetCategory; lines: number; alerts: number }
export interface BudgetTotals {
  depenses: Amounts; recettes: Amounts;
  /** solde = recettes − dépenses */
  solde: { forecast: number; actual: number };
  categories: CategoryTotals[];
  alerts: { line: BudgetLine; kind: "depassement" | "manque"; diff: number }[];
}
export function budgetTotals(b: BudgetModel): BudgetTotals {
  const sum = (flow: Flow, k: "forecast" | "actual") => b.lines.filter((l) => flowOf(b, l) === flow).reduce((s, l) => s + l[k], 0);
  const depenses = amounts(sum("depense", "forecast"), sum("depense", "actual")), recettes = amounts(sum("recette", "forecast"), sum("recette", "actual"));
  const categories = b.categories.map((c) => { const ls = b.lines.filter((l) => l.categoryId === c.id); return { category: c, lines: ls.length, alerts: ls.filter((l) => lineAlert(b, l)).length, ...amounts(ls.reduce((s, l) => s + l.forecast, 0), ls.reduce((s, l) => s + l.actual, 0)) }; });
  const alerts = b.lines.map((l) => ({ line: l, kind: lineAlert(b, l) })).filter((x): x is { line: BudgetLine; kind: "depassement" | "manque" } => !!x.kind).map((x) => ({ ...x, diff: r2(x.line.actual - x.line.forecast) })).sort((a, z) => Math.abs(z.diff) - Math.abs(a.diff));
  return { depenses, recettes, solde: { forecast: r2(recettes.forecast - depenses.forecast), actual: r2(recettes.actual - depenses.actual) }, categories, alerts };
}
/** Somme d'une colonne personnalisée numérique (par catégorie, ou pour tout le budget). */
export const columnSum = (b: BudgetModel, colId: string, categoryId?: string) => r2(b.lines.filter((l) => !categoryId || l.categoryId === categoryId).reduce((s, l) => s + (typeof l.extra?.[colId] === "number" ? (l.extra[colId] as number) : 0), 0));

/** Évolution : cumul des montants réels datés, dépenses et recettes, jour par jour. */
export function timeline(b: BudgetModel): { date: string; depenses: number; recettes: number }[] {
  const byDay = new Map<string, { d: number; r: number }>();
  for (const l of b.lines) { if (!l.date || !l.actual) continue; const e = byDay.get(l.date) ?? { d: 0, r: 0 }; if (flowOf(b, l) === "depense") e.d += l.actual; else e.r += l.actual; byDay.set(l.date, e); }
  let d = 0, r = 0;
  return [...byDay.entries()].sort(([a], [z]) => a.localeCompare(z)).map(([date, e]) => { d += e.d; r += e.r; return { date, depenses: r2(d), recettes: r2(r) }; });
}
/** Montants réels sans date (non représentés dans l'évolution). */
export const undatedActual = (b: BudgetModel) => r2(b.lines.filter((l) => !l.date && l.actual).reduce((s, l) => s + l.actual, 0));

// ── Modifications ──
export const patchLine = (b: BudgetModel, id: string, p: Partial<BudgetLine>): BudgetModel => ({ ...b, lines: b.lines.map((l) => (l.id === id ? { ...l, ...p } : l)) });
export const addLine = (b: BudgetModel, categoryId: string, after?: string): { budget: BudgetModel; id: string } => {
  const line: BudgetLine = { id: bid("l"), categoryId, label: "", forecast: 0, actual: 0, status: "prevu" };
  const lines = [...b.lines], i = after ? lines.findIndex((l) => l.id === after) : -1;
  if (i >= 0) lines.splice(i + 1, 0, line); else { const last = lines.map((l) => l.categoryId).lastIndexOf(categoryId); lines.splice(last >= 0 ? last + 1 : lines.length, 0, line); }
  return { budget: { ...b, lines }, id: line.id };
};
export const removeLine = (b: BudgetModel, id: string): BudgetModel => ({ ...b, lines: b.lines.filter((l) => l.id !== id) });
export const duplicateLine = (b: BudgetModel, id: string): BudgetModel => { const i = b.lines.findIndex((l) => l.id === id); if (i < 0) return b; const lines = [...b.lines]; lines.splice(i + 1, 0, { ...b.lines[i], id: bid("l"), label: `${b.lines[i].label} (copie)` }); return { ...b, lines }; };
/** Monte / descend une ligne parmi celles de sa catégorie. */
export function moveLine(b: BudgetModel, id: string, dir: -1 | 1): BudgetModel {
  const l = b.lines.find((x) => x.id === id); if (!l) return b;
  const same = b.lines.filter((x) => x.categoryId === l.categoryId), k = same.indexOf(l), j = k + dir; if (j < 0 || j >= same.length) return b;
  const a = b.lines.indexOf(l), z = b.lines.indexOf(same[j]), lines = [...b.lines]; [lines[a], lines[z]] = [lines[z], lines[a]];
  return { ...b, lines };
}
/** Déplace une ligne à la position d'une autre (glisser-déposer), éventuellement dans une autre catégorie. */
export function dropLine(b: BudgetModel, id: string, targetId: string): BudgetModel {
  if (id === targetId) return b; const l = b.lines.find((x) => x.id === id), t = b.lines.find((x) => x.id === targetId); if (!l || !t) return b;
  const rest = b.lines.filter((x) => x.id !== id), i = rest.indexOf(t), from = b.lines.indexOf(l), to = b.lines.indexOf(t);
  rest.splice(from < to ? i + 1 : i, 0, { ...l, categoryId: t.categoryId });
  return { ...b, lines: rest };
}
export const addCategory = (b: BudgetModel, flow: Flow, name = "Nouvelle catégorie"): { budget: BudgetModel; id: string } => { const id = bid("c"); return { budget: { ...b, categories: [...b.categories, { id, name, flow }] }, id }; };
export const renameCategory = (b: BudgetModel, id: string, name: string): BudgetModel => ({ ...b, categories: b.categories.map((c) => (c.id === id ? { ...c, name } : c)) });
/** Supprime une catégorie ; ses lignes sont reportées dans `moveTo` (ou supprimées si absent). */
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

// ── Export tableur (Excel français : « ; », virgule décimale, UTF-8 avec BOM) ──
const cell = (v: string | number | undefined) => { const s = v == null ? "" : typeof v === "number" ? String(v).replace(".", ",") : v; const safe = /^[=+\-@\t\r]/.test(s) && !/^-?\d+([.,]\d+)?$/.test(s) ? `'${s}` : s; return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
export function budgetCsv(b: BudgetModel): string {
  const head = ["Type", "Catégorie", "Poste", "Prévisionnel (€)", "Réel (€)", "Écart (€)", "Date", "Statut", "Fournisseur / financeur", "Note", ...b.columns.map((c) => c.name)];
  const rows: (string | number | undefined)[][] = [];
  for (const c of b.categories) for (const l of b.lines.filter((x) => x.categoryId === c.id)) rows.push([FLOW_LABEL[c.flow].one, c.name, l.label, l.forecast, l.actual, r2(l.actual - l.forecast), l.date, STATUS_LABEL[c.flow][l.status ?? "prevu"], l.party, l.note, ...b.columns.map((k) => l.extra?.[k.id])]);
  const t = budgetTotals(b);
  rows.push([], ["Total", "Dépenses", "", t.depenses.forecast, t.depenses.actual, t.depenses.diff], ["Total", "Recettes", "", t.recettes.forecast, t.recettes.actual, t.recettes.diff], ["Solde", "Recettes − dépenses", "", t.solde.forecast, t.solde.actual, r2(t.solde.actual - t.solde.forecast)]);
  return "﻿" + [head, ...rows].map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}
