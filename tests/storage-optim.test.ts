// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { __setCloudClientForTests } from "../src/lib/cloud";
import { COMPACT_WRITE, healRoutes, packRoute, unpackRoute } from "../src/lib/track-codec";
import { localAdapter, remoteAdapter } from "../src/lib/sync";
import { syncOnce } from "../src/lib/sync-core";
import { readStore, writeStore } from "../src/lib/store";
import { communityRoute } from "../src/lib/community";
import { haversine, publicTrack, trackStats } from "../src/lib/geo";
import { BANNER_BUDGET, MAP_BUDGET, pickEncoding } from "../src/lib/image-resize";
import { MAX_IMAGE_CHARS } from "../src/lib/event-page";
import { MAX_MAP_IMAGE_CHARS } from "../src/lib/public-map";
import { fromSaved } from "../src/lib/route-model";
import type { LL, Pt, SavedRoute } from "../src/lib/types";

/** Tracé sinueux et vallonné, avec des coordonnées à 14 décimales comme en produit l'éditeur. */
const coords = (n: number, lng = 5.886375, lat = 43.755517): Pt[] => Array.from({ length: n }, (_, i) => [lng + i * 0.000137123456789 + Math.sin(i / 9) * 0.0004, lat + Math.cos(i / 14) * 0.0011, 340 + Math.sin(i / 25) * 80 + (i % 3) * 0.1]);
const route = (c: Pt[], over: Partial<SavedRoute> = {}): SavedRoute => {
  const ll = c.map((p) => [p[0], p[1]] as LL), cut = Math.floor(c.length / 2);
  return { id: "r-1", name: "Trail « été »", description: "d", sport: "trail", segs: [ll.slice(0, cut + 1), [], ll.slice(cut)], waypoints: [{ lng: c[0][0], lat: c[0][1], auto: true }], coords: c, pois: [{ id: "p", type: "eau", name: "Source", lng: 5.9, lat: 43.7 }], terrain: ["Sentier"], visibility: "prive", region: "", country: "", source: "creation", createdAt: 1, updatedAt: 1000, ...over };
};

describe("tracés compacts", () => {
  it("aller-retour : même parcours à 10 cm près, au moins 60 % plus léger", () => {
    const r = route(coords(2000)), p = packRoute(r), b = unpackRoute(JSON.parse(JSON.stringify(p))) as SavedRoute;
    expect(JSON.stringify(p).length).toBeLessThan(JSON.stringify(r).length * 0.4);
    expect(b.coords).toHaveLength(2000); expect(b.segs.map((s) => s.length)).toEqual(r.segs.map((s) => s.length));
    b.coords.forEach((q, i) => { expect(haversine(q, r.coords[i])).toBeLessThan(0.1); expect(Math.abs(q[2] - r.coords[i][2])).toBeLessThanOrEqual(0.0501); });
    b.segs.flat().forEach((q, i) => expect(haversine(q, r.segs.flat()[i])).toBeLessThan(0.1));
    const { coords: _c, segs: _s, ...rest } = r, { coords: _d, segs: _t, ...back } = b; void _c; void _s; void _d; void _t;
    expect(back).toEqual(rest);
    expect(trackStats(b.coords).distanceM).toBeCloseTo(trackStats(r.coords).distanceM, -1);
  });
  it("aucune dérive après plusieurs allers-retours", () => {
    let r = unpackRoute(packRoute(route(coords(300)))); const first = JSON.stringify(r);
    for (let i = 0; i < 5; i++) r = unpackRoute(packRoute(r));
    expect(JSON.stringify(r)).toBe(first);
  });
  it("longitudes et altitudes négatives, sauts d'un bout du monde à l'autre, parcours vide", () => {
    const c: Pt[] = [[-179.999999, -89.5, -12.3], [179.999999, 89.5, 8848.8], [0, 0, 0], [-0.000001, 0.000001, -0.1]];
    expect((unpackRoute(packRoute(route(c))) as SavedRoute).coords).toEqual(c);
    const empty = unpackRoute(packRoute(route(coords(2), { coords: [], segs: [] }))) as SavedRoute;
    expect(empty.coords).toEqual([]); expect(empty.segs).toEqual([]);
  });
  it("donnée inattendue : l'original est envoyé tel quel, jamais abîmé", () => {
    const bad = [route([[5, 43, NaN], [5.1, 43, 1]]), route([[5, 43, null as unknown as number], [5.1, 43, 1]]), route([[5, 43, 1, 99] as unknown as Pt, [5.1, 43, 1]]), { id: "x" }, null];
    for (const b of bad) expect(packRoute(b)).toBe(b);
  });
  it("ancien format lu sans changement ; texte tronqué ou version inconnue : erreur, pas de parcours faux", () => {
    const old = route(coords(10)); expect(unpackRoute(old)).toBe(old);
    const p = packRoute(old) as { _t: { v: number; c: string } };
    expect(() => unpackRoute({ ...p, _t: { ...p._t, v: 2 } })).toThrow(/rechargez/);
    expect(() => unpackRoute({ ...p, _t: { ...p._t, c: p._t.c.slice(0, -1) } })).toThrow();
  });
});

describe("synchronisation", () => {
  let docs: Map<string, { kind: string; data: Record<string, unknown> }>;
  beforeEach(() => {
    localStorage.clear(); docs = new Map();
    const f = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url.includes("/rpc/")) return new Response(JSON.stringify([{ id: "r", name: "P", sport: "trail", region: "", country: "", description: "", distance_m: 40536, gain_m: 1476, loss_m: 1475, min_ele: 300, max_ele: 900, geometry: { coordinates: [[6, 45, 400], [6.1, 45, 800]] } }]), { headers: { "content-type": "application/json" } });
      if (init?.method === "POST") { for (const r of JSON.parse(String(init.body))) docs.set(`${r.kind}/${r.id}`, r); return new Response(null, { status: 201 }); }
      return new Response(JSON.stringify([...docs.values()]), { headers: { "content-type": "application/json" } });
    };
    __setCloudClientForTests(createClient("http://api.test", "cle-anon", { global: { fetch: f as typeof fetch }, auth: { persistSession: false } }));
  });
  it("vieil onglet : le parcours compact rangé tel quel est réparé à la lecture, puis renvoyé entier", async () => {
    const r = route(coords(50)), stuck = { ...(packRoute(r) as object), _u: 5000 };
    localStorage.setItem("crete:routes", JSON.stringify([stuck, { ...route(coords(5)), id: "r-2", _u: 5000 }]));
    const got = readStore<SavedRoute[]>("routes", []);
    expect(got[0].coords).toHaveLength(50); expect(got[0].segs).toHaveLength(3); expect(got[0]).not.toHaveProperty("_t"); expect(got[1].coords).toHaveLength(5);
    expect(readStore("routes", [])).toBe(got); // référence stable : pas de rendu en boucle
    await syncOnce(remoteAdapter("u"), localAdapter, 0, 9999);
    expect((unpackRoute(docs.get("routes/r-1")!.data) as SavedRoute).coords).toEqual(got[0].coords);
  });
  it("tracé compact illisible : affiché vide, mais jamais écrasé dans la base", async () => {
    const p = packRoute(route(coords(50))) as { _t: object }, future = { ...p, _t: { ...p._t, v: 2 }, _u: 5000 };
    localStorage.setItem("crete:routes", JSON.stringify([future]));
    const got = readStore<SavedRoute[]>("routes", [])[0];
    expect(got.coords).toEqual([]); expect(() => fromSaved(got)).not.toThrow();
    await syncOnce(remoteAdapter("u"), localAdapter, 0, 9999);
    expect(docs.get("routes/r-1")!.data._t).toEqual(future._t);
  });
  it("tracé complet présent à côté d'un reste compact : le complet fait foi ; liste saine inchangée", () => {
    const old = route(coords(20)), now = route(coords(30)), list = [now];
    expect((unpackRoute({ ...now, _t: (packRoute(old) as { _t: object })._t }) as SavedRoute).coords).toHaveLength(30);
    expect(healRoutes(list)).toBe(list); expect(healRoutes(null)).toBeNull();
  });
  it("écriture : compact dans la base, complet sur l'appareil suivant ; les autres documents ne changent pas", async () => {
    const r = route(coords(50));
    writeStore("routes", [{ ...r, _u: 5000 }]); writeStore("collections", [{ id: "c-1", name: "C", description: "", routeIds: ["r-1"], _u: 5000 }]);
    expect(COMPACT_WRITE).toBe(true);
    await syncOnce(remoteAdapter("u"), localAdapter, 0, 9999);
    expect(docs.get("routes/r-1")!.data).toHaveProperty("_t"); expect(docs.get("routes/r-1")!.data).not.toHaveProperty("coords");
    expect(docs.get("collections/c-1")!.data).toMatchObject({ name: "C", routeIds: ["r-1"] });
    expect(readStore<SavedRoute[]>("routes", [])[0].coords).toEqual(r.coords);
    localStorage.clear();
    await syncOnce(remoteAdapter("u"), localAdapter, 0, 10000);
    const got = readStore<SavedRoute[]>("routes", [])[0];
    expect(got.coords).toHaveLength(50); expect(got.segs).toHaveLength(3); expect(got.pois).toEqual(r.pois); expect(got).not.toHaveProperty("_t");
  });
  it("fiche publique : chiffres exacts de la base, pas ceux du tracé allégé", async () => {
    expect((await communityRoute("r"))!.stats).toEqual({ distanceM: 40536, gainM: 1476, lossM: 1475, minEle: 300, maxEle: 900 });
  });
});

describe("tracé publié", () => {
  it("ligne droite plate : 2 points ; ligne droite vallonnée : le sommet reste", () => {
    const line = (z: (i: number) => number): Pt[] => Array.from({ length: 101 }, (_, i) => [6 + i * 0.0002, 45, z(i)]);
    expect(publicTrack(line(() => 500))).toHaveLength(2);
    const hill = publicTrack(line((i) => 500 + (i <= 50 ? i : 100 - i) * 2));
    expect(hill).toHaveLength(3); expect(hill[1][2]).toBe(600);
  });
  it("départ, arrivée et boucle conservés, original intact, plafond de points respecté", () => {
    const c = coords(9000); c.push([...c[0]] as Pt); const copy = JSON.stringify(c), p = publicTrack(c, 0.01, 0.01, 3000);
    expect(p[0]).toBe(c[0]); expect(p.at(-1)).toBe(c.at(-1)); expect(p.length).toBeLessThanOrEqual(3000); expect(JSON.stringify(c)).toBe(copy);
  });
});

describe("images", () => {
  const size = (n: number) => "x".repeat(n);
  it("garde le premier réglage sous la cible", () => {
    const tried: string[] = [];
    expect(pickEncoding((w, q) => { tried.push(`${w}/${q}`); return size(w * q * 200); }, { ...BANNER_BUDGET, maxChars: MAX_IMAGE_CHARS }).length).toBeLessThanOrEqual(BANNER_BUDGET.target);
    expect(tried[0]).toBe("1600/0.8");
  });
  it("image très détaillée : le plus petit résultat acceptable, sinon un message clair", () => {
    const o = { ...MAP_BUDGET, maxChars: MAX_MAP_IMAGE_CHARS };
    expect(pickEncoding((w, q) => size(w * q * 800), o)).toHaveLength(1600 * 0.7 * 800);
    expect(() => pickEncoding(() => size(2_000_000), o)).toThrow(/trop détaillée/);
  });
});
