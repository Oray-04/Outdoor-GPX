import { describe, it, expect } from "vitest";
import { rowHash, changedRows } from "../src/lib/sync";
import { usageAlerts, type Usage } from "../src/lib/usage";

describe("publication : seul ce qui a changé est renvoyé", () => {
  it("empreinte stable, insensible à l'horodatage, sensible au contenu", () => {
    const a = { id: "r1", name: "Boucle", updated_at: "2026-12-06T10:00:00Z" };
    expect(rowHash(a)).toBe(rowHash({ ...a, updated_at: "2026-12-07T10:00:00Z" }));
    expect(rowHash(a)).not.toBe(rowHash({ ...a, name: "Boucle 2" }));
    const memo = { r1: rowHash(a) };
    expect(changedRows([a, { id: "r2", name: "Nouveau" }], memo).map((r) => r.id)).toEqual(["r2"]);
    expect(changedRows([{ ...a, name: "Modifiée" }], memo).map((r) => r.id)).toEqual(["r1"]);
  });
});
describe("alertes de consommation", () => {
  const base: Usage = { checked_at: "", users: 3, active_7d: 2, active_30d: 3, db_bytes: 20 * 1048576, db_quota_bytes: 500 * 1048576, documents: 21, documents_bytes: 1e6, public_routes: 0, public_events: 0, public_collections: 0, writes_1h: 10, writes_24h: 50, rows_24h: 80, blocks_active: 0, incidents_24h: 0, incidents: [], top_users: [], limits: { db_pct_degrade: 80, db_pct_readonly: 95, writes_stmts_per_min: 120 } };
  it("rien d'anormal", () => { expect(usageAlerts(base)).toEqual([]); });
  it("seuils de la base, blocages, incidents, activité", () => {
    expect(usageAlerts({ ...base, db_bytes: 320 * 1048576 })[0]).toMatchObject({ level: "warn" });
    expect(usageAlerts({ ...base, db_bytes: 410 * 1048576 })[0].text).toMatch(/mode économie/);
    expect(usageAlerts({ ...base, db_bytes: 480 * 1048576 })[0].text).toMatch(/suspendus/);
    expect(usageAlerts({ ...base, blocks_active: 1, incidents_24h: 6, writes_1h: 5000 }).map((a) => a.text).join(" ")).toMatch(/bloqué.*incidents.*élevée/);
  });
});
