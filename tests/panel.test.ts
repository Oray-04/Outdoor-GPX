// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { REASONS } from "../src/lib/moderation";
import { DECISIONS, decisionsFor, LOG_ACTION, mfaError, panelError } from "../src/lib/panel";

const sql = readFileSync("supabase/migrations/20261229000000_moderation_panel.sql", "utf8");
const values = (re: RegExp) => re.exec(sql)![1].split(",").map((x) => x.trim().replace(/'/g, "")).sort();

describe("panel de modération", () => {
  it("journal et motifs : mêmes valeurs dans le site et dans la base", () => {
    const latest = readFileSync("supabase/migrations/20261231000000_account_sanctions.sql", "utf8"); // le lot 5 remplace la liste des actions
    expect(/action in \(([^)]+)\)/.exec(latest)![1].split(",").map((x) => x.trim().replace(/'/g, "")).sort()).toEqual(Object.keys(LOG_ACTION).sort());
    for (const m of latest.matchAll(/reason in \(([^)]+)\)/g)) expect(m[1].split(",").map((x) => x.trim().replace(/'/g, "")).sort()).toEqual(Object.keys(REASONS).sort());
    expect(values(/reason\s+text not null check \(reason in \(([^)]+)\)/)).toEqual(Object.keys(REASONS).filter((r) => r !== "trace_inapproprie").sort());
  });
  it("double authentification : jamais exigée par la migration elle-même", () => {
    expect(sql).toContain("('moderation_require_mfa', 0,");
    expect(sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n")).not.toMatch(/update public\.app_limits/);
  });
  it("tout ce qui retire un contenu exige un motif ; approuver et rétablir, non", () => {
    for (const d of Object.values(DECISIONS)) expect(d.form).toBe(d.to === "hidden" || d.to === "removed");
    expect(decisionsFor("pending")).toEqual(["approve", "reject"]); expect(decisionsFor("published")).not.toContain("restore"); expect(decisionsFor("removed")).toEqual(["restore"]);
  });
  it("messages lisibles : base pas à jour, code refusé, phrase de la base", () => {
    expect(panelError({ code: "PGRST202", message: "x" })).toContain("mise à jour de la base");
    expect(panelError({ code: "42501", message: "Réservé à l'administrateur" })).toBe("Réservé à l'administrateur.");
    expect(mfaError("Invalid TOTP code entered")).toContain("Code incorrect"); expect(mfaError("AAL2 required to enroll a new factor")).toContain("déjà enregistré");
  });
});
