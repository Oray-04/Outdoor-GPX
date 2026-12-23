import { describe, expect, it } from "vitest";
import { ATLAS_REGIONS, tracesOf } from "../src/lib/atlas";
import type { LibEntry } from "../src/lib/library";
import { existsSync } from "node:fs";
import apercus from "../src/lib/apercus.json";
import index from "../public/library/index.json";

const lib = index as unknown as LibEntry[];
describe("accueil : itinéraires d'une région", () => {
  it("donne au plus trois itinéraires, ceux qui restent dans la région d'abord", () => {
    expect(tracesOf("aura", lib).map((e) => e.id)).toEqual(["gt-ardeche-vtt", "gr55-vanoise", "col-galibier"]);
    expect(tracesOf("corse", lib).map((e) => e.id)).toEqual(["gr20"]);
  });
  it("reconnaît l'abréviation PACA et ignore les pays étrangers", () => {
    expect(tracesOf("paca", lib, 99).map((e) => e.id)).toContain("grandes-alpes-velo");
    expect(tracesOf("aura", lib, 99).map((e) => e.id)).toContain("tmb");
  });
  it("rend une liste vide sans rien inventer", () => expect(tracesOf("pays-de-la-loire", lib)).toEqual([]));
  it("rattache chaque itinéraire à au moins une région", () => {
    const seen = new Set(ATLAS_REGIONS.flatMap((r) => tracesOf(r.id, lib, 99).map((e) => e.id)));
    expect(lib.filter((e) => !seen.has(e.id)).map((e) => e.id)).toEqual([]);
  });
  it("a une vue aérienne, un département et un tracé pour chaque itinéraire", () => {
    const a = apercus as Record<string, { dep: string; trace: string }>;
    expect(lib.filter((e) => !a[e.id]?.dep || !a[e.id].trace || !existsSync(`public/library/apercus/${e.id}.webp`)).map((e) => e.id)).toEqual([]);
  });
});
