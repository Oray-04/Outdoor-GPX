import { describe, it, expect } from "vitest";
import { normalizePlanning } from "../src/lib/planning";
import { ownerDuplicates, mergeOwners, directory, suggestPole, assignGroupToPole, patchPole, initialsOf } from "../src/lib/planning-people";

const task = (id: string, owner?: string, group?: string) => ({ id, title: id, start: "2027-01-01", end: "2027-01-02", owner, group });
const m = normalizePlanning({ tasks: [task("a", "Marie Bernard", "Mairie"), task("b", "marie  bernard", "Mairie"), task("c", "Paul Vidal", "Balisage"), task("d", "P. Vidal", "Balisage"), task("e", "MB", "Sponsors"), task("f", "PV"), task("g", "Sophie Martin")], groups: ["Mairie", "Balisage", "Sponsors"] })!;

describe("responsables", () => {
  it("variantes détectées et proposées, rien fusionné d'office", () => {
    const d = ownerDuplicates(m, ["Marie Bernard", "Paul Vidal", "Pierre Valin"]);
    expect(d.map((c) => `${c.canonical}<-${c.variants.join("+")} (${c.reason.split(" ")[0]})`)).toEqual([
      "Marie Bernard<-marie  bernard (même)", "Paul Vidal<-P. Vidal (initiale)", "Marie Bernard<-MB (initiales)",
    ]);
    // « PV » correspond à Paul Vidal et Pierre Valin : identité non sûre, pas de proposition
    expect(d.some((c) => c.variants.includes("PV"))).toBe(false);
    expect(m.tasks[1].owner).toBe("marie  bernard");
  });
  it("fusion dans les tâches et les pôles ; annuaire sans doublon", () => {
    let x = patchPole(m, "p2", { lead: "marie  bernard", members: ["MB", "Sophie Martin"] });
    x = mergeOwners(x, ["marie  bernard", "MB"], "Marie Bernard");
    expect(x.tasks.filter((t) => t.owner === "Marie Bernard").map((t) => t.id)).toEqual(["a", "b", "e"]);
    expect(x.poles!.find((p) => p.id === "p2")).toMatchObject({ lead: "Marie Bernard", members: ["Marie Bernard", "Sophie Martin"] });
    expect(directory(m)).toEqual(["Marie Bernard", "Paul Vidal", "P. Vidal", "MB", "PV", "Sophie Martin"]);
    expect(initialsOf("Jean-Pierre  dupont")).toBe("JD");
  });
});
describe("pôles", () => {
  it("8 pôles par défaut, pôle proposé par mots-clés, rattachement explicite d'un groupe", () => {
    expect(m.poles!.map((p) => p.name)).toHaveLength(8);
    expect(suggestPole("Mairie")).toBe("p2"); expect(suggestPole("Balisage")).toBe("p3"); expect(suggestPole("Sponsors")).toBe("p6"); expect(suggestPole("Ravitaillements")).toBe("p8"); expect(suggestPole("Secours")).toBe("p4"); expect(suggestPole("Divers")).toBeNull();
    const x = assignGroupToPole(m, "Balisage", "p3"); expect(x.tasks.filter((t) => t.pole === "p3").map((t) => t.id)).toEqual(["c", "d"]);
    expect(assignGroupToPole(x, "Balisage", undefined).tasks.some((t) => t.pole)).toBe(false);
  });
});
