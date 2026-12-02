import type { PlanningModel, Pole } from "./planning";

/**
 * Personnes et pôles du planning : annuaire dédoublonné, détection des variantes d'un même nom
 * (casse, accents, espaces, initiale du prénom), fusion explicite, rattachement des groupes aux pôles.
 */
export const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Nom nettoyé : espaces superflus retirés (la casse saisie est conservée). */
export const cleanName = (s: string) => s.replace(/\s+/g, " ").trim();
export const initialsOf = (name: string) => cleanName(name).split(" ").filter((w) => /^[\p{L}]/u.test(w)).map((w) => w[0]!.toUpperCase()).join("");
const isInitialsOnly = (s: string) => /^[A-ZÀ-Ý]{2,4}$/.test(cleanName(s).replace(/[.\s]/g, ""));

/** Toutes les personnes citées dans les pôles. */
export const polePeople = (poles: Pole[] = []) => poles.flatMap((p) => [p.lead, ...p.deputies, ...p.members].filter((n): n is string => !!n));

export interface DuplicateCluster { canonical: string; variants: string[]; reason: string; tasks: number }
/**
 * Variantes probables d'un même responsable, proposées à la fusion (jamais fusionnées automatiquement) :
 * même nom à la casse / aux accents / aux espaces près ; « P. Vidal » et « Paul Vidal » si un seul « Paul Vidal » existe ;
 * initiales seules (« MB ») si elles ne correspondent qu'à une seule personne connue.
 */
export function ownerDuplicates(m: PlanningModel, known: string[] = []): DuplicateCluster[] {
  const counts = new Map<string, number>();
  for (const t of m.tasks) if (t.owner) counts.set(t.owner, (counts.get(t.owner) ?? 0) + 1);
  const all = [...new Set([...counts.keys(), ...known.filter(Boolean), ...polePeople(m.poles)])];
  const knownSet = new Set([...known, ...polePeople(m.poles)].map(cleanName));
  const pickCanonical = (vs: string[]) => [...vs].sort((a, b) => Number(knownSet.has(cleanName(b))) - Number(knownSet.has(cleanName(a))) || (counts.get(b) ?? 0) - (counts.get(a) ?? 0) || Number(/^[A-ZÀ-Ý]/.test(b)) - Number(/^[A-ZÀ-Ý]/.test(a)) || b.length - a.length)[0]!;
  const clusters: DuplicateCluster[] = [], used = new Set<string>();
  // 1. même clé normalisée
  const byKey = new Map<string, string[]>();
  for (const n of all) { const k = fold(n); if (!k) continue; byKey.set(k, [...(byKey.get(k) ?? []), n]); }
  for (const vs of byKey.values()) if (vs.length > 1) { const c = pickCanonical(vs); clusters.push({ canonical: cleanName(c), variants: vs.filter((v) => v !== cleanName(c)), reason: "même nom (casse, accents ou espaces)", tasks: vs.reduce((s, v) => s + (counts.get(v) ?? 0), 0) }); vs.forEach((v) => used.add(v)); }
  // représentants uniques par clé
  const reps = [...byKey.values()].map((vs) => pickCanonical(vs));
  // 2. initiale du prénom + nom
  for (const n of all) {
    if (used.has(n)) continue;
    const m1 = cleanName(n).match(/^([A-Za-zÀ-ÿ])\.?\s+(.+)$/); if (!m1 || m1[2].length < 2 || isInitialsOnly(n)) continue;
    const cands = reps.filter((r) => r !== n && !/^[A-Za-zÀ-ÿ]\.?\s/.test(cleanName(r)) && fold(r).endsWith(` ${fold(m1[2])}`) && fold(r)[0] === fold(m1[1])[0]);
    if (cands.length === 1) { clusters.push({ canonical: cleanName(cands[0]), variants: [n], reason: "initiale du prénom", tasks: counts.get(n) ?? 0 }); used.add(n); }
  }
  // 3. initiales seules
  for (const n of all) {
    if (used.has(n) || !isInitialsOnly(n)) continue;
    const ini = cleanName(n).replace(/[.\s]/g, "").toUpperCase(), cands = reps.filter((r) => !isInitialsOnly(r) && initialsOf(r) === ini);
    if (cands.length === 1) { clusters.push({ canonical: cleanName(cands[0]), variants: [n], reason: `initiales ${ini} (une seule personne correspond)`, tasks: counts.get(n) ?? 0 }); used.add(n); }
  }
  return clusters.filter((c) => c.variants.length);
}
/** Remplace des variantes par le nom retenu, dans les tâches et dans les pôles. */
export function mergeOwners(m: PlanningModel, variants: string[], to: string): PlanningModel {
  const vs = new Set(variants), name = cleanName(to), map = (n?: string) => (n && vs.has(n) ? name : n);
  const uniq = (a: string[]) => [...new Set(a.map((n) => map(n)!))];
  return { ...m, tasks: m.tasks.map((t) => (t.owner && (vs.has(t.owner) || t.owner !== cleanName(t.owner) && vs.has(cleanName(t.owner))) ? { ...t, owner: name } : t)), poles: (m.poles ?? []).map((p) => ({ ...p, lead: map(p.lead), deputies: uniq(p.deputies), members: uniq(p.members) })) };
}
/** Annuaire : pôles d'abord (responsable, adjoints, membres), puis équipe et responsables saisis ; un seul nom par personne. */
export function directory(m: PlanningModel, known: string[] = []): string[] {
  const out: string[] = [], seen = new Set<string>();
  for (const n of [...polePeople(m.poles), ...known, ...m.tasks.map((t) => t.owner ?? "")]) { const c = cleanName(n), k = fold(c); if (!k || seen.has(k)) continue; seen.add(k); out.push(c); }
  return out;
}
/** Personnes d'un pôle, responsable en premier. */
export const peopleOfPole = (p?: Pole) => (p ? [...new Set([p.lead, ...p.deputies, ...p.members].filter((n): n is string => !!n))] : []);

// ── Pôles ──
export const patchPole = (m: PlanningModel, id: string, patch: Partial<Pole>): PlanningModel => ({ ...m, poles: (m.poles ?? []).map((p) => (p.id === id ? { ...p, ...patch } : p)) });
const POLE_WORDS: [string, RegExp][] = [
  ["p4", /\b(securite|secours|circulation|medical|medic|signaleur|routier|dps|ambulance|croix rouge|protection civile)/],
  ["p2", /\b(administratif|admin|mairie|prefecture|collectivite|autorisation|dossier|assurance|juridique|commune|departement|arrete)/],
  ["p3", /\b(parcours|balisage|baliseur|environnement|course|trace|debalisage|chrono|dossard|sentier|nettoyage)/],
  ["p5", /\b(budget|tresorerie|achat|finance|compta|devis|facture|depense)/],
  ["p6", /\b(sponsor|partenaire|partenariat|subvention|mecenat|mecene|dotation)/],
  ["p7", /\b(communication|inscription|animation|presse|reseaux|affiche|podium|remise|speaker|site)/],
  ["p8", /\b(benevole|logistique|ravito|ravitaillement|materiel|montage|demontage|intendance|repas|buvette)/],
  ["p1", /\b(direction|coordination|pilotage|bureau|general|organisation|comite)/],
];
/** Pôle proposé pour un nom de groupe ou de tâche (mots-clés) ; null si rien ne correspond. */
export function suggestPole(text: string): string | null { const f = fold(text); for (const [id, re] of POLE_WORDS) if (re.test(f)) return id; return null; }
/** Rattache toutes les tâches d'un groupe à un pôle (action explicite). */
export const assignGroupToPole = (m: PlanningModel, group: string, poleId: string | undefined): PlanningModel => ({ ...m, tasks: m.tasks.map((t) => ((t.group ?? "") === group ? (poleId ? { ...t, pole: poleId } : (({ pole: _p, ...r }) => { void _p; return r; })(t)) : t)) });
