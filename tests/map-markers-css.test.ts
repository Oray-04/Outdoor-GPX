import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync("src/app/globals.css", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

describe("marqueurs de carte : ancrage GPS", () => {
  it("restent en position absolue, quelles que soient les autres règles", () => {
    expect(css).toMatch(/(^|\n)\.maplibregl-marker \{ position: absolute !important; \}/);
  });
  it("la croix des bulles reste en haut à droite", () => {
    expect(css).toMatch(/\.maplibregl-popup-close-button \{ position: absolute !important;/);
  });
  it("aucune règle générale sur les boutons ne les passe en « relative »", () => {
    const rules = css.split("\n").filter((l) => /button/.test(l) && /\{ position: relative; \}/.test(l));
    expect(rules.length).toBeGreaterThan(0);
    for (const r of rules) expect(r).toContain(".maplibregl-marker,");
  });
});
