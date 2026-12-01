import { describe, it, expect } from "vitest";
import { defaultBudget, budgetOf, budgetTotals, feeAmount, normalizeBudget, patchLine, addLine, removeLine, moveLine, dropLine, duplicateLine, addCategory, removeCategory, moveCategory, addColumn, removeColumn, columnSum, timeline, undatedActual, lineAlert, budgetCsv, toggleBuiltin, type BudgetModel } from "../src/lib/budget";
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
    const ins = b.lines.filter((l) => l.categoryId === "inscriptions");
    expect(ins.map((l) => l.forecast)).toEqual([1800, 1800, 0]); // 120 × 15 ; 80 × 22,50 ; 5 km sans tarif ni effectif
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
    expect(csv[0]).toMatch(/^Type;Catégorie;Poste;Prévisionnel \(€\);Réel \(€\);Écart \(€\)/);
    expect(csv.find((l) => l.startsWith("Solde"))).toMatch(/;1500;/);
    const rep = prepReport(ev({ budget: b }), {}).find((s) => s.title === "Budget")!;
    expect(rep.lines.at(-1)).toMatch(/Solde : prévu 1[\s ]?500 €/);
  });
});
