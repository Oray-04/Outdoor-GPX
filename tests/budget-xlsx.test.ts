import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { writeFileSync } from "node:fs";
import { budgetWorkbook } from "../src/lib/budget-xlsx";
import { parseCsv, parseXlsx, parseAmount, evalSimpleFormula, guessColumns, guessCategory, previewImport, applyImport, budgetBackup, readBackup } from "../src/lib/budget-import";
import { defaultBudget, resolveLines, type BudgetModel } from "../src/lib/budget";

const model = (): BudgetModel => ({ v: 1, columns: [{ id: "k1", name: "Devis n°", kind: "texte" }], categories: [{ id: "d", name: "Sécurité", flow: "depense" }, { id: "inscriptions", name: "Inscriptions", flow: "recette", registration: true }, { id: "d2", name: "Récompenses", flow: "depense" }, { id: "sp", name: "Partenaires", flow: "recette" }], lines: [
  { id: "secu", categoryId: "d", label: "Secours <DPS> & co", forecast: 1500, actual: 0, vat: 20, date: "2027-05-01", extra: { k1: "D-12" } },
  { id: "r1", categoryId: "inscriptions", label: "10 km", forecast: 0, actual: 0, qty: 200, unitPrice: 20, kind: "variable", date: "2027-06-15" },
  { id: "med", categoryId: "d2", label: "Médailles", forecast: 0, actual: 0, formula: { type: "par-participant", value: 2 } },
  { id: "plat", categoryId: "d", label: "Plateforme", forecast: 0, actual: 0, formula: { type: "pct-inscriptions", value: 0.5 } },
  { id: "imp", categoryId: "d2", label: "Imprévus", forecast: 0, actual: 0, formula: { type: "pct-depenses", value: 10 } },
  { id: "s1", categoryId: "sp", label: "Sponsor", forecast: 1000, actual: 0, status: "engage", payments: [{ id: "p1", amount: 400, date: "2027-03-01", label: "Acompte" }] },
] });
const ctx = { participants: 200 };
async function zipOf(files: Record<string, string>) { const z = new JSZip(); for (const [p, x] of Object.entries(files)) z.file(p, x); return z.generateAsync({ type: "uint8array" }); }
const cellAt = (xml: string, ref: string) => xml.match(new RegExp(`<c r="${ref}"[^>]*?(?:/>|>([\\s\\S]*?)</c>)`))?.[1]?.replace(/&quot;/g, '"') ?? "";

describe("export xlsx", () => {
  const files = budgetWorkbook({ name: "Trail", date: "2027-06-20", budget: model(), ctx });
  const sheet = files["xl/worksheets/sheet1.xml"], syn = files["xl/worksheets/sheet2.xml"], tre = files["xl/worksheets/sheet3.xml"], pay = files["xl/worksheets/sheet4.xml"];
  it("quatre feuilles, recalcul à l'ouverture", () => {
    expect(files["xl/workbook.xml"]).toMatch(/name="Budget".*name="Synthèse".*name="Trésorerie".*name="Versements"/);
    expect(files["xl/workbook.xml"]).toContain('fullCalcOnLoad="1"');
  });
  it("formules réelles : quantité × prix, % des inscriptions, % des dépenses (sans elle-même), participants, totaux", () => {
    // ordre : Sécurité (secu, plat), Récompenses (med, imp), Inscriptions (r1), Partenaires (s1)
    expect(cellAt(sheet, "C2")).toContain("Secours &lt;DPS&gt; &amp; co");
    expect(cellAt(sheet, "G3")).toContain("<f>0.5/100*SUM(G6)</f>");
    expect(cellAt(sheet, "G4")).toContain("<f>'Synthèse'!$B$2*2</f><v>400</v>");
    expect(cellAt(sheet, "G5")).toContain("<f>10/100*SUM(G2:G4)</f>");
    expect(cellAt(sheet, "G6")).toContain("<f>E6*F6</f><v>4000</v>");
    expect(cellAt(sheet, "H7")).toContain('SUMIF(Versements!$A:$A,"L7",Versements!$D:$D)');
    expect(cellAt(sheet, "I2")).toContain('IF(OR(H2&lt;&gt;0,L2="Engagé",L2="Payé"),H2-G2,"—")');
    expect(sheet).toContain("<f>SUM(G2:G5)</f>"); expect(sheet).toContain("<f>SUM(G6:G7)</f>");
    expect(cellAt(sheet, "Q2")).toContain("D-12");
    expect(cellAt(pay, "A2")).toContain("L7");
  });
  it("synthèse et trésorerie en formules", () => {
    expect(syn).toContain("ROUNDUP(B10/B14,0)"); expect(syn).toContain("SUMPRODUCT"); expect(syn).toContain("IF(B3&gt;0,B4/B3,&quot;N/A&quot;)");
    expect(tre).toContain("<f>F2+E3</f>"); expect(tre).toContain("Semaine de course");
  });
  it("relu par l'import : colonnes reconnues, formules reprises", async () => {
    const bytes = await zipOf(files);
    if (process.env.XLSX_OUT) writeFileSync(`${process.env.XLSX_OUT}/budget-test.xlsx`, bytes); // fichier pour vérification dans un tableur
    const { grid, sheet: name } = await parseXlsx(bytes); expect(name).toBe("Budget");
    const g = guessColumns(grid); expect(g.headerRow).toBe(0); expect(g.map).toMatchObject({ category: 1, label: 2, qty: 4, unitPrice: 5, total: 6, note: 14 });
    const rows = previewImport(grid, g.headerRow, g.map, defaultBudget({ races: [] }).categories);
    const byLabel = Object.fromEntries(rows.map((r) => [r.label, r]));
    expect(byLabel["10 km"]).toMatchObject({ qty: 200, unitPrice: 20, forecast: 4000, categoryId: "inscriptions" });
    expect(byLabel["Médailles"]).toMatchObject({ forecast: 400, categoryId: "recompenses" });
    expect(byLabel["Médailles"].issues[0]).toMatch(/valeur calculée/);
    expect(rows.filter((r) => !r.include).length).toBe(3); // totaux et solde
  });
});

describe("import", () => {
  it("CSV français avec titres de section, montants variés, formules, texte", () => {
    const csv = "Budget trail 2027\n\nPoste;Qté;PU;Montant;Commentaire\nSÉCURITÉ\nAmbulance;;;\"1 200,00 €\";devis reçu\nSignaleurs;20;0;0;\nRavito eau;=10*3,5;;35;\nAffiches;;;=SOMME(A1:A3);\nFlyers;;;à voir;\nTotal;;;1 235;\n";
    const grid = parseCsv(csv), g = guessColumns(grid);
    expect(g.headerRow).toBe(2); expect(g.map).toMatchObject({ label: 0, qty: 1, unitPrice: 2, total: 3, note: 4 });
    const cats = defaultBudget({ races: [] }).categories, rows = previewImport(grid, g.headerRow, g.map, cats);
    expect(rows.map((r) => r.label)).toEqual(["Ambulance", "Signaleurs", "Ravito eau", "Affiches", "Flyers", "Total"]);
    expect(rows[0]).toMatchObject({ forecast: 1200, categoryId: "securite", note: "devis reçu" });
    expect(rows[1].categoryId).toBe("securite");
    expect(rows[2]).toMatchObject({ forecast: 35, categoryId: "ravitos" });
    expect(rows[3].issues[0]).toMatch(/formule non reconnue/); expect(rows[3].categoryId).toBe("communication");
    expect(rows[4].issues[0]).toMatch(/texte « à voir »/);
    expect(rows[5].include).toBe(false);
  });
  it("nombres et formules simples", () => {
    expect(parseAmount("1 500,50 €")).toBe(1500.5); expect(parseAmount("1,500.50")).toBe(1500.5); expect(parseAmount("1.500,5")).toBe(1500.5); expect(parseAmount("(200)")).toBe(-200); expect(parseAmount("abc")).toBeNull();
    expect(evalSimpleFormula("=2*(3+4,5)")).toBe(15); expect(evalSimpleFormula("=A1*2")).toBeNull(); expect(evalSimpleFormula("=1/0")).toBeNull(); expect(evalSimpleFormula("=alert(1)")).toBeNull();
  });
  it("catégorie proposée selon le libellé", () => {
    const cats = defaultBudget({ races: [] }).categories;
    expect(guessCategory("Subvention mairie", cats)).toBe("subventions"); expect(guessCategory("Location barnums", cats)).toBe("logistique"); expect(guessCategory("Truc inconnu", cats)).toBe("autres-dep"); expect(guessCategory("Ravitaillements", cats)).toBe("ravitos");
  });
  it("ajout ou remplacement ; sauvegarde JSON relue", () => {
    const b = model(), rows = [{ row: 2, include: true, label: "Barrières", categoryId: "d", forecast: 300, issues: [] }, { row: 3, include: false, label: "Total", categoryId: "d", forecast: 9, issues: [] }];
    const add = applyImport(b, rows, "ajouter"); expect(add.lines).toHaveLength(7); expect(add.lines[4].label).toBe("Barrières");
    expect(applyImport(b, rows, "remplacer").lines.map((l) => l.label)).toEqual(["Barrières"]);
    const back = readBackup(budgetBackup({ id: "e", name: "Trail" }, b));
    expect(back.event).toEqual({ id: "e", name: "Trail" }); expect(resolveLines(back.budget, ctx).get("imp")!.forecast).toBe(resolveLines(b, ctx).get("imp")!.forecast);
    expect(() => readBackup("pas du json")).toThrow(/JSON/); expect(() => readBackup("{}")).toThrow(/Aucun budget/);
  });
});
