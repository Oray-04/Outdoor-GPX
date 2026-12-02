import { describe, it, expect } from "vitest";
import { defaultPlanning, planningOf, normalizePlanning, addTask, patchTask, removeTask, duplicateTask, shiftTask, resizeTask, addDep, removeDep, wouldCycle, depConflicts, fixConflicts, overallProgress, progressOf, stateCounts, shownState, setState, addSubtask, patchSubtask, upcoming, duration, addDays, moveTaskTo, renameGroup, removeGroup, ownerSuggestions, type PlanningModel, type PlanTask } from "../src/lib/planning";

const T = (id: string, start: string, end: string, p: Partial<PlanTask> = {}): PlanTask => ({ id, title: id, start, end, state: "a-faire", priority: "normale", progress: 0, deps: [], subtasks: [], ...p });
const M = (tasks: PlanTask[]): PlanningModel => ({ v: 1, tasks, groups: ["A"] });

describe("planning de départ", () => {
  it("échéancier de la préparation mis en tâches datées, groupées, liées, jour J en jalon", () => {
    const p = defaultPlanning({ date: "2027-06-20", prep: {} });
    expect(p.tasks.length).toBe(12); expect(p.groups).toEqual(["Préparation", "Dernière ligne droite", "Jour J", "Après l'épreuve"]);
    const jour = p.tasks.find((t) => t.milestone)!; expect(jour).toMatchObject({ start: "2027-06-20", end: "2027-06-20", group: "Jour J", priority: "critique" });
    const dossier = p.tasks.find((t) => t.title.startsWith("Déposer le dossier"))!; expect(dossier.end).toBe("2027-05-09"); // 6 semaines avant (un département)
    expect(dossier.deps.length).toBe(2);
    expect(depConflicts(p)).toEqual([]);
    expect(p.tasks.find((t) => t.title.startsWith("Débaliser"))!.group).toBe("Après l'épreuve");
  });
  it("sans date : planning vide ; enregistré prioritaire et nettoyé", () => {
    expect(defaultPlanning({ date: "", prep: {} }).tasks).toEqual([]);
    const n = normalizePlanning({ tasks: [{ id: "a", title: "A", start: "2027-01-05", end: "2027-01-02", state: "bidon", priority: "x", deps: ["a", "zz", "b"] }, { id: "b", title: "B", start: "2027-01-01", end: "2027-01-01" }, { id: "c", start: "hier" }], groups: ["G", 3] })!;
    expect(n.tasks.map((t) => t.id)).toEqual(["a", "b"]); expect(n.tasks[0]).toMatchObject({ end: "2027-01-05", state: "a-faire", priority: "normale", deps: ["b"] }); expect(n.groups).toEqual(["G"]);
    expect(planningOf({ date: "2027-06-20", prep: {}, planning: n }).tasks).toHaveLength(2);
  });
});

describe("états et avancement", () => {
  const m = M([T("a", "2027-01-01", "2027-01-10", { state: "termine" }), T("b", "2027-01-05", "2027-01-06", { state: "en-cours", progress: 50 }), T("c", "2027-01-08", "2027-01-08"), T("d", "2027-02-01", "2027-02-04", { subtasks: [{ id: "s1", label: "x", done: true }, { id: "s2", label: "y", done: false }] })]);
  it("retard = échéance passée et non terminée ; compteurs", () => {
    expect(shownState(m.tasks[1], "2027-01-07")).toBe("retard"); expect(shownState(m.tasks[0], "2027-03-01")).toBe("termine"); expect(shownState(m.tasks[2], "2027-01-08")).toBe("a-faire");
    expect(stateCounts(m, "2027-01-07")).toEqual({ "a-faire": 2, "en-cours": 0, bloque: 0, termine: 1, retard: 1 });
  });
  it("avancement : sous-tâches, saisi, terminé ; global pondéré par la durée", () => {
    expect(progressOf(m.tasks[3])).toBe(50); expect(progressOf(m.tasks[1])).toBe(50); expect(progressOf(m.tasks[0])).toBe(100);
    expect(overallProgress(m)).toBe(Math.round((100 * 10 + 50 * 2 + 0 * 1 + 50 * 4) / 17)); expect(duration(m.tasks[2])).toBe(1);
  });
  it("cocher la dernière sous-tâche termine la tâche ; en décocher une la remet en cours ; changer l'état", () => {
    // l'état n'est plus changé automatiquement : la cohérence est proposée (voir planning-migration.test.ts)
    let x = patchSubtask(m, "d", "s2", { done: true }); expect(x.tasks[3].state).toBe("a-faire"); expect(progressOf(x.tasks[3])).toBe(100);
    x = patchSubtask(x, "d", "s1", { done: false }); expect(x.tasks[3].state).toBe("a-faire");
    x = addSubtask(x, "c", "Commander les gobelets"); expect(x.tasks[2].subtasks[0].label).toBe("Commander les gobelets");
    expect(setState(m, "c", "termine").tasks[2].progress).toBe(100);
  });
  it("prochaines échéances", () => { expect(upcoming(m, "2027-01-07").map((t) => t.id)).toEqual(["c", "d"]); });
});

describe("modifications et dépendances", () => {
  const base = M([T("a", "2027-01-01", "2027-01-03"), T("b", "2027-01-04", "2027-01-06", { deps: ["a"] }), T("c", "2027-01-07", "2027-01-07", { deps: ["b"] }), T("z", "2027-01-01", "2027-01-02")]);
  it("déplacer une tâche repousse ses dépendantes en chaîne, sans jamais les avancer", () => {
    const x = shiftTask(base, "a", 2);
    expect(x.tasks.map((t) => `${t.id}:${t.start}>${t.end}`)).toEqual(["a:2027-01-03>2027-01-05", "b:2027-01-06>2027-01-08", "c:2027-01-09>2027-01-09", "z:2027-01-01>2027-01-02"]);
    expect(shiftTask(base, "a", -1).tasks[1].start).toBe("2027-01-04"); // pas avancée
    expect(shiftTask(base, "a", 2, false).tasks[1].start).toBe("2027-01-04");
  });
  it("redimensionner : échéance jamais avant le début, dépendantes repoussées", () => {
    const x = resizeTask(base, "a", "end", "2027-01-05"); expect(x.tasks[1].start).toBe("2027-01-06");
    expect(resizeTask(base, "a", "end", "2026-12-01").tasks[0].end).toBe("2027-01-01");
  });
  it("dépendances sans boucle ; conflits détectés et corrigés", () => {
    expect(wouldCycle(base, "a", "c")).toBe(true); expect(addDep(base, "a", "c")).toBe(base); expect(wouldCycle(base, "z", "c")).toBe(false);
    const x = addDep(base, "z", "c"); expect(depConflicts(x)).toEqual([{ task: "z", dep: "c" }]);
    expect(depConflicts(fixConflicts(x))).toEqual([]); expect(fixConflicts(x).tasks.find((t) => t.id === "z")!.start).toBe("2027-01-08");
    expect(removeDep(x, "z", "c").tasks.find((t) => t.id === "z")!.deps).toEqual([]);
  });
  it("ajout, modification (jalon sur un jour), duplication, suppression (dépendances nettoyées), ordre et groupes", () => {
    let r = addTask(base, { start: "2027-02-01", title: "Commander les médailles", group: "A" }); let x = r.planning;
    expect(x.tasks.at(-1)).toMatchObject({ start: "2027-02-01", end: addDays("2027-02-01", 2), title: "Commander les médailles" });
    x = patchTask(x, r.id, { milestone: true }); expect(x.tasks.at(-1)!.start).toBe(x.tasks.at(-1)!.end);
    x = duplicateTask(x, "b"); expect(x.tasks[2].title).toBe("b (copie)");
    x = removeTask(x, "b"); expect(x.tasks.find((t) => t.id === "c")!.deps).toEqual([]);
    x = moveTaskTo(x, "z", "a"); expect(x.tasks[0].id).toBe("z");
    x = renameGroup(x, "A", "Lot 1"); expect(x.tasks.find((t) => t.id === r.id)!.group).toBe("Lot 1"); expect(removeGroup(x, "Lot 1").tasks.find((t) => t.id === r.id)!.group).toBeUndefined();
  });
  it("responsables proposés : équipe puis bénévoles, sans doublon", () => {
    expect(ownerSuggestions({ team: [{ id: "m", name: "Ana", email: "", role: "admin" }], volunteers: [{ id: "v", name: "Ana", phone: "", postId: "", from: "", to: "", instructions: "" }, { id: "w", name: "Bruno", phone: "", postId: "", from: "", to: "", instructions: "" }] })).toEqual(["Ana", "Bruno"]);
  });
});
