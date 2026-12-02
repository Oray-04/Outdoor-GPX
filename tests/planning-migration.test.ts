import { describe, it, expect } from "vitest";
import { normalizePlanning, migrationReport, parseState, parsePriority, PLANNING_SCHEMA, patchTask } from "../src/lib/planning";

/** Planning au schéma 1 de même forme que l'événement réel (90 tâches, 20 groupes) — données de test, jamais écrites dans l'application. */
function v1Fixture() {
  const groups = Array.from({ length: 20 }, (_, i) => `Groupe ${i + 1}`);
  const tasks = Array.from({ length: 90 }, (_, i) => ({
    id: `t${i}`, title: `Tâche ${i}`, start: `2027-0${1 + (i % 5)}-1${i % 9}`, end: `2027-0${1 + (i % 5)}-2${i % 9}`,
    state: ["a-faire", "en-cours", "termine"][i % 3], priority: ["basse", "normale", "haute", "critique"][i % 4], progress: (i * 7) % 101,
    owner: i % 4 ? `Personne ${i % 6}` : undefined, group: groups[i % 20], deps: i > 0 && i % 10 === 0 ? [`t${i - 1}`] : [], subtasks: [],
    ...(i % 5 === 0 ? { description: `Note ${i}\nMB : appeler la mairie` } : {}),
    ...(i === 7 ? { source: "import-script", ligneExcel: 42 } : {}),
  }));
  return { v: 1, tasks, groups, updatedAt: 1700000000000, origine: "script" };
}

describe("migration du planning (schéma 1 → 2)", () => {
  it("rien n'est perdu sur un planning de 90 tâches et 20 groupes", () => {
    const raw = v1Fixture(), m = normalizePlanning(raw)!, r = migrationReport(raw, m);
    expect(m.v).toBe(PLANNING_SCHEMA); expect(m.migratedFrom).toBe(1);
    expect(r).toMatchObject({ tasksBefore: 90, tasksAfter: 90, groupsBefore: 20, groupsAfter: 20, rejected: [], descriptionsToComments: 18, unknownStates: [] });
    expect(r.deps).toBe(r.depsBefore);
    // champs inconnus conservés, au niveau tâche et planning
    expect(m.tasks[7]).toMatchObject({ source: "import-script", ligneExcel: 42 }); expect(m.origine).toBe("script"); expect(r.extraFields).toEqual(["source", "ligneExcel"]);
    // description gardée telle quelle et reprise en premier commentaire, sans auteur inventé
    expect(m.tasks[0].description).toBe("Note 0\nMB : appeler la mairie");
    expect(m.tasks[0].comments).toEqual([{ id: "t0-desc", text: "Note 0\nMB : appeler la mairie", migrated: true }]);
    // titres, dates, états, priorités, responsables, groupes identiques
    raw.tasks.forEach((t, i) => expect(m.tasks[i]).toMatchObject({ id: t.id, title: t.title, start: t.start, end: t.end, state: t.state, priority: t.priority, group: t.group, ...(t.owner ? { owner: t.owner } : {}) }));
    expect(m.poles).toHaveLength(8);
  });
  it("relire un planning déjà migré ne change rien (pas de commentaire en double) ; modifier une tâche garde ses champs inconnus", () => {
    const m = normalizePlanning(v1Fixture())!, again = normalizePlanning(JSON.parse(JSON.stringify(m)))!;
    expect(again.tasks).toEqual(m.tasks); expect(again.poles).toEqual(m.poles);
    expect(patchTask(m, "t7", { title: "Renommée" }).tasks[7]).toMatchObject({ title: "Renommée", source: "import-script" });
  });
  it("états et priorités saisis en libellés ; valeur inconnue conservée", () => {
    const m = normalizePlanning({ tasks: [
      { id: "a", title: "A", start: "2027-01-01", end: "2027-01-02", state: "Terminé", priority: "Moyenne" },
      { id: "b", title: "B", start: "2027-01-01", end: "2027-01-02", state: "Bloquée", priority: "Urgente" },
      { id: "c", title: "C", start: "2027-01-01", end: "2027-01-02", state: "En attente devis" },
    ], groups: [] })!;
    expect(m.tasks.map((t) => `${t.state}/${t.priority}`)).toEqual(["termine/normale", "bloque/critique", "a-faire/normale"]);
    expect(m.tasks[2].stateRaw).toBe("En attente devis");
    expect(parseState("à faire")).toBe("a-faire"); expect(parseState("EN COURS")).toBe("en-cours"); expect(parsePriority("Haute")).toBe("haute"); expect(parsePriority("Basse")).toBe("basse");
  });
});

import { setState, blockedWithoutReason, stateCounts, shownState } from "../src/lib/planning";
describe("état « bloquée »", () => {
  const m = normalizePlanning({ tasks: [{ id: "a", title: "A", start: "2027-01-01", end: "2027-01-05", state: "en-cours", progress: 40 }, { id: "b", title: "B", start: "2027-01-01", end: "2027-01-02", state: "bloque" }], groups: [] })!;
  it("motif obligatoire ; retiré quand la tâche est débloquée ; avancement inchangé", () => {
    expect(setState(m, "a", "bloque")).toBe(m); expect(setState(m, "a", "bloque", "  ")).toBe(m);
    const b = setState(m, "a", "bloque", "Attente mairie"); expect(b.tasks[0]).toMatchObject({ state: "bloque", blockedReason: "Attente mairie", progress: 40 });
    const u = setState(b, "a", "en-cours"); expect(u.tasks[0].blockedReason).toBeUndefined(); expect(u.tasks[0].progress).toBe(40);
  });
  it("comptée à part, prioritaire sur le retard ; bloquée importée sans motif signalée", () => {
    expect(shownState(m.tasks[1], "2027-03-01")).toBe("bloque"); expect(stateCounts(m, "2027-03-01")).toMatchObject({ bloque: 1, retard: 1 });
    expect(blockedWithoutReason(m).map((t) => t.id)).toEqual(["b"]);
  });
});

import { coherence, coherenceIssues, applyCoherenceFix } from "../src/lib/planning";
describe("cohérence statut / avancement", () => {
  const m = normalizePlanning({ tasks: [
    { id: "a", title: "A", start: "2027-01-01", end: "2027-01-02", state: "termine", progress: 40 },
    { id: "b", title: "B", start: "2027-01-01", end: "2027-01-02", state: "en-cours", progress: 100 },
    { id: "c", title: "C", start: "2027-01-01", end: "2027-01-02", state: "a-faire", progress: 75 },
    { id: "d", title: "D", start: "2027-01-01", end: "2027-01-02", state: "en-cours", progress: 30 },
    { id: "e", title: "E", start: "2027-01-01", end: "2027-01-02", state: "a-faire", progress: 0, subtasks: [{ id: "s", label: "x", done: true }] },
  ], groups: [] })!;
  it("signale sans modifier, propose la bonne correction", () => {
    expect(coherenceIssues(m).map((x) => `${x.task.id}:${x.issue.kind}`)).toEqual(["a:termine-incomplet", "b:complete-non-terminee", "c:commencee-a-faire", "e:complete-non-terminee"]);
    expect(coherence(m.tasks[3])).toBeNull();
    expect(m.tasks[2].state).toBe("a-faire"); // rien n'est modifié par l'analyse
  });
  it("corrections appliquées seulement à la demande", () => {
    expect(applyCoherenceFix(m, "a").tasks[0].progress).toBe(100);
    expect(applyCoherenceFix(m, "b").tasks[1]).toMatchObject({ state: "termine", progress: 100 });
    expect(applyCoherenceFix(m, "c").tasks[2]).toMatchObject({ state: "en-cours", progress: 75 });
    expect(applyCoherenceFix(m, "d")).toBe(m);
  });
});

import { detailedCounts, completionRatio, overallProgress } from "../src/lib/planning";
describe("indicateurs", () => {
  const m = normalizePlanning({ tasks: [
    { id: "a", title: "A", start: "2027-01-01", end: "2027-01-10", state: "en-cours", progress: 50 },
    { id: "b", title: "B", start: "2027-01-01", end: "2027-03-01", state: "en-cours", progress: 20 },
    { id: "c", title: "C", start: "2027-01-01", end: "2027-01-02", state: "termine" },
    { id: "d", title: "D", start: "2027-01-01", end: "2027-01-03", state: "bloque", blockedReason: "x" },
    { id: "j", title: "J", start: "2027-01-05", end: "2027-01-05", state: "a-faire", milestone: true },
  ], groups: [] })!;
  it("statuts d'origine avec retards, jalons à part", () => {
    const c = detailedCounts(m, "2027-02-01");
    expect(c.byState["en-cours"]).toEqual({ n: 2, late: 1 }); expect(c.byState.bloque).toEqual({ n: 1, late: 1 }); expect(c.byState.termine).toEqual({ n: 1, late: 0 });
    expect(c.milestones).toEqual({ total: 1, done: 0, late: 1 }); expect(c.late).toBe(2); expect(c.tasks).toBe(4);
  });
  it("deux vues de l'avancement", () => {
    expect(completionRatio(m)).toEqual({ done: 1, total: 4, pct: 25 });
    expect(overallProgress(m)).toBe(Math.round((50 * 10 + 20 * 60 + 100 * 2 + 0 * 3 + 0 * 1) / (10 + 60 + 2 + 3 + 1)));
  });
});

import { addComment, removeComment, commentInitials, resolveInitials, patchComment } from "../src/lib/planning";
describe("fil de commentaires", () => {
  const m = normalizePlanning({ tasks: [{ id: "a", title: "A", start: "2027-01-01", end: "2027-01-02", description: "MB : appeler la mairie" }], groups: [] })!;
  it("description migrée en premier commentaire, ajout daté, suppression", () => {
    let x = addComment(m, "a", { text: "Rappel fait", author: "Paul Vidal", date: "2027-01-03T10:00" });
    expect(x.tasks[0].comments!.map((c) => `${c.author ?? "?"}|${c.date ?? "-"}|${c.text}`)).toEqual(["?|-|MB : appeler la mairie", "Paul Vidal|2027-01-03T10:00|Rappel fait"]);
    expect(addComment(m, "a", { text: "  " })).toBe(m);
    x = removeComment(x, "a", "a-desc"); expect(x.tasks[0].description).toBeUndefined(); expect(normalizePlanning(x)!.tasks[0].comments).toHaveLength(1);
  });
  it("initiales associées à un auteur seulement si une seule personne correspond", () => {
    const c = m.tasks[0].comments![0]; expect(commentInitials(c)).toBe("MB");
    expect(resolveInitials("MB", ["Marie Bernard", "Paul Vidal"])).toBe("Marie Bernard");
    expect(resolveInitials("MB", ["Marie Bernard", "Michel Blanc"])).toBeNull();
    expect(resolveInitials("PV", ["Marie Bernard"])).toBeNull();
    expect(patchComment(m, "a", "a-desc", { author: "Marie Bernard" }).tasks[0].comments![0]).toMatchObject({ author: "Marie Bernard", migrated: true });
  });
});

import { raceDayMismatches, alignToRaceDay, inRaceWeek, isRaceDayTask } from "../src/lib/planning";
describe("date de l'épreuve", () => {
  const m = normalizePlanning({ tasks: [
    { id: "a", title: "Accueil coureurs", group: "JOUR J", start: "2027-06-19", end: "2027-06-19" },
    { id: "b", title: "Montage arche", group: "Jour J", start: "2027-06-18", end: "2027-06-20" },
    { id: "c", title: "Briefing jour J", start: "2027-06-21", end: "2027-06-21", deps: [] },
    { id: "d", title: "Débalisage", start: "2027-06-22", end: "2027-06-23", deps: ["a"] },
    { id: "e", title: "Commande t-shirts", start: "2027-05-01", end: "2027-05-10" },
  ], groups: ["JOUR J"] })!;
  it("tâches Jour J décalées détectées, alignement à la demande (durée conservée)", () => {
    expect(m.tasks.filter(isRaceDayTask).map((t) => t.id)).toEqual(["a", "b", "c"]);
    expect(raceDayMismatches(m, "2027-06-20").map((t) => t.id)).toEqual(["a", "c"]);
    const x = alignToRaceDay(m, ["a", "c"], "2027-06-20");
    expect(x.tasks.map((t) => `${t.id}:${t.start}/${t.end}`).slice(0, 3)).toEqual(["a:2027-06-20/2027-06-20", "b:2027-06-18/2027-06-20", "c:2027-06-20/2027-06-20"]);
    expect(raceDayMismatches(x, "2027-06-20")).toEqual([]); expect(raceDayMismatches(m, "")).toEqual([]);
  });
  it("semaine de course = J−7 au jour J", () => {
    expect(m.tasks.filter((t) => inRaceWeek(t, "2027-06-20")).map((t) => t.id)).toEqual(["a", "b"]);
  });
});

import { suggestDeps, depIssues, addDep } from "../src/lib/planning";
describe("dépendances", () => {
  const T = (id: string, title: string, start: string, end: string, x: Record<string, unknown> = {}) => ({ id, title, start, end, pole: "p5", ...x });
  const m = normalizePlanning({ tasks: [
    T("devis", "Demander les devis t-shirts", "2027-02-01", "2027-02-10"), T("cmd", "Commander les t-shirts", "2027-02-15", "2027-02-16"), T("liv", "Réception des t-shirts", "2027-04-01", "2027-04-01"),
    T("autre", "Point trésorerie", "2027-02-12", "2027-02-12", { pole: "p1" }),
  ], groups: [] })!;
  it("propositions dans un même pôle, compatibles avec les dates, jamais créées d'office", () => {
    const s = suggestDeps(m);
    expect(s.map((x) => `${x.dep}→${x.task} (${x.reason})`)).toEqual(["devis→cmd (devis avant commande)", "cmd→liv (commande avant livraison)"]);
    expect(m.tasks.every((t) => t.deps.length === 0)).toBe(true);
    expect(suggestDeps(addDep(m, "cmd", "devis")).some((x) => x.task === "cmd" && x.dep === "devis")).toBe(false);
  });
  it("dépendances impossibles et incohérentes signalées", () => {
    const x = normalizePlanning({ tasks: [
      { id: "a", title: "A", start: "2027-01-01", end: "2027-01-10", state: "en-cours" }, { id: "b", title: "B", start: "2027-01-05", end: "2027-01-12", state: "termine", deps: ["a"] },
      { id: "c", title: "C", start: "2027-02-01", end: "2027-02-02", deps: ["d"] }, { id: "d", title: "D", start: "2027-02-05", end: "2027-02-06", deps: ["c"] },
      { id: "e", title: "E", start: "2027-03-01", end: "2027-03-02", state: "bloque", blockedReason: "météo" }, { id: "f", title: "F", start: "2027-03-05", end: "2027-03-06", deps: ["e"] },
    ], groups: [] })!;
    expect(depIssues(x).map((i) => `${i.task}<${i.dep}:${i.kind}`)).toEqual(["b<a:chevauchement", "b<a:terminee-avant-prealable", "c<d:boucle", "d<c:boucle", "f<e:prealable-bloque"]);
    expect(depIssues(x)[0].message).toContain("commence le 05/01/2027, avant la fin de « A » (10/01/2027)");
  });
});
