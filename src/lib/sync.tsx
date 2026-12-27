"use client";
import { normalizeDesign } from "./event-page";
import { runnerMap } from "./public-map";
import type { Poi } from "./types";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { cloud } from "./cloud";
import { useAuth } from "./auth";
import { syncOnce, type Doc, type Local, type Remote } from "./sync-core";
import { onLocalChange, setSingleMeta, singleMeta, tombKey, withApplying } from "./repo";
import { readStore, writeStore } from "./store";
import { publicTrack, trackStats } from "./geo";
import { COMPACT_WRITE, packRoute, unpackRoute } from "./track-codec";
import type { SavedRoute } from "./types";
import type { EventModel } from "./events";
import type { Collection } from "./repo";

const LIST_KEYS = ["routes", "activities", "collections", "reviews", "reports", "events"] as const;
/** clé locale → type de document dans la base */
const SINGLES: Record<string, string> = { favorites: "favorites", profile: "profile", layers: "layers", "categories:terrains": "terrains" };
const KIND_TO_SINGLE = Object.fromEntries(Object.entries(SINGLES).map(([k, v]) => [v, k]));
type Item = { id: string; _u?: number; updatedAt?: number; createdAt?: number };

/** Adaptateur : stockage local du navigateur. */
export const localAdapter: Local = {
  snapshot() {
    const docs: Doc[] = [];
    for (const kind of LIST_KEYS) {
      for (const it of readStore<Item[]>(kind, [])) docs.push({ kind, id: it.id, data: it, ts: it._u ?? it.updatedAt ?? it.createdAt ?? 1, deleted: false });
      for (const [id, ts] of Object.entries(readStore<Record<string, number>>(tombKey(kind), {}))) docs.push({ kind, id, data: null, ts, deleted: true });
    }
    const meta = singleMeta();
    for (const [key, kind] of Object.entries(SINGLES)) if (meta[key] != null) docs.push({ kind, id: "_", data: readStore<unknown>(key, null), ts: meta[key], deleted: false });
    return docs;
  },
  apply(d) {
    withApplying(() => {
      const single = KIND_TO_SINGLE[d.kind];
      if (single) { if (!d.deleted) { writeStore(single, d.data); setSingleMeta(single, d.ts); } return; }
      const list = readStore<Item[]>(d.kind, []);
      if (d.deleted) {
        writeStore(d.kind, list.filter((x) => x.id !== d.id));
        writeStore(tombKey(d.kind), { ...readStore<Record<string, number>>(tombKey(d.kind), {}), [d.id]: d.ts });
      } else {
        const item = { ...(d.data as Item), _u: d.ts };
        writeStore(d.kind, list.some((x) => x.id === d.id) ? list.map((x) => (x.id === d.id ? item : x)) : [item, ...list]);
        const t = readStore<Record<string, number>>(tombKey(d.kind), {}); if (t[d.id] != null) { delete t[d.id]; writeStore(tombKey(d.kind), t); }
      }
    });
  },
};

const iso = (ms: number) => new Date(ms).toISOString();
const PAGE = 500;

/** Adaptateur : table `documents` de Supabase. */
export function remoteAdapter(uid: string, compact = COMPACT_WRITE): Remote {
  return {
    async pull(since) {
      const c = cloud()!; const out: Doc[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await c.from("documents").select("kind,id,data,updated_at,deleted").eq("owner_id", uid).gte("updated_at", iso(since)).order("updated_at").range(from, from + PAGE - 1);
        if (error) throw new Error(error.message);
        for (const r of data ?? []) out.push({ kind: r.kind, id: r.id, data: r.kind === "routes" && !r.deleted ? unpackRoute(r.data) : r.data, ts: Date.parse(r.updated_at), deleted: r.deleted });
        if ((data?.length ?? 0) < PAGE) break;
      }
      return out;
    },
    async push(docs) {
      const c = cloud()!; let batch: object[] = []; let size = 0;
      const flush = async () => { if (!batch.length) return; const { error } = await c.from("documents").upsert(batch, { onConflict: "owner_id,kind,id" }); if (error) throw new Error(error.message); batch = []; size = 0; };
      for (const d of docs) {
        const row = { owner_id: uid, kind: d.kind, id: d.id, data: d.deleted ? {} : compact && d.kind === "routes" ? packRoute(d.data) : d.data, updated_at: iso(d.ts), deleted: d.deleted };
        const n = JSON.stringify(row).length;
        if (size + n > 1_500_000) await flush();
        batch.push(row); size += n;
      }
      await flush();
    },
  };
}

/** Versions plus récentes en ligne des documents demandés : seules les dates sont lues, puis le contenu de ceux qui ont changé. */
export async function pullNewer(uid: string, wanted: { kind: string; id: string; ts: number }[]): Promise<Doc[]> {
  const c = cloud()!, out: Doc[] = [];
  for (const kind of new Set(wanted.map((w) => w.kind))) {
    const mine = new Map(wanted.filter((w) => w.kind === kind).map((w) => [w.id, w.ts]));
    const heads = await c.from("documents").select("id,updated_at").eq("owner_id", uid).eq("kind", kind).in("id", [...mine.keys()]);
    if (heads.error) throw new Error(heads.error.message);
    const newer = (heads.data ?? []).filter((h) => Date.parse(h.updated_at) > (mine.get(h.id) ?? 0)).map((h) => h.id); if (!newer.length) continue;
    const { data, error } = await c.from("documents").select("kind,id,data,updated_at,deleted").eq("owner_id", uid).eq("kind", kind).in("id", newer);
    if (error) throw new Error(error.message);
    for (const r of data ?? []) out.push({ kind: r.kind, id: r.id, data: r.kind === "routes" && !r.deleted ? unpackRoute(r.data) : r.data, ts: Date.parse(r.updated_at), deleted: r.deleted });
  }
  return out;
}

/** Ligne `public_routes` (géométrie en EWKT, la base la convertit). */
export function toPublicRow(uid: string, r: SavedRoute) {
  const st = trackStats(r.coords, 3);
  const pts = publicTrack(r.coords);
  return {
    id: r.id, owner_id: uid, name: r.name.slice(0, 120) || "Parcours", sport: r.sport, region: r.region, country: r.country,
    distance_m: st.distanceM, gain_m: st.gainM, loss_m: st.lossM, min_ele: st.minEle, max_ele: st.maxEle, description: r.description.slice(0, 2000),
    geom: `SRID=4326;LINESTRING Z (${pts.map((p) => `${p[0]} ${p[1]} ${p[2]}`).join(", ")})`, updated_at: iso(r.updatedAt),
  };
}

/** Événement publié : seules les informations destinées au public (ni bénévoles, ni équipe, ni logistique interne). */
export function toPublicEvent(uid: string, ev: EventModel) {
  return {
    id: ev.id, owner_id: uid, name: ev.name.slice(0, 160) || "Événement", organizer: ev.organizer.slice(0, 160), date: ev.date, place: ev.place.slice(0, 160), region: ev.region.slice(0, 120),
    description: ev.description.slice(0, 5000), rules: ev.rules.slice(0, 10000), practical: ev.practical.slice(0, 5000),
    registration_url: /^https?:\/\//i.test(ev.registrationUrl) ? ev.registrationUrl : "",
    races: ev.races.slice(0, 30).map((r) => ({ id: r.id, label: r.label, sport: r.sport, distanceKm: r.distanceKm, gainM: r.gainM, startTime: r.startTime, maxHours: r.maxHours, routeId: r.routeId, fee: r.fee })),
    collection_id: ev.collectionId ?? null, page: normalizeDesign(ev.page) ?? null,
    // seuls les points destinés aux coureurs quittent l'appareil (jamais les postes internes, bénévoles ni consignes)
    runner_map: runnerMap(ev, (rid) => readStore<{ id: string; pois?: Poi[] }[]>("routes", []).find((r) => r.id === rid)?.pois ?? []), updated_at: iso(Date.now()),
  };
}
export function toPublicCollection(uid: string, c: Collection) {
  return { id: c.id, owner_id: uid, title: c.name.slice(0, 160) || "Collection", description: c.description.slice(0, 3000), route_ids: c.routeIds.slice(0, 100), event_id: c.eventId ?? null, updated_at: iso(Date.now()) };
}

const PUBLISHED = "sync:published";
/** Empreinte d'une ligne publiée (sans l'horodatage) : on ne renvoie que ce qui a changé. */
export function rowHash(row: object): string {
  const { updated_at: _u, ...rest } = row as Record<string, unknown>; void _u;
  const str = JSON.stringify(rest); let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return `${(h >>> 0).toString(36)}:${str.length}`;
}
/** Lignes nouvelles ou modifiées depuis la dernière publication. */
export function changedRows<T extends { id: string }>(rows: T[], memo: Record<string, string>): T[] { return rows.filter((r) => memo[r.id] !== rowHash(r)); }
/** Publie les parcours « public » et retire ceux qui ne le sont plus (ou ont été supprimés). */
export async function syncPublic(uid: string) {
  const c = cloud()!;
  const routes = readStore<SavedRoute[]>("routes", []);
  const want = routes.filter((r) => r.visibility === "public" && r.coords.length > 1);
  const had = new Set(readStore<string[]>(PUBLISHED, []));
  const rows = want.map((r) => toPublicRow(uid, r)), hashKey = `${PUBLISHED}:hash`, memo = readStore<Record<string, string>>(hashKey, {});
  const todo = changedRows(rows, memo);
  for (let i = 0; i < todo.length; i += 25) {
    const chunk = todo.slice(i, i + 25);
    const { error } = await c.from("public_routes").upsert(chunk, { onConflict: "id" });
    if (error) throw new Error(error.message);
    for (const r of chunk) memo[r.id] = rowHash(r);
    writeStore(hashKey, memo);
  }
  const keep = new Set(want.map((r) => r.id));
  const drop = [...had].filter((id) => !keep.has(id));
  if (drop.length) { const { error } = await c.from("public_routes").delete().in("id", drop).eq("owner_id", uid); if (error) throw new Error(error.message); for (const id of drop) delete memo[id]; writeStore(hashKey, memo); }
  writeStore(PUBLISHED, [...keep]);
  await publishSimple(uid, "public_events", "sync:published:events", readStore<EventModel[]>("events", []).filter((e) => e.visibility === "public" && /^\d{4}-\d{2}-\d{2}$/.test(e.date)).map((e) => toPublicEvent(uid, e)));
  await publishSimple(uid, "public_collections", "sync:published:collections", readStore<Collection[]>("collections", []).filter((c) => c.visibility === "public").map((c) => toPublicCollection(uid, c)));
}

/** Publie les lignes données et retire celles qui ne sont plus publiques. */
async function publishSimple(uid: string, table: "public_events" | "public_collections", memoKey: string, rows: { id: string }[]) {
  const c = cloud()!, hashKey = `${memoKey}:hash`, memo = readStore<Record<string, string>>(hashKey, {});
  const todo = changedRows(rows, memo);
  if (todo.length) { const { error } = await c.from(table).upsert(todo, { onConflict: "id" }); if (error) throw new Error(error.message); for (const r of todo) memo[r.id] = rowHash(r); writeStore(hashKey, memo); }
  const keep = new Set(rows.map((r) => r.id));
  const drop = readStore<string[]>(memoKey, []).filter((id) => !keep.has(id));
  if (drop.length) { const { error } = await c.from(table).delete().in("id", drop).eq("owner_id", uid); if (error) throw new Error(error.message); for (const id of drop) delete memo[id]; writeStore(hashKey, memo); }
  writeStore(memoKey, [...keep]);
}

export interface SyncState { status: "off" | "idle" | "syncing" | "ok" | "error"; lastSync: number | null; error: string | null; pulled: number; pushed: number }
interface Ctx extends SyncState {
  syncNow: () => Promise<void>;
  /**
   * Enregistrement demandé par l'utilisateur : relit les documents en ligne, laisse `prepare` fusionner, envoie, puis `commit` écrit sur l'appareil.
   * Rien n'est écrit sur l'appareil si l'envoi échoue (l'erreur est renvoyée). `prepare` rend `null` pour renoncer.
   */
  saveDocs: (wanted: () => { kind: string; id: string; ts: number }[], prepare: () => Promise<Doc[] | null>, commit: () => void) => Promise<boolean>;
}
const SyncCtx = createContext<Ctx>({ status: "off", lastSync: null, error: null, pulled: 0, pushed: 0, syncNow: async () => {}, saveDocs: async (_w, prepare, commit) => { if (!(await prepare())) return false; commit(); return true; } });
export const useSync = () => useContext(SyncCtx);

const SAVE_TIMEOUT_MS = 20_000;
/** Réseau muet : on n'attend pas indéfiniment, les modifications restent en attente et l'utilisateur peut réessayer. */
const limited = <T,>(p: Promise<T>): Promise<T> => { let t: ReturnType<typeof setTimeout>; return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error("Le serveur ne répond pas.")), SAVE_TIMEOUT_MS); })]).finally(() => clearTimeout(t)); };

const PAUSE_KEY = "sync:pause-until", FAILS_KEY = "sync:fails";
/** Lève la pause (bouton « Synchroniser maintenant ») : l'utilisateur relance volontairement. */
export const clearSyncPause = () => { writeStore(PAUSE_KEY, 0); };

export function SyncProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [state, setState] = useState<SyncState>({ status: "off", lastSync: null, error: null, pulled: 0, pushed: 0 });
  const running = useRef(false), again = useRef(false);
  const uid = user?.id;

  const syncNow = useCallback(async () => {
    if (!uid) return;
    // pause après une limite atteinte ou des erreurs répétées : aucune requête avant la date prévue
    const pause = readStore<number>(PAUSE_KEY, 0);
    if (pause > Date.now()) { setState((s) => ({ ...s, status: "error", error: s.error ?? `Synchronisation en pause jusqu'à ${new Date(pause).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}.` })); return; }
    if (running.current) { again.current = true; return; }
    running.current = true; setState((s) => ({ ...s, status: "syncing", error: null }));
    try {
      const lastKey = `sync:last:${uid}`;
      const r = await syncOnce(remoteAdapter(uid), localAdapter, readStore<number>(lastKey, 0));
      await syncPublic(uid);
      writeStore(lastKey, r.lastSync);
      setState({ status: "ok", lastSync: r.lastSync, error: null, pulled: r.pulled, pushed: r.pushed });
      writeStore(FAILS_KEY, 0);
    } catch (e) {
      const msg = (e as Error).message || "Synchronisation impossible.";
      // limite du serveur (HTTP 429, « LIMITE : … ») : pause de 15 min ; autre erreur : attente croissante (1, 2, 4… jusqu'à 30 min)
      const fails = readStore<number>(FAILS_KEY, 0) + 1; writeStore(FAILS_KEY, fails);
      const wait = /LIMITE|429|too many|rate limit/i.test(msg) ? 15 * 60_000 : Math.min(30, 2 ** (fails - 1)) * 60_000;
      if (fails > 1 || /LIMITE|429/i.test(msg)) writeStore(PAUSE_KEY, Date.now() + wait);
      setState((s) => ({ ...s, status: "error", error: msg }));
    } finally {
      running.current = false;
      if (again.current) { again.current = false; setTimeout(syncNow, 500); }
    }
  }, [uid]);

  const saveDocs = useCallback<Ctx["saveDocs"]>(async (wanted, prepare, commit) => {
    if (!uid) { if (!(await prepare())) return false; commit(); return true; } // sans compte : l'appareil est le seul stockage
    // une synchronisation en cours enverrait l'ancienne version : on la laisse finir, puis on prend sa place
    for (const end = Date.now() + SAVE_TIMEOUT_MS; running.current;) { if (Date.now() > end) throw new Error("Une synchronisation est déjà en cours."); await new Promise((r) => setTimeout(r, 100)); }
    running.current = true;
    try {
      for (const d of await limited(pullNewer(uid, wanted()))) localAdapter.apply(d);
      const docs = await prepare(); if (!docs) return false;
      await limited(remoteAdapter(uid).push(docs));
      commit(); return true;
    } finally { running.current = false; if (again.current) { again.current = false; setTimeout(syncNow, 500); } }
  }, [uid, syncNow]);

  useEffect(() => {
    if (!uid) { setState({ status: "off", lastSync: null, error: null, pulled: 0, pushed: 0 }); return; }
    setState((s) => ({ ...s, status: "idle", lastSync: readStore<number>(`sync:last:${uid}`, 0) || null }));
    syncNow();
    let t: ReturnType<typeof setTimeout> | undefined;
    const off = onLocalChange(() => { clearTimeout(t); t = setTimeout(syncNow, 3000); });
    // au retour sur l'onglet, au plus une fois par minute ; synchronisation périodique seulement si l'onglet est visible
    let lastFocus = 0;
    const onFocus = () => { if (Date.now() - lastFocus > 60_000) { lastFocus = Date.now(); syncNow(); } };
    window.addEventListener("focus", onFocus);
    const iv = setInterval(() => { if (document.visibilityState === "visible") syncNow(); }, 300_000);
    return () => { off(); clearTimeout(t); window.removeEventListener("focus", onFocus); clearInterval(iv); };
  }, [uid, syncNow]);

  const value = useMemo(() => ({ ...state, syncNow, saveDocs }), [state, syncNow, saveDocs]);
  return <SyncCtx.Provider value={value}>{children}</SyncCtx.Provider>;
}
