import { describe, it, expect } from "vitest";
import { priorityTasks, frieze } from "../src/lib/dashboard";
import { normalizePlanning } from "../src/lib/planning";

const m = normalizePlanning({ tasks: [
  { id: "a", title: "A", start: "2026-12-01", end: "2026-12-20", priority: "critique", state: "en-cours" },
  { id: "b", title: "B", start: "2026-12-01", end: "2027-02-20", priority: "haute", state: "bloque", blockedReason: "x" },
  { id: "c", title: "C", start: "2026-11-01", end: "2026-11-20", priority: "basse" },
  { id: "d", title: "D", start: "2027-05-01", end: "2027-05-09", priority: "critique" },
  { id: "e", title: "E", start: "2026-10-01", end: "2026-10-02", state: "termine" },
  { id: "f", title: "F", start: "2027-05-10", end: "2027-05-12", priority: "haute" },
], groups: [] })!;
describe("tableau de bord", () => {
  it("priorités : retard, bloquées, puis priorité et échéance ; terminées exclues", () => {
    expect(priorityTasks(m.tasks, "2026-12-03").map((t) => t.id)).toEqual(["c", "b", "a"]);
  });
  it("frise : jalons importants espacés, entre aujourd'hui et le jour J", () => {
    expect(frieze(m.tasks, "2026-12-03", "2027-06-20").map((x) => x.t.id)).toEqual(["a", "b", "d"]);
    expect(frieze(m.tasks, "2026-12-03", "")).toEqual([]);
  });
});
