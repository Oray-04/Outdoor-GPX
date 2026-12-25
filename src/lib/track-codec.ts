/**
 * Écriture compacte des tracés dans la base (documents « routes »).
 * Au lieu de répéter chaque position complète, on note l'écart avec le point précédent : environ trois fois moins de place.
 * Précision conservée : 6 décimales (≈ 10 cm) et 0,1 m d'altitude. Le stockage de l'appareil, lui, ne change pas de format.
 */
import type { LL, Pt, SavedRoute } from "./types";

/**
 * Interrupteur d'écriture. La lecture des deux formats est toujours active.
 * Les versions du site antérieures à 267ffa0 ne savent pas lire ce format : ne pas y revenir. Un onglet resté ouvert sur l'une
 * d'elles peut ranger un parcours compact tel quel sur l'appareil ; `healRoutes` le remet en ordre au rechargement.
 */
export const COMPACT_WRITE = true;

const ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const REV = new Map([...ABC].map((c, i) => [c, i]));
const DEG = 1e6, ELE = 10;

/** Suite d'entiers → texte : 5 bits par caractère, le 6e signale une suite ; le signe est porté par le bit de poids faible. */
function encodeInts(ints: number[]): string {
  let out = "";
  for (const v of ints) {
    let u = v < 0 ? -v * 2 - 1 : v * 2;
    while (u >= 32) { out += ABC[32 + (u % 32)]; u = Math.floor(u / 32); }
    out += ABC[u];
  }
  return out;
}
function decodeInts(s: string): number[] {
  const out: number[] = []; let u = 0, k = 1;
  for (const c of s) {
    const d = REV.get(c); if (d === undefined) throw new Error("Tracé illisible.");
    u += (d % 32) * k;
    if (d >= 32) { k *= 32; continue; }
    out.push(u % 2 ? -(u + 1) / 2 : u / 2); u = 0; k = 1;
  }
  if (k !== 1) throw new Error("Tracé incomplet.");
  return out;
}

const encodePoints = (pts: readonly (readonly number[])[], scales: number[]) => {
  const last = scales.map(() => 0), ints: number[] = [];
  for (const p of pts) scales.forEach((s, d) => { const v = Math.round(p[d] * s); ints.push(v - last[d]); last[d] = v; });
  return encodeInts(ints);
};
const decodePoints = (s: string, scales: number[]): number[][] => {
  const ints = decodeInts(s), n = scales.length, last = scales.map(() => 0), out: number[][] = [];
  if (ints.length % n) throw new Error("Tracé incomplet.");
  for (let i = 0; i < ints.length; i += n) out.push(scales.map((k, d) => (last[d] += ints[i + d]) / k));
  return out;
};

interface Packed { v: 1; /** points avec altitude */ c: string; /** points des segments, à la suite */ s: string; /** nombre de points de chaque segment */ n: number[] }

/** Même point à l'arrondi près ; une valeur absente (altitude `null`) n'est jamais assimilée à zéro. */
const near = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, d) => Number.isFinite(b[d]) && Math.abs(x - b[d]) <= (d < 2 ? 0.51 / DEG : 0.51 / ELE));

/** Document tel qu'enregistré dans la base. Relu et comparé avant envoi : au moindre écart, l'original est envoyé tel quel. */
export function packRoute(data: unknown): unknown {
  const r = data as SavedRoute;
  if (!r || typeof r !== "object" || !Array.isArray(r.coords) || !Array.isArray(r.segs) || "_t" in r) return data;
  try {
    const { coords, segs, ...rest } = r;
    const _t: Packed = { v: 1, c: encodePoints(coords, [DEG, DEG, ELE]), s: encodePoints(segs.flat(), [DEG, DEG]), n: segs.map((g) => g.length) };
    const packed = { ...rest, _t }, back = unpackRoute(packed) as SavedRoute;
    const same = back.coords.length === coords.length && back.coords.every((p, i) => near(p, coords[i]))
      && back.segs.length === segs.length && back.segs.every((g, i) => g.length === segs[i].length && g.every((p, j) => near(p, segs[i][j])));
    return same ? packed : data;
  } catch { return data; }
}

/** Document lu dans la base → parcours complet. L'ancien format passe sans changement. */
export function unpackRoute(data: unknown): unknown {
  if (!data || typeof data !== "object" || !("_t" in data)) return data;
  const { _t, ...rest } = data as { _t: Packed; coords?: unknown[] };
  if (rest.coords?.length) return rest; // tracé complet présent (modifié depuis) : il fait foi
  if (_t?.v !== 1) throw new Error("Ce parcours a été enregistré par une version plus récente du site : rechargez la page.");
  const flat = decodePoints(_t.s, [DEG, DEG]) as LL[]; let at = 0;
  const segs = _t.n.map((n) => flat.slice(at, (at += n)));
  if (at !== flat.length) throw new Error("Tracé incomplet.");
  return { ...rest, coords: decodePoints(_t.c, [DEG, DEG, ELE]) as Pt[], segs };
}

/**
 * Parcours lus sur l'appareil : ceux restés au format compact retrouvent leurs points.
 * Un tracé illisible s'affiche vide mais garde sa forme compacte, renvoyée telle quelle : rien n'est écrasé dans la base.
 */
export function healRoutes(list: unknown): unknown {
  if (!Array.isArray(list) || !list.some((r) => r && typeof r === "object" && "_t" in r)) return list;
  return list.map((r) => { try { return unpackRoute(r); } catch { return { ...r, coords: [], segs: [] }; } });
}
