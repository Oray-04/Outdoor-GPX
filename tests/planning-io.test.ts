import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { parseCsv, parseXlsx } from "../src/lib/budget-import";
import { normalizePlanning, defaultPoles } from "../src/lib/planning";
import { guessPlanningColumns, previewPlanningImport, applyPlanningImport, parseDate, parseProgress, planningCsv, planningSheets, planningBackup, readPlanningBackup, matchPole } from "../src/lib/planning-io";
import { workbookFiles } from "../src/lib/xlsx";

const poles = defaultPoles();
const CSV = `Planning trail 2027;;;;;;;
Action;Pôle;Groupe;Responsable;Début;Échéance;Statut;Priorité;Avancement;Commentaire;Dépend de
Demande d'autorisation préfecture;2;Préfecture;marie  bernard;05/01/2027;15/02/2027;En cours;Haute;0,5;Dossier envoyé;
Arrêté préfectoral;Administratif;Préfecture;Marie Bernard;20/02/2027;10/03/2027;À faire;Moyenne;0;;Demande d'autorisation préfecture
Balisage;3;Parcours;P. Vidal;18/06/2027;19/06/2027;Terminé;Basse;1;;
Accueil coureurs;8;JOUR J;Paul Vidal;Jour J;;À faire;Critique;0 %;;
Commande t-shirts;5;Achats;;12/03/2207;30/03/2027;Bloquée;;75 %;;
Remise des prix;7;Animation;;20/06/2027;19/06/2027;En attente;Urgente;0,25;;
;;;;;;;;;;
Sans date;1;;;;;À faire;;;;
`;
describe("import du planning", () => {
  const grid = parseCsv(CSV), g = guessPlanningColumns(grid), rows = previewPlanningImport(grid, g.headerRow, g.map, { eventDate: "2027-06-20", poles });
  it("colonnes reconnues", () => { expect(g.headerRow).toBe(1); expect(g.map).toMatchObject({ title: 0, pole: 1, group: 2, owner: 3, start: 4, end: 5, state: 6, priority: 7, progress: 8, comment: 9, deps: 10 }); });
  it("dates JJ/MM/AAAA, avancements 0,5 / 75 % / 0 %, statuts et priorités en libellés", () => {
    const [a, b, c, d] = rows.map((r) => r.task);
    expect(a).toMatchObject({ start: "2027-01-05", end: "2027-02-15", state: "en-cours", priority: "haute", progress: 50, pole: "p2", owner: "marie bernard", group: "Préfecture" });
    expect(b).toMatchObject({ state: "a-faire", priority: "normale", progress: 0, pole: "p2" });
    expect(c).toMatchObject({ state: "termine", priority: "basse", progress: 100, pole: "p3" });
    expect(d).toMatchObject({ start: "2027-06-20", end: "2027-06-20", priority: "critique", progress: 0 });
    expect(rows[3].warnings[0]).toMatch(/date de l'épreuve retenue/);
  });
  it("anomalies et erreurs par ligne", () => {
    expect(rows[4].warnings.join(" | ")).toMatch(/année 2207 inhabituelle/); expect(rows[4].warnings.join(" | ")).toMatch(/inversées/); expect(rows[4].warnings.join(" | ")).toMatch(/Bloquée sans motif/);
    expect(rows[5].warnings.join(" | ")).toMatch(/inversées/); expect(rows[5].warnings.join(" | ")).toMatch(/Statut « En attente » non reconnu/); expect(rows[5].task.stateRaw).toBe("En attente");
    expect(rows[0].warnings).toEqual([]);
    expect(rows[6]).toMatchObject({ include: false }); expect(rows[6].errors).toEqual(["Aucune date (début ou échéance)"]);
    // incohérence statut / avancement signalée, non corrigée
    const csv2 = "Tâche;Échéance;Statut;Avancement\nX;01/02/2027;À faire;40 %\n"; const g2 = parseCsv(csv2); const r2 = previewPlanningImport(g2, 0, guessPlanningColumns(g2).map, { poles });
    expect(r2[0].warnings[0]).toMatch(/« à faire » mais avancement à 40 %/); expect(r2[0].task.state).toBe("a-faire");
  });
  it("application : dépendances par intitulé, groupes ajoutés, remplacement", () => {
    const base = normalizePlanning({ tasks: [{ id: "x", title: "Existante", start: "2027-01-01", end: "2027-01-02" }], groups: ["G"] })!;
    const { planning, unresolved } = applyPlanningImport(base, rows, "ajouter");
    expect(rows[4]).toMatchObject({ suspect: true, include: false }); // année 2207 : décochée par défaut
    expect(planning.tasks).toHaveLength(6); expect(unresolved).toEqual([]);
    const arrete = planning.tasks.find((t) => t.title === "Arrêté préfectoral")!, demande = planning.tasks.find((t) => t.title.startsWith("Demande"))!;
    expect(arrete.deps).toEqual([demande.id]); expect(planning.groups).toEqual(["G", "Préfecture", "Parcours", "JOUR J", "Animation"]);
    expect(applyPlanningImport(base, rows, "remplacer").planning.tasks).toHaveLength(5);
  });
  it("dates et avancements isolés", () => {
    expect(parseDate("5/1/27")).toBe("2027-01-05"); expect(parseDate("31/02/2027")).toBeNull(); expect(parseDate("2027-06-20")).toBe("2027-06-20"); expect(parseDate("46558", { serial: true })).toBe("2027-06-20"); expect(parseDate("46558")).toBeNull();
    expect(parseProgress("0,75", true)).toBe(75); expect(parseProgress("75 %", false)).toBe(75); expect(parseProgress("0 %", false)).toBe(0); expect(parseProgress("1", true)).toBe(100); expect(parseProgress("40", false)).toBe(40);
    expect(matchPole("Pôle 4", poles)).toBe("p4"); expect(matchPole("Sécurité / secours / circulation", poles)).toBe("p4"); expect(matchPole("budget", poles)).toBe("p5");
  });
});
describe("export et sauvegarde", () => {
  const m = normalizePlanning({ tasks: [{ id: "a", title: "A ; « test »", start: "2027-01-05", end: "2027-02-15", state: "bloque", blockedReason: "Attente", progress: 30, owner: "Marie Bernard", pole: "p2", group: "Préfecture", comments: [{ id: "c", text: "Envoyé", author: "Paul Vidal", date: "2027-01-06T10:00" }] }, { id: "b", title: "B", start: "2027-03-01", end: "2027-03-01", deps: ["a"], milestone: true, state: "termine" }], groups: ["Préfecture"] })!;
  it("CSV : relu par l'import sans perte des champs principaux", () => {
    const csv = planningCsv(m); expect(csv.split("\r\n")[0]).toBe("﻿Tâche;Pôle;Groupe;Responsable;Début;Échéance;Statut;Motif de blocage;Priorité;Avancement;Jalon;Dépend de;Commentaires;Identifiant");
    const grid = parseCsv(csv), g = guessPlanningColumns(grid), rows = previewPlanningImport(grid, g.headerRow, g.map, { poles: m.poles! });
    expect(rows.map((r) => r.errors)).toEqual([[], []]);
    expect(rows[0].task).toMatchObject({ title: "A ; « test »", start: "2027-01-05", end: "2027-02-15", state: "bloque", blockedReason: "Attente", progress: 30, owner: "Marie Bernard", pole: "p2", group: "Préfecture" });
    expect(rows[0].task.comments![0]).toMatchObject({ author: "Paul Vidal", date: "2027-01-06", text: "Envoyé" });
    expect(rows[1].task).toMatchObject({ milestone: true, state: "termine" }); expect(rows[1].depTitles).toEqual(["A ; « test »"]);
  });
  it("XLSX : vraies dates et pourcentages, relu par l'import", async () => {
    const z = new JSZip(); for (const [p, x] of Object.entries(workbookFiles(planningSheets(m)))) z.file(p, x);
    const { grid, sheet } = await parseXlsx(await z.generateAsync({ type: "uint8array" })); expect(sheet).toBe("Planning");
    const g = guessPlanningColumns(grid), rows = previewPlanningImport(grid, g.headerRow, g.map, { poles: m.poles! });
    expect(rows[0].task).toMatchObject({ start: "2027-01-05", end: "2027-02-15", progress: 30, state: "bloque" });
  });
  it("sauvegarde JSON complète et restauration", () => {
    const back = readPlanningBackup(planningBackup({ id: "e", name: "Trail", date: "2027-06-20" }, m));
    expect(back.planning.tasks).toEqual(m.tasks); expect(back.planning.poles).toEqual(m.poles); expect(back.event).toMatchObject({ id: "e" });
    expect(readPlanningBackup(JSON.stringify({ planning: { v: 1, tasks: [{ id: "z", title: "Z", start: "2027-01-01", end: "2027-01-01" }], groups: [] } })).planning.v).toBe(2);
    expect(() => readPlanningBackup("{}")).toThrow(/Aucun planning/); expect(() => readPlanningBackup("x")).toThrow(/JSON/);
  });
});

import { dateAnomalies } from "../src/lib/planning";
describe("anomalies de dates des données existantes", () => {
  it("année aberrante et échéance avant le début signalées, valeur d'origine conservée", () => {
    const m = normalizePlanning({ tasks: [{ id: "a", title: "A", start: "2027-03-30", end: "2207-03-12" }, { id: "b", title: "B", start: "2027-05-10", end: "2027-05-01" }, { id: "c", title: "C", start: "2027-05-10", end: "2027-05-11" }], groups: [] })!;
    expect(m.tasks[1]).toMatchObject({ start: "2027-05-10", end: "2027-05-10", endRaw: "2027-05-01" });
    expect(dateAnomalies(m, "2027-06-20").map((a) => a.message)).toEqual(["« A » : 12/03/2207, année inhabituelle (attendu 2024–2029)", "« B » : échéance d'origine 01/05/2027 antérieure au début 10/05/2027"]);
  });
});
