import { describe, it, expect } from "vitest";
import { defaultBudget, budgetOf, budgetTotals, feeAmount, normalizeBudget, patchLine, addLine, removeLine, moveLine, dropLine, duplicateLine, addCategory, removeCategory, moveCategory, addColumn, removeColumn, columnSum, timeline, undatedActual, lineAlert, budgetCsv, toggleBuiltin, resolveLines, synthesis, treasury, syncRegistrations, setForecastMode, addPayment, removePayment, vatPair, budgetContext, raceFee, type BudgetModel } from "../src/lib/budget";
import { prepReport } from "../src/lib/race-prep";
import type { EventModel } from "../src/lib/events";

const ev = (p: Partial<EventModel> = {}): EventModel => ({ id: "e", name: "Trail", organizer: "", date: "2027-06-20", place: "", region: "", description: "", rules: "", practical: "", registrationUrl: "", origin: "mine", createdAt: 0, team: [], volunteers: [], posts: [],
  races: [{ id: "c10", label: "10 km", sport: "trail", distanceKm: 10, gainM: 300, startTime: "9:00", maxHours: 3, fee: "15 €", participants: 120 }, { id: "c20", label: "20 km", sport: "trail", distanceKm: 20, gainM: 900, startTime: "8:00", maxHours: 5, fee: "22,50 € (25 € sur place)", participants: 80 }, { id: "c5", label: "5 km", sport: "trail", distanceKm: 5, gainM: 100, startTime: "10:00", maxHours: 2 }], ...p });

describe("budget de départ", () => {
  it("catégories types, ancien budget repris en prévisionnel, inscriptions = participants × tarif", () => {
    const b = defaultBudget(ev({ prep: { budget: { medical: 800, chrono: 1200 } } }));
    expect(b.categories.filter((c) => c.flow === "depense")).toHaveLength(10); expect(b.categories.filter((c) => c.flow === "recette")).toHaveLength(5);
    expect(b.lines.find((l) => l.label === "Dispositif médical")).toMatchObject({ categoryId: "securite", forecast: 800 });
    expect(b.lines.find((l) => l.label === "Chronométrage")).toMatchObject({ categoryId: "chrono", forecast: 1200 });
    const ins = b.lines.filter((l) => l.categoryId === "inscriptions"), R = resolveLines(b);
    expect(ins.map((l) => R.get(l.id)!.forecast)).toEqual([1800, 1800, 0]); expect(ins[0]).toMatchObject({ qty: 120, unitPrice: 15, source: "race:c10", kind: "variable" }); // 120 × 15 ; 80 × 22,50 ; 5 km sans tarif ni effectif
    expect(ins[2].note).toMatch(/tarif/);
  });
  it("lecture du tarif", () => { expect(feeAmount("25 €")).toBe(25); expect(feeAmount("18,50")).toBe(18.5); expect(feeAmount("Gratuit")).toBeNull(); expect(feeAmount(undefined)).toBeNull(); });
  it("budget enregistré prioritaire, nettoyé ; sinon budget de départ", () => {
    expect(budgetOf(ev()).lines.length).toBeGreaterThan(10);
    const raw = { categories: [{ id: "a", name: "A", flow: "depense" }, { id: "x", name: "pirate", flow: "autre" }], lines: [{ id: "l1", categoryId: "a", label: "Ok", forecast: "100", actual: 50.555, date: "2027-01-02", status: "regle", extra: { k: 3, inconnu: 1 } }, { id: "l2", categoryId: "x", label: "orpheline", forecast: 1, actual: 0 }], columns: [{ id: "k", name: "Quantité", kind: "nombre" }], hidden: ["note", "bidon"] };
    const b = normalizeBudget(raw)!;
    expect(b.categories.map((c) => c.id)).toEqual(["a"]); expect(b.lines).toHaveLength(1);
    expect(b.lines[0]).toMatchObject({ forecast: 100, actual: 50.56, extra: { k: 3 } }); expect(b.hidden).toEqual(["note"]);
    expect(budgetOf(ev({ budget: b })).lines).toHaveLength(1);
  });
});

describe("calculs", () => {
  const b: BudgetModel = { v: 1, columns: [], categories: [{ id: "d1", name: "Sécurité", flow: "depense" }, { id: "d2", name: "Ravitos", flow: "depense" }, { id: "r1", name: "Inscriptions", flow: "recette" }], lines: [
    { id: "a", categoryId: "d1", label: "Secours", forecast: 1000, actual: 1200, date: "2027-03-01" },
    { id: "b", categoryId: "d2", label: "Eau", forecast: 300, actual: 250, date: "2027-05-10" },
    { id: "c", categoryId: "r1", label: "10 km", forecast: 2000, actual: 1500, status: "engage", date: "2027-04-01" },
    { id: "d", categoryId: "r1", label: "20 km", forecast: 800, actual: 600, status: "regle" },
  ] };
  it("totaux, sous-totaux, soldes, écarts et taux de réalisation", () => {
    const t = budgetTotals(b);
    expect(t.depenses).toMatchObject({ forecast: 1300, actual: 1450, diff: 150 }); expect(t.recettes).toMatchObject({ forecast: 2800, actual: 2100 });
    expect(t.solde).toEqual({ forecast: 1500, actual: 650 });
    expect(t.categories.map((c) => `${c.category.id}:${c.forecast}/${c.actual}/${c.alerts}`)).toEqual(["d1:1000/1200/1", "d2:300/250/0", "r1:2800/2100/1"]);
    expect(t.depenses.rate).toBeCloseTo(1450 / 1300, 6);
  });
  it("dépassements et manques : une recette non encaissée n'est pas un manque", () => {
    expect(lineAlert(b, b.lines[0])).toBe("depassement"); expect(lineAlert(b, b.lines[1])).toBeNull();
    expect(lineAlert(b, b.lines[2])).toBeNull(); expect(lineAlert(b, b.lines[3])).toBe("manque");
    expect(budgetTotals(b).alerts.map((a) => `${a.line.id}:${a.kind}:${a.diff}`).sort()).toEqual(["a:depassement:200", "d:manque:-200"]);
  });
  it("évolution cumulée par date ; montants sans date signalés", () => {
    expect(timeline(b)).toEqual([{ date: "2027-03-01", depenses: 1200, recettes: 0 }, { date: "2027-04-01", depenses: 1200, recettes: 1500 }, { date: "2027-05-10", depenses: 1450, recettes: 1500 }]);
    expect(undatedActual(b)).toBe(600);
  });
  it("lignes : ajout après une ligne, modification, duplication, déplacement dans la catégorie et vers une autre, suppression", () => {
    let y: BudgetModel = b; const r = addLine(y, "d1", "a"); y = patchLine(r.budget, r.id, { label: "Ambulance", forecast: 400 });
    expect(y.lines.map((l) => l.id).slice(0, 2)).toEqual(["a", r.id]);
    y = moveLine(y, r.id, -1); expect(y.lines[0].id).toBe(r.id); expect(moveLine(y, r.id, -1)).toBe(y);
    y = duplicateLine(y, r.id); expect(y.lines[1].label).toBe("Ambulance (copie)");
    y = dropLine(y, y.lines[1].id, "b"); expect(y.lines.find((l) => l.label === "Ambulance (copie)")!.categoryId).toBe("d2");
    y = removeLine(y, r.id); expect(y.lines.some((l) => l.id === r.id)).toBe(false);
  });
  it("catégories et colonnes personnalisées (somme des colonnes numériques)", () => {
    let x = addCategory(b, "depense", "Médailles").budget; const id = x.categories.at(-1)!.id;
    x = moveCategory(x, id, -1); expect(x.categories.filter((c) => c.flow === "depense").map((c) => c.name)).toEqual(["Sécurité", "Médailles", "Ravitos"]);
    x = addColumn(x, "Quantité", "nombre"); const k = x.columns[0].id;
    x = patchLine(patchLine(x, "a", { extra: { [k]: 2 } }), "b", { extra: { [k]: 5 } });
    expect(columnSum(x, k)).toBe(7); expect(columnSum(x, k, "d1")).toBe(2);
    x = removeColumn(x, k); expect(x.columns).toEqual([]); expect(x.lines.find((l) => l.id === "a")!.extra).toEqual({});
    const moved = removeCategory(x, "d2", "d1"); expect(moved.lines.filter((l) => l.categoryId === "d1").length).toBe(x.lines.filter((l) => l.categoryId === "d1" || l.categoryId === "d2").length);
    expect(removeCategory(x, "d2").lines.some((l) => l.categoryId === "d2")).toBe(false);
    expect(toggleBuiltin(x, "note").hidden).toEqual(["note"]);
  });
  it("export tableur (Excel français) et dossier de préparation", () => {
    const csv = budgetCsv(b).replace("﻿", "").split("\r\n");
    expect(csv[0]).toMatch(/^Type;Catégorie;Poste;Fixe \/ variable;Quantité;Prix unitaire \(€\);Prévisionnel \(€\);Calcul;Réel \(€\);Écart \(€\)/);
    expect(csv.find((l) => l.startsWith("Solde"))).toMatch(/;1500;/);
    const rep = prepReport(ev({ budget: b }), {}).find((s) => s.title === "Budget")!;
    expect(rep.lines.at(-1)).toMatch(/Solde : prévu 1[\s ]?500 €/);
  });
});

describe("budget v2", () => {
  const base = (): BudgetModel => ({ v: 1, columns: [], categories: [{ id: "d", name: "Dépenses", flow: "depense" }, { id: "ins", name: "Inscriptions", flow: "recette", registration: true }, { id: "sp", name: "Partenaires", flow: "recette" }], lines: [
    { id: "secu", categoryId: "d", label: "Secours", forecast: 1500, actual: 0 },
    { id: "tee", categoryId: "d", label: "Tee-shirts", forecast: 0, actual: 0, qty: 200, unitPrice: 4.5 },
    { id: "med", categoryId: "d", label: "Médailles", forecast: 0, actual: 0, formula: { type: "par-participant", value: 2 } },
    { id: "plat", categoryId: "d", label: "Frais de plateforme", forecast: 0, actual: 0, formula: { type: "pct-inscriptions", value: 0.5 } },
    { id: "imp", categoryId: "d", label: "Imprévus", forecast: 0, actual: 0, formula: { type: "pct-depenses", value: 10 } },
    { id: "r1", categoryId: "ins", label: "10 km", forecast: 0, actual: 0, qty: 200, unitPrice: 20 },
    { id: "s1", categoryId: "sp", label: "Sponsor", forecast: 1000, actual: 0, status: "engage" },
  ] });
  const ctx = { participants: 200 };
  it("écart affiché seulement si un réel est saisi ou la ligne engagée / payée ; pas d'alerte sinon", () => {
    const R = resolveLines(base(), ctx);
    expect(R.get("secu")).toMatchObject({ forecast: 1500, actual: 0, engaged: false, diff: null, alert: null });
    const b2 = patchLine(base(), "secu", { status: "engage" }); expect(resolveLines(b2, ctx).get("secu")!.diff).toBe(-1500);
    const b3 = patchLine(base(), "secu", { actual: 1700 }); expect(resolveLines(b3, ctx).get("secu")).toMatchObject({ diff: 200, alert: "depassement" });
    expect(budgetTotals(base(), ctx).depenses.diff).toBe(0);
  });
  it("quantité × prix unitaire, formules sans boucle de dépendance", () => {
    const R = resolveLines(base(), ctx);
    expect(R.get("tee")).toMatchObject({ forecast: 900, computed: "qty" });
    expect(R.get("med")).toMatchObject({ forecast: 400, computed: "par-participant" });
    expect(R.get("plat")!.forecast).toBe(20); // 0,5 % de 4 000
    expect(R.get("imp")!.forecast).toBe(282); // 10 % de (1500 + 900 + 400 + 20), sans lui-même
    expect(resolveLines(base(), { participants: 300 }).get("imp")!.forecast).toBe(302);
  });
  it("mode du prévisionnel : valeur, quantité × prix, formule", () => {
    let b = setForecastMode(base(), "secu", "qty"); expect(b.lines[0]).toMatchObject({ qty: 1, unitPrice: 1500 });
    b = setForecastMode(b, "secu", "pct-depenses", 5); expect(b.lines[0].formula).toEqual({ type: "pct-depenses", value: 5 }); expect(b.lines[0].qty).toBeUndefined();
    b = setForecastMode(b, "secu", "valeur"); expect(b.lines[0].formula).toBeUndefined(); expect(b.lines[0].forecast).toBe(1500);
  });
  it("versements : le réel est leur somme, % réglé", () => {
    let b = addPayment(base(), "s1", { amount: 400, date: "2027-03-01", label: "Acompte" });
    b = addPayment(b, "s1", { amount: 300, label: "Versement 2" });
    expect(resolveLines(b, ctx).get("s1")).toMatchObject({ actual: 700, diff: -300, paidPct: 0.7 });
    const pid = b.lines.find((l) => l.id === "s1")!.payments![0].id; b = removePayment(b, "s1", pid);
    expect(resolveLines(b, ctx).get("s1")!.actual).toBe(300);
  });
  it("synthèse : couverture, résultat par participant, seuil d'équilibre (N/A si contribution ≤ 0)", () => {
    const s = synthesis(base(), ctx);
    // dépenses 3102 ; recettes 5000 ; fixes = secu + tee + plat + imp = 1500 + 900 + 20 + 282 ; variables = médailles 400
    expect(s.registration.forecast).toBe(4000); expect(s.other.forecast).toBe(1000);
    expect(s.coverage.forecast).toBeCloseTo(5000 / 3102, 6); expect(s.resultPerParticipant.forecast).toBe(9.49);
    expect(s.fixed).toBe(2702); expect(s.variable).toBe(400); expect(s.contribution).toBe(18);
    expect(s.breakEven).toBe(Math.ceil(2702 / 18));
    const cheap = patchLine(base(), "r1", { unitPrice: 2 }); expect(synthesis(cheap, ctx).breakEven).toBeNull();
    expect(synthesis(base(), { participants: 0 }).breakEven).toBeNull();
  });
  it("TVA : HT et TTC selon le mode de saisie", () => {
    const b = { ...base(), lines: base().lines.map((l) => (l.id === "secu" ? { ...l, vat: 20 } : l)) };
    expect(vatPair(b, b.lines[0], 120)).toEqual({ ht: 100, ttc: 120 });
    expect(vatPair({ ...b, mode: "ht" }, b.lines[0], 100)).toEqual({ ht: 100, ttc: 120 });
    const t = budgetTotals(b, ctx); expect(t.ttc.depenses.forecast).toBe(t.depenses.forecast); expect(t.ht.depenses.forecast).toBe(r(t.depenses.forecast - 250));
  });
  it("trésorerie par période autour du jour J ; flux réels aux dates des versements", () => {
    let b = patchLine(patchLine(base(), "secu", { date: "2027-05-01" }), "r1", { date: "2027-06-15" });
    b = addPayment(b, "s1", { amount: 500, date: "2027-01-10" });
    const tr = treasury(b, "2027-06-20", ctx)!;
    const row = (k: string) => tr.rows.find((x) => x.key === k)!;
    expect(row("m2").planned.dep).toBe(1500); expect(row("course").planned.rec).toBe(4000);
    expect(row("m6").actual.rec).toBe(500); expect(row("m+1").actual.cum).toBe(500);
    expect(row("m+1").planned.cum).toBe(2500);
    expect(tr.undated.planned).toBe(r(1000 - 900 - 400 - 20 - 282));
    expect(treasury(b, "", ctx)).toBeNull();
  });
  it("génération des recettes d'inscription depuis les courses : création puis mise à jour sans doublon", () => {
    const e = ev(); const empty: BudgetModel = { v: 1, columns: [], categories: [{ id: "x", name: "Divers", flow: "recette" }], lines: [] };
    const a = syncRegistrations(empty, e.races); expect(a.created).toBe(3); expect(a.skipped).toEqual(["5 km"]);
    expect(a.budget.categories.find((c) => c.registration)!.name).toBe("Inscriptions");
    const races = e.races.map((r) => (r.id === "c10" ? { ...r, price: 18, participants: 150 } : r));
    const b = syncRegistrations(a.budget, races); expect(b.created).toBe(0); expect(b.updated).toBe(2);
    expect(b.budget.lines.find((l) => l.source === "race:c10")).toMatchObject({ qty: 150, unitPrice: 18 });
    expect(b.budget.lines).toHaveLength(3);
    expect(raceFee({ price: 0, fee: "15 €" })).toBe(0); expect(raceFee({ fee: "15 €" })).toBe(15);
    expect(budgetContext(e).participants).toBe(200);
  });
  it("nettoyage des nouveaux champs", () => {
    const b = normalizeBudget({ mode: "ht", categories: [{ id: "inscriptions", name: "Inscriptions", flow: "recette" }], lines: [{ id: "l", categoryId: "inscriptions", label: "x", forecast: 0, actual: 0, qty: "3", unitPrice: 2, formula: { type: "pirate", value: 1 }, kind: "variable", vat: 20, payments: [{ amount: "10", date: "2027-01-01", label: "Acompte" }, { amount: "abc" }] }] })!;
    expect(b.mode).toBe("ht"); expect(b.categories[0].registration).toBe(true);
    expect(b.lines[0]).toMatchObject({ qty: 3, unitPrice: 2, kind: "variable", vat: 20 }); expect(b.lines[0].formula).toBeUndefined();
    expect(b.lines[0].payments).toHaveLength(1); expect(b.lines[0].payments![0]).toMatchObject({ amount: 10, label: "Acompte" });
  });
});
const r = (n: number) => Math.round(n * 100) / 100;
