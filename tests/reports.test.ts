// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { __setCloudClientForTests } from "../src/lib/cloud";
import { newReportCount, REPORT_REASONS, REPORT_STATE, sendReport } from "../src/lib/reports";

const answer = (status: number, body: unknown) => { const sent: unknown[] = [];
  __setCloudClientForTests(createClient("http://api.test", "cle", { auth: { persistSession: false }, global: { fetch: (async (_u: unknown, i?: RequestInit) => { sent.push(JSON.parse(String(i?.body ?? "null"))); return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } }); }) as typeof fetch } }));
  return sent; };

describe("signalements", () => {
  it("motifs et états : mêmes valeurs dans le site et dans la base", () => {
    const sql = readFileSync("supabase/migrations/20261228000000_content_reports.sql", "utf8");
    const values = (col: string) => new RegExp(`check \\(${col} in \\(([^)]+)\\)`).exec(sql)![1].split(",").map((x) => x.trim().replace(/'/g, "")).sort();
    expect(values("reason")).toEqual(Object.keys(REPORT_REASONS).sort()); expect(values("state")).toEqual(Object.keys(REPORT_STATE).sort());
  });
  it("envoie type, contenu, motif et message, rien d'autre", async () => {
    const sent = answer(204, null);
    expect(await sendReport("event", "ev-1", "lien_frauduleux", "  faux site ")).toBeNull();
    expect(sent).toEqual([{ p_kind: "event", p_id: "ev-1", p_reason: "lien_frauduleux", p_message: "faux site" }]);
  });
  it("message lisible : déjà signalé, base pas encore à jour", async () => {
    answer(409, { code: "PT409", message: "Vous avez déjà signalé ce contenu" }); expect(await sendReport("route", "r-1", "autre", "")).toBe("Vous avez déjà signalé ce contenu.");
    answer(404, { code: "PGRST202", message: "x" }); expect(await sendReport("route", "r-1", "autre", "")).toContain("mise à jour de la base");
    expect(await newReportCount()).toBe(0);
  });
});
