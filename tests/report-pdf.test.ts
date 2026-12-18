import { describe, expect, it } from "vitest";
import { writeFileSync } from "node:fs";
import { planningPdfDoc } from "../src/lib/planning-pdf";
import { budgetPdfDoc } from "../src/lib/budget-pdf";
import type { PlanningModel, PlanTask } from "../src/lib/planning";
import type { BudgetModel } from "../src/lib/budget";

const T = (id: string, title: string, start: string, end: string, x: Partial<PlanTask> = {}): PlanTask => ({ id, title, start, end, state: "a-faire", priority: "normale", progress: 0, deps: [], subtasks: [], ...x });
const planning: PlanningModel = { v: 2, groups: ["Sécurité", "Administratif", "Budget", "Logistique", "Communication"], tasks: [
  T("t1", "Choisir le logo", "2026-10-01", "2026-10-15", { state: "termine", progress: 100, group: "Communication" }),
  T("t2", "Retenir l’équipe de secours et l’assistance médicale", "2026-12-01", "2026-12-20", { state: "en-cours", progress: 40, priority: "critique", owner: "Marie Bernard", group: "Sécurité" }),
  T("t3", "Informer gendarmerie, pompiers, SAMU", "2027-03-01", "2027-03-20", { priority: "haute", group: "Sécurité" }),
  T("t4", "Établir le budget prévisionnel", "2026-12-01", "2026-12-20", { state: "en-cours", progress: 60, owner: "Sophie Martin", group: "Budget" }),
  T("t5", "Obtenir les accords des communes et de l’ONF", "2026-12-10", "2027-02-20", { state: "bloque", blockedReason: "En attente de la réponse de l’ONF", priority: "haute", owner: "Paul Vidal", group: "Administratif" }),
  T("t6", "Déposer le dossier en préfecture", "2027-04-20", "2027-05-09", { priority: "critique", group: "Administratif" }),
  T("t7", "Recruter les bénévoles", "2027-02-15", "2027-05-31", { group: "Logistique" }),
  T("t8", "Commander les dossards", "2027-04-01", "2027-04-15", { group: "Logistique" }),
  T("m1", "Ouverture des inscriptions", "2027-01-15", "2027-01-15", { milestone: true }),
] };
const cat = (id: string, name: string, flow: "depense" | "recette", registration = false) => ({ id, name, flow, ...(registration ? { registration } : {}) });
const L = (id: string, categoryId: string, label: string, forecast: number, actual: number, status: "prevu" | "engage" | "regle", date?: string, x = {}) => ({ id, categoryId, label, forecast, actual, status, ...(date ? { date } : {}), ...x });
const budget: BudgetModel = { v: 1, columns: [], categories: [cat("sec", "Sécurité", "depense"), cat("rav", "Ravitaillement", "depense"), cat("chr", "Chronométrage", "depense"), cat("log", "Logistique", "depense"), cat("dos", "Dossards et lots", "depense"), cat("adm", "Administratif", "depense"), cat("com", "Communication", "depense"),
  cat("ins", "Inscriptions", "recette", true), cat("par", "Partenaires", "recette"), cat("sub", "Subventions", "recette"), cat("buv", "Buvette", "recette")], lines: [
  L("l1", "sec", "Secours et poste médical avancé", 4200, 1200, "engage", "2027-06-20"), L("l2", "sec", "Signaleurs et balisage", 1100, 0, "prevu", "2027-06-13"),
  L("l3", "rav", "Ravitaillements (3 postes)", 2600, 0, "prevu", "2027-06-15"), L("l4", "rav", "Eau et gobelets réutilisables", 450, 450, "regle", "2026-12-05"),
  L("l5", "chr", "Prestation chronométrage à puces", 2300, 690, "engage", "2027-06-01"), L("l6", "log", "Location barnums et sono", 900, 0, "prevu", "2027-06-20"),
  L("l7", "log", "Navette parking – départ", 1300, 0, "prevu", "2027-06-28"), L("l8", "dos", "Dossards", 0, 360, "regle", "2026-12-01", { qty: 300, unitPrice: 1.2 }),
  L("l9", "dos", "Lots finishers", 0, 0, "prevu", "2027-05-25", { qty: 300, unitPrice: 6 }), L("l10", "adm", "Assurance RC organisateur", 620, 620, "regle", "2026-11-20"),
  L("l11", "adm", "Redevances communes et ONF", 400, 0, "prevu", "2027-04-10"), L("l12", "com", "Affiches et flyers", 380, 380, "regle", "2026-11-28"),
  L("r1", "ins", "Inscriptions 12 km", 0, 1260, "engage", "2027-05-01", { qty: 180, unitPrice: 18 }), L("r2", "ins", "Inscriptions 25 km", 0, 1050, "engage", "2027-05-01", { qty: 120, unitPrice: 28 }),
  L("r3", "par", "Partenaires privés", 6500, 2500, "engage", "2027-03-01"), L("r4", "sub", "Subvention de la commune", 2500, 0, "prevu", "2027-05-10"),
  L("r5", "sub", "Subvention du département", 1500, 0, "prevu", "2027-06-01"), L("r6", "buv", "Buvette d’arrivée", 900, 0, "prevu", "2027-06-20"),
] };
const event = { name: "Trail des Trois Cols", date: "2027-06-20", place: "Valloire (Savoie)" };
const out = process.env.PDF_OUT;

describe("export PDF du planning", () => {
  it("frise puis liste détaillée, en A4 paysage", async () => {
    const d = await planningPdfDoc({ event, planning, today: "2026-12-18", compress: false });
    expect(d.getNumberOfPages()).toBe(2);
    expect(d.internal.pageSize.getWidth()).toBeGreaterThan(d.internal.pageSize.getHeight());
    const raw = d.output();
    for (const s of ["Planning de l", "Choisir le logo", "Recruter les b", "Jalons", "Page 1 / 2", "Page 2 / 2", "Avancement global"]) expect(raw).toContain(s);
    if (out) writeFileSync(`${out}/planning.pdf`, Buffer.from(d.output("arraybuffer")));
  });
  it("planning vide : document valide, message clair", async () => {
    const d = await planningPdfDoc({ event, planning: { v: 2, groups: [], tasks: [] }, today: "2026-12-18", compress: false });
    expect(d.output()).toContain("Aucune t");
  });
  it("beaucoup de tâches : la frise continue sur les pages suivantes", async () => {
    const many: PlanningModel = { ...planning, tasks: Array.from({ length: 60 }, (_, k) => T(`x${k}`, `Tâche ${k + 1}`, "2027-01-01", "2027-02-01", { group: `Groupe ${k % 4}` })) };
    const d = await planningPdfDoc({ event, planning: many, today: "2026-12-18", compress: false });
    expect(d.getNumberOfPages()).toBeGreaterThanOrEqual(4);
    expect(d.output()).toContain("frise \\(suite\\)");
  });
});

describe("export PDF du budget", () => {
  it("synthèse, détail des lignes, trésorerie : mêmes chiffres que le site", async () => {
    const d = await budgetPdfDoc({ event, budget, ctx: { participants: 300 }, today: "2026-12-18", compress: false });
    expect(d.getNumberOfPages()).toBe(3);
    const raw = d.output();
    for (const s of ["Budget de l", "16\xa0410\xa0\x80", "18\xa0000\xa0\x80", "+1\xa0590\xa0\x80", "109,7\xa0%", "Plan de tr", "Reste ", "Secours et poste m", "Page 3 / 3"]) expect(raw).toContain(s);
    if (out) writeFileSync(`${out}/budget.pdf`, Buffer.from(d.output("arraybuffer")));
  });
  it("sans date d'événement : la trésorerie l'indique, le document reste complet", async () => {
    const d = await budgetPdfDoc({ event: { ...event, date: "" }, budget, ctx: { participants: 300 }, today: "2026-12-18", compress: false });
    expect(d.output()).toContain("Renseignez la date");
  });
});
