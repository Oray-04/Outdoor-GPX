// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { __setCloudClientForTests } from "../src/lib/cloud";
import { syncPublic } from "../src/lib/sync";
import { readStore, writeStore } from "../src/lib/store";
import { REASONS } from "../src/lib/moderation";
import { communityEvents } from "../src/lib/community";
import type { SavedRoute } from "../src/lib/types";

const route = (id: string): SavedRoute => ({ id, name: id, description: "", sport: "trail", segs: [], waypoints: [], pois: [], terrain: [], visibility: "public", region: "", country: "", source: "creation", createdAt: 1, updatedAt: 1000, coords: [[6, 45, 1000], [6.1, 45.1, 1100]] });

/** Base simulée : `refused` = contenus retirés ; `decisions` = réponse de my_moderation (null : fonction absente). */
function fake(o: { refused?: string[]; decisions?: object[] | null; events?: object[] }) {
  const sent: string[][] = [];
  const f = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input)), json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { "content-type": "application/json" } });
    if (url.pathname.endsWith("my_moderation")) return o.decisions === null ? json({ code: "PGRST202", message: "absente" }, 404) : json(o.decisions ?? []);
    if (init?.method === "POST") {
      const ids = (JSON.parse(String(init.body)) as { id: string }[]).map((r) => r.id); sent.push(ids);
      return ids.some((id) => o.refused?.includes(id)) ? json({ code: "PT403", message: "MODERATION : ce contenu a été retiré et ne peut pas être republié." }, 403) : new Response(null, { status: 201 });
    }
    return init?.method === "DELETE" ? new Response(null, { status: 204 }) : json(o.events ?? []);
  };
  __setCloudClientForTests(createClient("http://api.test", "cle", { global: { fetch: f as typeof fetch }, auth: { persistSession: false } }));
  return sent;
}
const removed = (id: string) => ({ kind: "route", content_id: id, status: "removed", reason: "autre", message: "Phrase.", decided_at: "2026-12-27", purge_at: null, contested: false });

describe("modération : publication", () => {
  beforeEach(() => localStorage.clear());

  it("base sans la migration : tout se publie comme avant", async () => {
    writeStore("routes", [route("aaa"), route("bbb")]); const sent = fake({ decisions: null });
    await syncPublic("u"); expect(sent).toEqual([["aaa", "bbb"]]);
  });
  it("un contenu retiré à l'instant ne bloque pas les autres", async () => {
    writeStore("routes", [route("aaa"), route("bbb"), route("ccc")]); const sent = fake({ refused: ["bbb"] });
    await syncPublic("u"); expect(sent).toEqual([["aaa", "bbb", "ccc"], ["aaa"], ["bbb"], ["ccc"]]);
    expect(Object.keys(readStore("sync:published:hash", {}))).toEqual(["aaa", "ccc"]);
  });
  it("un contenu retiré n'est plus renvoyé ; rétabli, il repart", async () => {
    writeStore("routes", [route("aaa")]); fake({}); await syncPublic("u");
    let sent = fake({ decisions: [removed("aaa")], refused: ["aaa"] }); await syncPublic("u"); expect(sent).toEqual([]);
    sent = fake({ decisions: [] }); await syncPublic("u"); expect(sent).toEqual([["aaa"]]);
  });
  it("rien de publié : aucune requête de modération", async () => {
    writeStore("routes", []); let n = 0;
    __setCloudClientForTests(createClient("http://api.test", "cle", { global: { fetch: (async () => { n++; return new Response("[]"); }) as typeof fetch }, auth: { persistSession: false } }));
    await syncPublic("u"); expect(n).toBe(0);
  });
  it("listes publiques : jamais un événement masqué, même pour son auteur", async () => {
    const e = (id: string, status?: string) => ({ id, owner_id: "u", name: id, organizer: "", date: "2099-01-01", place: "", region: "", description: "", rules: "", practical: "", registration_url: "", races: [], collection_id: null, status });
    fake({ events: [e("ok1", "published"), e("ok2"), e("cache", "hidden"), e("attente", "pending")] });
    expect((await communityEvents()).map((x) => x.id)).toEqual(["ok1", "ok2"]);
  });
  it("motifs : mêmes valeurs dans le site et dans la base", () => {
    const sql = readFileSync("supabase/migrations/20261227000000_content_status.sql", "utf8");
    expect(/reason in \(([^)]+)\)/.exec(sql)![1].split(",").map((x) => x.trim().replace(/'/g, "")).sort()).toEqual(Object.keys(REASONS).sort());
  });
});
