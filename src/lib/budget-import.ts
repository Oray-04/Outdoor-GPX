import { bid, normalizeBudget, type BudgetCategory, type BudgetLine, type BudgetModel } from "./budget";

/**
 * Import d'un budget tableur (CSV ou .xlsx) : lecture de la grille, correspondance des colonnes,
 * catégorie proposée selon le libellé, signalement des valeurs non reconnues. Rien n'est appliqué sans confirmation.
 */
export interface GridCell { text: string; /** formule d'origine (xlsx : contenu de <f>, CSV : texte commençant par =) */ formula?: string; /** valeur calculée enregistrée dans le fichier (xlsx) */ cached?: number }
export type Grid = GridCell[][];

// ── CSV ──
export function parseCsv(text: string): Grid {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = [";", "\t", ","].map((s) => ({ s, n: firstLine.split(s).length })).sort((a, z) => z.n - a.n)[0].s;
  const rows: string[][] = []; let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '"') { if (src[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; continue; }
    if (ch === '"' && cur === "") q = true;
    else if (ch === sep) { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && src[i + 1] === "\n") i++; row.push(cur); rows.push(row); row = []; cur = ""; }
    else cur += ch;
  }
  if (cur !== "" || row.length) { row.push(cur); rows.push(row); }
  return rows.map((r) => r.map((t) => { const s = t.trim(); return s.startsWith("=") ? { text: s, formula: s.slice(1) } : { text: s.replace(/^'(?=[=+\-@])/, "") }; }));
}

// ── XLSX (première feuille) ──
const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, "&");
const textOf = (xml: string) => decode([...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));
const colIndex = (ref: string) => { const letters = ref.match(/^[A-Z]+/)![0]; let n = 0; for (const c of letters) n = n * 26 + c.charCodeAt(0) - 64; return n - 1; };
export async function parseXlsx(data: ArrayBuffer | Uint8Array): Promise<{ grid: Grid; sheet: string }> {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(data);
  const wb = await zip.file("xl/workbook.xml")?.async("string");
  if (!wb) throw new Error("Ce fichier n'est pas un classeur Excel (.xlsx) lisible.");
  const firstSheet = wb.match(/<sheet\b[^>]*>/)?.[0] ?? "", sheetName = decode(firstSheet.match(/name="([^"]*)"/)?.[1] ?? "Feuille 1"), rid = firstSheet.match(/r:id="([^"]+)"/)?.[1];
  const rels = (await zip.file("xl/_rels/workbook.xml.rels")?.async("string")) ?? "";
  const target = rid ? rels.match(new RegExp(`<Relationship[^>]*Id="${rid}"[^>]*>`))?.[0].match(/Target="([^"]+)"/)?.[1] : undefined;
  const path = target ? (target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`) : "xl/worksheets/sheet1.xml";
  const xml = await (zip.file(path) ?? zip.file("xl/worksheets/sheet1.xml"))?.async("string");
  if (!xml) throw new Error("Aucune feuille trouvée dans le classeur.");
  const sstXml = (await zip.file("xl/sharedStrings.xml")?.async("string")) ?? "";
  const sst = [...sstXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const grid: Grid = [];
  for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const rIdx = Number(rm[1].match(/\br="(\d+)"/)?.[1] ?? grid.length + 1) - 1, row: GridCell[] = [];
    for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = cm[1], inner = cm[2] ?? "", ref = attrs.match(/\br="([A-Z]+)\d+"/)?.[1], t = attrs.match(/\bt="([^"]+)"/)?.[1];
      const ci = ref ? colIndex(ref) : row.length, f = inner.match(/<f[^>]*>([\s\S]*?)<\/f>/)?.[1], v = inner.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let text = "";
      if (t === "s" && v != null) text = sst[Number(v)] ?? "";
      else if (t === "inlineStr") text = textOf(inner);
      else if (v != null) text = decode(v);
      const cell: GridCell = { text: text.trim() };
      if (f != null) { cell.formula = decode(f); if (v != null && t !== "s" && t !== "str" && Number.isFinite(Number(v))) cell.cached = Number(v); }
      row[ci] = cell;
    }
    for (let i = 0; i < row.length; i++) row[i] ??= { text: "" };
    grid[rIdx] = row;
  }
  for (let i = 0; i < grid.length; i++) grid[i] ??= [];
  return { grid, sheet: sheetName };
}

// ── Nombres ──
/** Montant écrit à la française ou à l'anglaise : « 1 500,50 € », « 1500.5 », « 1,500.50 ». */
export function parseAmount(s: string): number | null {
  let t = s.replace(/[\s  €]|EUR/gi, "");
  if (!t) return null;
  if (/^\(.*\)$/.test(t)) t = `-${t.slice(1, -1)}`;
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  else if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else t = t.replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}
/** Formule simple reconnue : uniquement des nombres et + − × ÷ ( ) — jamais évaluée par eval. */
export function evalSimpleFormula(f: string): number | null {
  const src = f.replace(/^=/, "").replace(/\s/g, "").replace(/(\d),(\d)/g, "$1.$2");
  if (!/^[\d.+\-*/()]+$/.test(src)) return null;
  let i = 0;
  const peek = () => src[i];
  const numberTok = (): number | null => { const m = src.slice(i).match(/^\d+(\.\d+)?/); if (!m) return null; i += m[0].length; return Number(m[0]); };
  const factor = (): number | null => { if (peek() === "-") { i++; const v = factor(); return v == null ? null : -v; } if (peek() === "(") { i++; const v = expr(); if (peek() !== ")") return null; i++; return v; } return numberTok(); };
  const term = (): number | null => { let v = factor(); while (v != null && (peek() === "*" || peek() === "/")) { const op = src[i++], w = factor(); if (w == null || (op === "/" && w === 0)) return null; v = op === "*" ? v * w : v / w; } return v; };
  const expr = (): number | null => { let v = term(); while (v != null && (peek() === "+" || peek() === "-")) { const op = src[i++], w = term(); if (w == null) return null; v = op === "+" ? v + w : v - w; } return v; };
  const v = expr();
  return v != null && i === src.length && Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
}

// ── Correspondance des colonnes ──
export type ImportField = "label" | "category" | "qty" | "unitPrice" | "total" | "note";
export const IMPORT_FIELDS: Record<ImportField, string> = { label: "Poste", category: "Catégorie", qty: "Quantité", unitPrice: "Prix unitaire", total: "Total", note: "Commentaire" };
export type ColumnMap = Partial<Record<ImportField, number>>;
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const HEADER_WORDS: [ImportField, RegExp][] = [
  ["unitPrice", /\b(prix unitaire|p u|pu|cout unitaire|tarif unitaire|prix)\b/],
  ["qty", /\b(quantite|qte|qty|nombre|nb|unites?)\b/],
  ["total", /\b(total|montant|previsionnel|budget|cout|somme|prevu)\b/],
  ["category", /\b(categorie|rubrique|famille|poste budgetaire|chapitre|type de poste)\b/],
  ["note", /\b(commentaires?|notes?|remarques?|observations?|precisions?)\b/],
  ["label", /\b(poste|libelle|designation|description|intitule|article|objet|depense|recette|element)\b/],
];
/** Ligne d'en-tête (la première qui contient au moins deux libellés connus) et colonnes reconnues. */
export function guessColumns(grid: Grid): { headerRow: number; map: ColumnMap } {
  for (let r = 0; r < Math.min(grid.length, 15); r++) {
    const map: ColumnMap = {}; let hits = 0;
    grid[r].forEach((c, i) => { const h = norm(c.text); if (!h || h.length > 40) return; for (const [f, re] of HEADER_WORDS) if (map[f] == null && re.test(h)) { map[f] = i; hits++; break; } });
    if (hits >= 2 && (map.label != null || map.total != null)) {
      if (map.label == null) { const free = grid[r].findIndex((c, i) => c.text && !Object.values(map).includes(i)); if (free >= 0) map.label = free; }
      return { headerRow: r, map };
    }
  }
  return { headerRow: -1, map: { label: 0, total: 1 } };
}

// ── Catégorie proposée selon le libellé ──
const CATEGORY_WORDS: [string, RegExp][] = [
  ["inscriptions", /\binscriptions?\b|\bengagements? coureurs?\b/],
  ["subventions", /\bsubventions?\b|\bmairie\b|\bconseil (departemental|regional)\b|\bdepartement\b|\bregion\b|\bcommunaute de communes\b/],
  ["partenaires", /\bsponsors?\b|\bpartenaires?\b|\bpartenariats?\b|\bmecenat\b|\bdons?\b/],
  ["ventes", /\bbuvette\b|\bventes?\b|\bboutique\b|\brestauration payante\b/],
  ["securite", /\bsecours\b|\bsecurite\b|\bambulances?\b|\bmedic|\bmedecin|\bprotection civile\b|\bcroix rouge\b|\bsignaleurs?\b|\bdps\b|\bsecouristes?\b/],
  ["parcours", /\bbalis|\brubalise|\bpanneaux?\b|\bflech|\bparcours\b|\bdebroussaill/],
  ["chrono", /\bchrono|\bdossards?\b|\bpuces?\b|\btiming\b|\bclassements?\b/],
  ["ravitos", /\bravito|\bravitaillements?\b|\beau\b|\bboissons?\b|\bgobelets?\b|\bnourriture\b|\bfruits?\b/],
  ["recompenses", /\bmedailles?\b|\blots?\b|\brecompenses?\b|\bcoupes?\b|\btrophees?\b|\bpodiums?\b|\bt ?shirts?\b|\btee ?shirts?\b|\bcadeaux?\b/],
  ["communication", /\baffiches?\b|\bflyers?\b|\bimpression|\bcommunication\b|\bsite (web|internet)\b|\bpublicite\b|\bbanderoles?\b|\bkakemono/],
  ["logistique", /\btoilettes?\b|\bwc\b|\bbarrieres?\b|\btentes?\b|\blocation\b|\btransports?\b|\bnavettes?\b|\bmateriel\b|\bsono|\belectricite\b|\bgroupe electrogene\b|\bbarnums?\b|\bcamion/],
  ["admin", /\bassurances?\b|\bsacem\b|\bprefecture\b|\bfrais bancaires?\b|\blicences?\b|\bdeclaration\b|\bfrais de plateforme\b|\bcommission/],
  ["accueil", /\brepas\b|\breception\b|\bbuffet\b|\baperitif\b|\bpot\b|\bbenevoles?\b|\bhebergement/],
];
function matchCategory(text: string, categories: BudgetCategory[]): string | null {
  const t = norm(text); if (!t) return null;
  const byName = categories.find((c) => norm(c.name) === t);
  if (byName) return byName.id;
  for (const [id, re] of CATEGORY_WORDS) if (re.test(t) && categories.some((c) => c.id === id)) return id;
  return categories.find((c) => norm(c.name).split(" ").some((w) => w.length > 4 && t.includes(w)))?.id ?? null;
}
/** Catégorie proposée : d'après chaque texte dans l'ordre (catégorie du fichier, libellé, titre de section), sinon « Autres dépenses ». */
export function guessCategory(texts: string | string[], categories: BudgetCategory[]): string {
  for (const t of Array.isArray(texts) ? texts : [texts]) { const id = matchCategory(t, categories); if (id) return id; }
  return (categories.find((c) => c.id === "autres-dep") ?? categories.find((c) => c.flow === "depense") ?? categories[0])?.id ?? "";
}

// ── Aperçu ──
export interface ImportRow { row: number; include: boolean; label: string; categoryId: string; qty?: number; unitPrice?: number; forecast: number; note?: string; issues: string[] }
function readNumber(c: GridCell | undefined, field: string, issues: string[]): number | undefined {
  if (!c || (!c.text && !c.formula)) return undefined;
  if (c.formula != null) {
    const simple = evalSimpleFormula(c.formula);
    if (simple != null) return simple;
    if (c.cached != null) { issues.push(`${field} : formule « =${c.formula.slice(0, 40)} » remplacée par sa valeur calculée (${String(c.cached).replace(".", ",")})`); return c.cached; }
    issues.push(`${field} : formule non reconnue « =${c.formula.slice(0, 40)} »`); return undefined;
  }
  const n = parseAmount(c.text);
  if (n == null) { issues.push(`${field} : texte « ${c.text.slice(0, 40)} » au lieu d'un nombre`); return undefined; }
  return n;
}
const TOTAL_ROW = /^(sous )?totaux?\b|^total\b|^solde\b|^resultat\b|^reste a\b/;
export function previewImport(grid: Grid, headerRow: number, map: ColumnMap, categories: BudgetCategory[]): ImportRow[] {
  const out: ImportRow[] = []; let section = "";
  for (let r = headerRow + 1; r < grid.length; r++) {
    const row = grid[r] ?? [], get = (f: ImportField) => (map[f] != null ? row[map[f]!] : undefined);
    const label = (get("label")?.text ?? "").trim(), catText = (get("category")?.text ?? "").trim();
    if (!row.some((c) => c?.text || c?.formula)) continue;
    const issues: string[] = [];
    const qty = readNumber(get("qty"), "Quantité", issues), unitPrice = readNumber(get("unitPrice"), "Prix unitaire", issues), total = readNumber(get("total"), "Total", issues);
    // ligne de titre sans montant : sert de catégorie aux lignes suivantes
    if (label && qty == null && unitPrice == null && total == null && !issues.length && map.category == null) { section = label; continue; }
    if (!label && total == null && qty == null) continue;
    const isTotal = TOTAL_ROW.test(norm(label)) || (!label && row.some((c) => TOTAL_ROW.test(norm(c?.text ?? ""))));
    let forecast = total ?? 0;
    const hasQty = qty != null && unitPrice != null;
    if (hasQty) { const prod = Math.round(qty! * unitPrice! * 100) / 100; if (total != null && Math.abs(total - prod) > 0.01) issues.push(`Total (${String(total).replace(".", ",")}) différent de quantité × prix (${String(prod).replace(".", ",")}) : quantité × prix retenu`); forecast = prod; }
    if (forecast < 0) issues.push("Montant négatif");
    if (!label) issues.push("Poste sans libellé");
    if (isTotal) issues.push("Ligne de total ou de solde : ignorée par défaut");
    out.push({ row: r + 1, include: !isTotal, label: label || `Ligne ${r + 1}`, categoryId: guessCategory([catText, label, section], categories), ...(hasQty ? { qty, unitPrice } : {}), forecast, ...(get("note")?.text ? { note: get("note")!.text } : {}), issues });
  }
  return out;
}
/** Ajoute les lignes retenues au budget, ou remplace toutes ses lignes (les catégories sont conservées). */
export function applyImport(b: BudgetModel, rows: ImportRow[], mode: "ajouter" | "remplacer"): BudgetModel {
  const lines: BudgetLine[] = rows.filter((r) => r.include && b.categories.some((c) => c.id === r.categoryId)).map((r) => ({ id: bid("l"), categoryId: r.categoryId, label: r.label.slice(0, 160), forecast: Math.max(0, r.forecast), actual: 0, status: "prevu" as const, ...(r.qty != null && r.unitPrice != null ? { qty: r.qty, unitPrice: r.unitPrice } : {}), ...(r.note ? { note: r.note.slice(0, 500) } : {}) }));
  if (mode === "remplacer") return { ...b, lines };
  // ajout : chaque ligne à la fin de sa catégorie
  const all = [...b.lines];
  for (const l of lines) { const last = all.map((x) => x.categoryId).lastIndexOf(l.categoryId); all.splice(last >= 0 ? last + 1 : all.length, 0, l); }
  return { ...b, lines: all };
}

// ── Sauvegarde JSON ──
export const BACKUP_TYPE = "crete-budget";
export function budgetBackup(event: { id: string; name: string }, b: BudgetModel): string {
  return JSON.stringify({ type: BACKUP_TYPE, version: 1, savedAt: new Date().toISOString(), event: { id: event.id, name: event.name }, budget: b }, null, 2);
}
export function readBackup(text: string): { budget: BudgetModel; event?: { id?: string; name?: string } } {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new Error("Ce fichier n'est pas une sauvegarde JSON valide."); }
  const o = raw as { type?: string; budget?: unknown; event?: { id?: string; name?: string } };
  const budget = normalizeBudget(o?.type === BACKUP_TYPE ? o.budget : raw);
  if (!budget || !budget.categories.length) throw new Error("Aucun budget reconnu dans ce fichier.");
  return { budget, event: o?.event };
}
/** Lettre de colonne Excel (0 → A, 26 → AA). */
export const colLetter = (i: number) => { let s = "", n = i + 1; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
