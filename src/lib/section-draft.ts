import type { EventModel } from "./events";
import { mergePois, propagateCommon, syncEvent } from "./poi-sync";
import type { Poi, SavedRoute } from "./types";

/**
 * Brouillon d'une rubrique (budget, planning, logistique) : les modifications restent ici tant que l'utilisateur n'enregistre pas.
 * Les trois rubriques partagent le même événement : un brouillon ne retient que SES champs, et l'enregistrement ne remplace qu'eux.
 * Fonctions pures : aucun accès au stockage ni au réseau.
 */
export type Field = "budget" | "planning" | "posts" | "volunteers" | "publicMap";
export interface Section { id: "budget" | "planning" | "logistique"; label: string; fields: readonly Field[] }
export const SECTIONS = {
  budget: { id: "budget", label: "budget", fields: ["budget"] },
  planning: { id: "planning", label: "planning", fields: ["planning"] },
  logistique: { id: "logistique", label: "logistique", fields: ["posts", "volunteers", "publicMap"] },
} as const satisfies Record<string, Section>;

type Part = Partial<Pick<EventModel, Field>>;
type PoiMap = Record<string, Poi[]>;
export interface Draft {
  /** Valeurs en attente, et valeurs enregistrées au moment de la première modification */
  mine: Part; base: Part;
  /** Logistique : points d'intérêt des parcours touchés (parcours → points) */
  pois: PoiMap; basePois: PoiMap;
}

/** Écriture indépendante de l'ordre des clés (la base de données les réordonne) et de l'heure de modification. */
export function stable(v: unknown, top = true): string {
  if (Array.isArray(v)) return `[${v.map((x) => stable(x ?? null, false)).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.entries(v).filter(([k, x]) => x !== undefined && !(top && k === "updatedAt")).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${stable(x, false)}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}
const eq = (a: unknown, b: unknown) => a === b || stable(a) === stable(b);
const pick = (ev: Part, fields: readonly Field[]): Part => Object.fromEntries(fields.map((f) => [f, ev[f]])) as Part;

export const viewEvent = (saved: EventModel, d: Draft | null): EventModel => (d ? { ...saved, ...d.mine } : saved);
export const viewRoutes = (routes: SavedRoute[], d: Draft | null): SavedRoute[] => (d && Object.keys(d.pois).length ? routes.map((r) => (d.pois[r.id] ? { ...r, pois: d.pois[r.id] } : r)) : routes);

/** Brouillon ramené à l'essentiel : `null` si plus rien ne diffère de la version enregistrée. */
function tidy(d: Draft, fields: readonly Field[]): Draft | null {
  const pois: PoiMap = {}, basePois: PoiMap = {};
  for (const id of Object.keys(d.pois)) if (!eq(d.pois[id], d.basePois[id])) { pois[id] = d.pois[id]; basePois[id] = d.basePois[id]; }
  return !Object.keys(pois).length && fields.every((f) => eq(d.mine[f], d.base[f])) ? null : { ...d, pois, basePois };
}
const start = (saved: EventModel, d: Draft | null, fields: readonly Field[]): Draft => d ?? { mine: pick(saved, fields), base: pick(saved, fields), pois: {}, basePois: {} };

/** Applique une modification de l'événement ; seuls les champs de la rubrique sont retenus. */
export function editEvent(saved: EventModel, d: Draft | null, fields: readonly Field[], fn: (e: EventModel) => EventModel): Draft | null {
  return tidy({ ...start(saved, d, fields), mine: pick(fn(viewEvent(saved, d)), fields) }, fields);
}

/** Postes réalignés sur les points des parcours, comme le fait le site à chaque enregistrement (deux passes : points nés d'anciens postes). */
function align(ev: EventModel, routes: SavedRoute[]): { ev: EventModel; routes: SavedRoute[] } {
  for (let pass = 0; pass < 2; pass++) {
    const r = syncEvent(ev, routes); ev = r.ev; let added = false;
    routes = routes.map((rt) => { const add = (r.addPois.get(rt.id) ?? []).filter((q) => !(rt.pois ?? []).some((x) => x.id === q.id)); if (!add.length) return rt; added = true; return { ...rt, pois: [...(rt.pois ?? []), ...add] }; });
    if (!added) break;
  }
  return { ev, routes };
}
function withRoutes(saved: EventModel, savedRoutes: SavedRoute[], d: Draft | null, fields: readonly Field[], routes: SavedRoute[]): Draft | null {
  const cur = start(saved, d, fields), a = align(viewEvent(saved, d), routes), pois = { ...cur.pois }, basePois = { ...cur.basePois };
  const before = new Map(savedRoutes.map((r) => [r.id, r.pois ?? []]));
  for (const r of a.routes) if (pois[r.id] || (r.pois ?? []) !== before.get(r.id)) { pois[r.id] = r.pois ?? []; basePois[r.id] ??= before.get(r.id) ?? []; }
  return tidy({ mine: pick(a.ev, fields), base: cur.base, pois, basePois }, fields);
}
/** Points d'un parcours modifiés depuis la logistique : reportés sur les parcours qui partagent un point commun, puis sur les postes. */
export function editPois(saved: EventModel, savedRoutes: SavedRoute[], d: Draft | null, fields: readonly Field[], routeId: string, pois: Poi[]): Draft | null {
  const routes = viewRoutes(savedRoutes, d).map((r) => (r.id === routeId ? { ...r, pois } : r)), me = routes.find((r) => r.id === routeId); if (!me) return d;
  const others = new Map(propagateCommon(me, routes).map((r) => [r.id, r]));
  return withRoutes(saved, savedRoutes, d, fields, routes.map((r) => others.get(r.id) ?? r));
}
/** Remise en cohérence d'un brouillon en cours (sans brouillon : rien à faire, l'événement enregistré a sa propre vérification). */
export function realign(saved: EventModel, savedRoutes: SavedRoute[], d: Draft | null, fields: readonly Field[]): Draft | null {
  return d ? withRoutes(saved, savedRoutes, d, fields, viewRoutes(savedRoutes, d)) : null;
}

/** La rubrique a-t-elle été enregistrée ailleurs (autre onglet, autre appareil) avec un contenu différent depuis le début du brouillon ? */
export const conflicts = (saved: EventModel, d: Draft, fields: readonly Field[]): boolean => fields.some((f) => !eq(saved[f], d.base[f]) && !eq(saved[f], d.mine[f]));

/** Ce qu'il faut écrire : l'événement le plus récent avec la rubrique du brouillon, et les parcours dont les points changent. */
export function merge(saved: EventModel, savedRoutes: SavedRoute[], d: Draft): { ev: EventModel; routes: SavedRoute[] } {
  if (!Object.keys(d.pois).length) return { ev: viewEvent(saved, d), routes: [] };
  const merged = savedRoutes.map((r) => (d.pois[r.id] ? { ...r, pois: mergePois(d.basePois[r.id], d.pois[r.id], r.pois ?? []) } : r));
  const a = align(viewEvent(saved, d), merged), before = new Map(savedRoutes.map((r) => [r.id, r]));
  return { ev: a.ev, routes: a.routes.filter((r) => !eq(r.pois ?? [], before.get(r.id)?.pois ?? [])) };
}
/** Modifications faites pendant l'enregistrement : elles restent en attente, comparées à ce qui vient d'être enregistré. */
export function rebase(saved: EventModel, savedRoutes: SavedRoute[], d: Draft, fields: readonly Field[]): Draft | null {
  const now = new Map(savedRoutes.map((r) => [r.id, r.pois ?? []]));
  return tidy({ ...d, base: pick(saved, fields), basePois: Object.fromEntries(Object.keys(d.pois).map((id) => [id, now.get(id) ?? []])) }, fields);
}
