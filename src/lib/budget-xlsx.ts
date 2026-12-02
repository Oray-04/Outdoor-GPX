import { STATUS_LABEL, budgetTotals, flowOf, forecastLabel, isRegistration, kindOf, treasury, type BudgetContext, type BudgetLine, type BudgetModel } from "./budget";

/**
 * Classeur Excel (.xlsx) du budget, écrit à la main (SpreadsheetML) :
 * - « Budget » : une ligne par poste, prévisionnels calculés et totaux en formules Excel ;
 * - « Versements » : un versement par ligne, le réel du poste en est la somme (SUMIF) ;
 * - « Synthèse » : indicateurs en formules (couverture, résultat par participant, seuil d'équilibre, HT / TTC) ;
 * - « Trésorerie » : flux par période (valeurs), net et cumul en formules.
 * Chaque formule porte aussi sa valeur calculée, pour les lecteurs qui ne recalculent pas.
 */
type Cell = { v?: string | number | null; f?: string; s?: number };
type Row = (Cell | string | number | null | undefined)[];
const S = { head: 1, eur: 2, pct: 3, eurBold: 4, bold: 5, wrap: 6 } as const;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
export const colName = (i: number) => { let s = "", n = i + 1; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };
const num = (n: number) => String(Math.round(n * 1e6) / 1e6);
function cellXml(c: Row[number], ref: string): string {
  if (c == null || c === "") return "";
  const o: Cell = typeof c === "object" ? c : { v: c };
  const s = o.s ? ` s="${o.s}"` : "";
  if (o.f) { const isStr = typeof o.v === "string"; return `<c r="${ref}"${s}${isStr ? ' t="str"' : ""}><f>${esc(o.f)}</f>${o.v == null ? "" : `<v>${isStr ? esc(o.v as string) : num(o.v as number)}</v>`}</c>`; }
  if (o.v == null || o.v === "") return o.s ? `<c r="${ref}"${s}/>` : "";
  if (typeof o.v === "number") return `<c r="${ref}"${s}><v>${num(o.v)}</v></c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${esc(o.v)}</t></is></c>`;
}
function sheetXml(rows: Row[], widths: number[], freeze = true): string {
  const body = rows.map((r, i) => `<row r="${i + 1}">${r.map((c, j) => cellXml(c, `${colName(j)}${i + 1}`)).join("")}</row>`).join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
    + `<sheetViews><sheetView workbookViewId="0">${freeze ? '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' : ""}</sheetView></sheetViews>`
    + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols><sheetData>${body}</sheetData></worksheet>`;
}
/** Références compactes : G2:G5,G8 */
function refs(col: string, rows: number[], sheet = ""): string {
  const sorted = [...rows].sort((a, z) => a - z), out: string[] = [];
  for (let i = 0; i < sorted.length; i++) { let j = i; while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++; out.push(i === j ? `${sheet}${col}${sorted[i]}` : `${sheet}${col}${sorted[i]}:${col}${sorted[j]}`); i = j; }
  return out.join(",");
}
const sumOf = (col: string, rows: number[], sheet = "") => (rows.length ? `SUM(${refs(col, rows, sheet)})` : "0");

export interface XlsxInput { name: string; date: string; budget: BudgetModel; ctx: BudgetContext }
/** Construit les fichiers du classeur (chemin → contenu XML). Séparé de la compression pour être testable. */
export function budgetWorkbook({ name, date, budget: b, ctx }: XlsxInput): Record<string, string> {
  const t = budgetTotals(b, ctx), R = t.resolved;
  // dépenses d'abord, puis recettes, dans l'ordre des catégories
  const ordered: BudgetLine[] = [];
  for (const flow of ["depense", "recette"] as const) for (const c of b.categories.filter((x) => x.flow === flow)) ordered.push(...b.lines.filter((l) => l.categoryId === c.id));
  const rowOf = new Map(ordered.map((l, i) => [l.id, i + 2]));
  const first = 2, last = ordered.length + 1;
  const depRows = ordered.filter((l) => flowOf(b, l) === "depense").map((l) => rowOf.get(l.id)!), recRows = ordered.filter((l) => flowOf(b, l) === "recette").map((l) => rowOf.get(l.id)!);
  const regBase = ordered.filter((l) => isRegistration(b, l) && (!l.formula || l.formula.type === "par-participant")).map((l) => rowOf.get(l.id)!);
  const depBase = ordered.filter((l) => flowOf(b, l) === "depense" && l.formula?.type !== "pct-depenses").map((l) => rowOf.get(l.id)!);
  const regRows = ordered.filter((l) => flowOf(b, l) === "recette" && isRegistration(b, l)).map((l) => rowOf.get(l.id)!);
  const SY = "'Synthèse'!", VS = "Versements!";

  // ── Versements ──
  const payRows: Row[] = [["Réf. ligne", "Poste", "Libellé", "Montant (€)", "Date"].map((v) => ({ v, s: S.head }))];
  for (const l of ordered) for (const p of l.payments ?? []) payRows.push([`L${rowOf.get(l.id)}`, l.label, p.label ?? "Versement", { v: p.amount, s: S.eur }, p.date ?? l.date ?? ""]);

  // ── Budget ──
  const head = ["Sens", "Catégorie", "Poste", "Fixe / variable", "Quantité", "Prix unitaire (€)", "Prévisionnel (€)", "Réel (€)", "Écart (€)", "TVA (%)", "Date", "Statut", "Fournisseur / financeur", "Versements", "Note", "Mode de calcul", ...b.columns.map((c) => c.name)];
  const rows: Row[] = [head.map((v) => ({ v, s: S.head }))];
  for (const l of ordered) {
    const r = rowOf.get(l.id)!, res = R.get(l.id)!, flow = flowOf(b, l), cat = b.categories.find((c) => c.id === l.categoryId)!;
    let g: Cell = { v: res.forecast, s: S.eur };
    if (l.formula?.type === "par-participant") g = { f: `${SY}$B$2*${num(l.formula.value)}`, v: res.forecast, s: S.eur };
    else if (l.formula?.type === "pct-inscriptions") g = { f: `${num(l.formula.value)}/100*${sumOf("G", regBase)}`, v: res.forecast, s: S.eur };
    else if (l.formula?.type === "pct-depenses") g = { f: `${num(l.formula.value)}/100*${sumOf("G", depBase)}`, v: res.forecast, s: S.eur };
    else if (l.qty != null && l.unitPrice != null) g = { f: `E${r}*F${r}`, v: res.forecast, s: S.eur };
    const h: Cell = l.payments?.length ? { f: `SUMIF(${VS}$A:$A,"L${r}",${VS}$D:$D)`, v: res.actual, s: S.eur } : { v: res.actual, s: S.eur };
    const st = STATUS_LABEL[flow];
    const i: Cell = l.payments?.length ? { f: `H${r}-G${r}`, v: res.diff ?? 0, s: S.eur } : { f: `IF(OR(H${r}<>0,L${r}="${st.engage}",L${r}="${st.regle}"),H${r}-G${r},"—")`, v: res.diff ?? "—", s: S.eur };
    rows.push([flow === "depense" ? "Dépense" : "Recette", cat.name, l.label, kindOf(l) === "fixe" ? "Fixe" : "Variable", l.qty ?? null, l.unitPrice != null ? { v: l.unitPrice, s: S.eur } : null, g, h, i, l.vat ?? null, l.date ?? "", st[l.status ?? "prevu"], l.party ?? "",
      (l.payments ?? []).map((p) => `${p.label ?? "Versement"} : ${String(p.amount).replace(".", ",")} €${p.date ? ` (${p.date})` : ""}`).join(" | "), l.note ?? "", forecastLabel(l) ?? "Saisi", ...b.columns.map((c) => l.extra?.[c.id] ?? null)]);
  }
  const tot = (label: string, rs: number[], a: { forecast: number; actual: number; diff: number }): Row => ["", label, "", "", "", "", { f: sumOf("G", rs), v: a.forecast, s: S.eurBold }, { f: sumOf("H", rs), v: a.actual, s: S.eurBold }, { f: sumOf("I", rs), v: a.diff, s: S.eurBold }];
  rows.push([]);
  const rDep = rows.length + 1; rows.push(tot("Total dépenses", depRows, t.depenses));
  const rRec = rows.length + 1; rows.push(tot("Total recettes", recRows, t.recettes));
  rows.push(["", "Solde (recettes − dépenses)", "", "", "", "", { f: `G${rRec}-G${rDep}`, v: t.solde.forecast, s: S.eurBold }, { f: `H${rRec}-H${rDep}`, v: t.solde.actual, s: S.eurBold }]);

  // ── Synthèse ──
  const rng = (col: string) => `Budget!$${col}$${first}:$${col}$${Math.max(first, last)}`;
  const fixed = ordered.filter((l) => flowOf(b, l) === "depense" && kindOf(l) === "fixe").reduce((s, l) => s + R.get(l.id)!.forecast, 0);
  const variable = ordered.filter((l) => flowOf(b, l) === "depense" && kindOf(l) === "variable").reduce((s, l) => s + R.get(l.id)!.forecast, 0);
  const regF = ordered.filter((l) => regRows.includes(rowOf.get(l.id)!)).reduce((s, l) => s + R.get(l.id)!.forecast, 0);
  const regA = ordered.filter((l) => regRows.includes(rowOf.get(l.id)!)).reduce((s, l) => s + R.get(l.id)!.actual, 0);
  const n = ctx.participants, contrib = n > 0 ? regF / n - variable / n : null;
  const ht = b.mode === "ht";
  // HT / TTC : une seule conversion selon le mode de saisie
  const conv = (flow: "Dépense" | "Recette", col: "G" | "H", to: "ht" | "ttc") => (ht === (to === "ht") ? `SUMIFS(${rng(col)},${rng("A")},"${flow}")` : `SUMPRODUCT((${rng("A")}="${flow}")*${rng(col)}${to === "ht" ? "/" : "*"}(1+${rng("J")}/100))`);
  const syn: Row[] = [
    ["Indicateur", "Prévisionnel", "Réel"].map((v) => ({ v, s: S.head })),
    ["Participants (total des courses)", n, { f: "B2", v: n }],
    ["Dépenses", { f: `Budget!G${rDep}`, v: t.depenses.forecast, s: S.eur }, { f: `Budget!H${rDep}`, v: t.depenses.actual, s: S.eur }],
    ["Recettes", { f: `Budget!G${rRec}`, v: t.recettes.forecast, s: S.eur }, { f: `Budget!H${rRec}`, v: t.recettes.actual, s: S.eur }],
    ["Solde", { f: "B4-B3", v: t.solde.forecast, s: S.eurBold }, { f: "C4-C3", v: t.solde.actual, s: S.eurBold }],
    ["Taux de couverture (recettes ÷ dépenses)", { f: 'IF(B3>0,B4/B3,"N/A")', v: t.depenses.forecast > 0 ? t.recettes.forecast / t.depenses.forecast : "N/A", s: S.pct }, { f: 'IF(C3>0,C4/C3,"N/A")', v: t.depenses.actual > 0 ? t.recettes.actual / t.depenses.actual : "N/A", s: S.pct }],
    ["Résultat par participant", { f: 'IF(B2>0,B5/B2,"N/A")', v: n > 0 ? t.solde.forecast / n : "N/A", s: S.eur }, { f: 'IF(C2>0,C5/C2,"N/A")', v: n > 0 ? t.solde.actual / n : "N/A", s: S.eur }],
    ["Recettes d'inscription", { f: sumOf("G", regRows, "Budget!"), v: regF, s: S.eur }, { f: sumOf("H", regRows, "Budget!"), v: regA, s: S.eur }],
    ["Recettes hors inscription", { f: "B4-B8", v: t.recettes.forecast - regF, s: S.eur }, { f: "C4-C8", v: t.recettes.actual - regA, s: S.eur }],
    ["Coûts fixes", { f: `SUMIFS(${rng("G")},${rng("A")},"Dépense",${rng("D")},"Fixe")`, v: fixed, s: S.eur }],
    ["Coûts variables", { f: `SUMIFS(${rng("G")},${rng("A")},"Dépense",${rng("D")},"Variable")`, v: variable, s: S.eur }],
    ["Recette moyenne d'inscription par coureur", { f: 'IF(B2>0,B8/B2,"N/A")', v: n > 0 ? regF / n : "N/A", s: S.eur }],
    ["Coût variable moyen par coureur", { f: 'IF(B2>0,B11/B2,"N/A")', v: n > 0 ? variable / n : "N/A", s: S.eur }],
    ["Contribution par coureur", { f: 'IF(B2>0,B12-B13,"N/A")', v: contrib ?? "N/A", s: S.eur }],
    ["Seuil d'équilibre (participants)", { f: 'IF(ISNUMBER(B14),IF(B14>0,ROUNDUP(B10/B14,0),"N/A"),"N/A")', v: contrib != null && contrib > 0 ? Math.ceil(fixed / contrib - 1e-9) : "N/A", s: S.bold }],
    ["Montants saisis en", ht ? "HT" : "TTC"],
    ["Dépenses HT", { f: conv("Dépense", "G", "ht"), v: t.ht.depenses.forecast, s: S.eur }, { f: conv("Dépense", "H", "ht"), v: t.ht.depenses.actual, s: S.eur }],
    ["Dépenses TTC", { f: conv("Dépense", "G", "ttc"), v: t.ttc.depenses.forecast, s: S.eur }, { f: conv("Dépense", "H", "ttc"), v: t.ttc.depenses.actual, s: S.eur }],
    ["Recettes HT", { f: conv("Recette", "G", "ht"), v: t.ht.recettes.forecast, s: S.eur }, { f: conv("Recette", "H", "ht"), v: t.ht.recettes.actual, s: S.eur }],
    ["Recettes TTC", { f: conv("Recette", "G", "ttc"), v: t.ttc.recettes.forecast, s: S.eur }, { f: conv("Recette", "H", "ttc"), v: t.ttc.recettes.actual, s: S.eur }],
    [],
    [{ v: `${name}${date ? ` — ${date}` : ""}`, s: S.bold }],
    [{ v: "Seuil d'équilibre = coûts fixes ÷ (recette moyenne d'inscription par coureur − coût variable moyen par coureur). N/A si cette contribution est nulle ou négative.", s: S.wrap }],
  ];

  // ── Trésorerie ──
  const tr = treasury(b, date, ctx);
  const tre: Row[] = [["Période", "Dates", "Dépenses prévues", "Recettes prévues", "Net prévu", "Trésorerie prévue (cumul)", "Dépenses réelles", "Recettes réelles", "Net réel", "Trésorerie réelle (cumul)"].map((v) => ({ v, s: S.head }))];
  if (tr) {
    tr.rows.forEach((x, k) => { const r = k + 2; tre.push([x.label, x.range, { v: x.planned.dep, s: S.eur }, { v: x.planned.rec, s: S.eur }, { f: `D${r}-C${r}`, v: x.planned.net, s: S.eur }, { f: k ? `F${r - 1}+E${r}` : `E${r}`, v: x.planned.cum, s: S.eurBold }, { v: x.actual.dep, s: S.eur }, { v: x.actual.rec, s: S.eur }, { f: `H${r}-G${r}`, v: x.actual.net, s: S.eur }, { f: k ? `J${r - 1}+I${r}` : `I${r}`, v: x.actual.cum, s: S.eurBold }]); });
    tre.push([], ["Sans date (hors cumul, net)", "", "", "", { v: tr.undated.planned, s: S.eur }, "", "", "", { v: tr.undated.actual, s: S.eur }]);
  } else tre.push(["Renseignez la date de l'événement pour calculer le plan de trésorerie."]);

  const sheets = [
    { name: "Budget", xml: sheetXml(rows, [10, 24, 34, 12, 10, 14, 15, 14, 13, 8, 12, 11, 22, 34, 30, 30, ...b.columns.map(() => 16)]) },
    { name: "Synthèse", xml: sheetXml(syn, [44, 16, 16]) },
    { name: "Trésorerie", xml: sheetXml(tre, [26, 26, 16, 16, 14, 18, 16, 16, 14, 18]) },
    { name: "Versements", xml: sheetXml(payRows, [12, 34, 24, 14, 12]) },
  ];
  const files: Record<string, string> = {
    "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>`,
    "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`,
    "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    "xl/styles.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/><numFmt numFmtId="165" formatCode="0.0%"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F6"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="7"><xf/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/><xf numFmtId="164" applyNumberFormat="1"/><xf numFmtId="165" applyNumberFormat="1"/><xf numFmtId="164" fontId="1" applyNumberFormat="1" applyFont="1"/><xf fontId="1" applyFont="1"/><xf applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf></cellXfs></styleSheet>`,
  };
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = s.xml; });
  return files;
}
export async function budgetXlsx(input: XlsxInput): Promise<Blob> {
  const { default: JSZip } = await import("jszip");
  const zip = new JSZip(), files = budgetWorkbook(input);
  for (const [p, x] of Object.entries(files)) zip.file(p, x);
  return zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", compression: "DEFLATE" });
}
