/**
 * Atlas outdoor : regroupement des régions administratives (contours réels, france-geojson / IGN Admin Express)
 * et rattachement des contenus réels du site (bibliothèque, parcours, événements) par position géographique.
 */
export interface AtlasRegion { id: string; name: string; codes: string[]; marker: [number, number]; places: string[]; photo: string; caption: string }

export const ATLAS_REGIONS: AtlasRegion[] = [
  { id: "bretagne-normandie", name: "Bretagne et Normandie", codes: ["53", "28"], marker: [-1.9, 48.55], places: ["Monts d'Arrée", "Côte de granit rose", "Suisse normande"], photo: "bretagne-normandie", caption: "Pointe du Raz, Finistère" },
  { id: "hdf-idf", name: "Hauts-de-France et Île-de-France", codes: ["32", "11"], marker: [2.6, 49.45], places: ["Côte d'Opale", "Forêt de Fontainebleau", "Vexin"], photo: "hdf-idf", caption: "Cap Blanc-Nez, Pas-de-Calais" },
  { id: "est-bfc", name: "Grand Est et Bourgogne-Franche-Comté", codes: ["44", "27"], marker: [5.6, 47.95], places: ["Vosges", "Jura", "Morvan"], photo: "est-bfc", caption: "Le Hohneck, Vosges" },
  { id: "aura", name: "Auvergne-Rhône-Alpes", codes: ["84"], marker: [4.9, 45.45], places: ["Alpes du Nord", "Massif central", "Jura"], photo: "aura", caption: "Massif du Mont-Blanc depuis le lac de Joux Plane" },
  { id: "paca", name: "Provence-Alpes-Côte d'Azur", codes: ["93"], marker: [6.25, 43.95], places: ["Alpes du Sud", "Gorges du Verdon", "Calanques"], photo: "paca", caption: "Gorges du Verdon" },
  { id: "occitanie", name: "Occitanie", codes: ["76"], marker: [2.2, 43.75], places: ["Pyrénées", "Cévennes", "Causses"], photo: "occitanie", caption: "Cirque de Gavarnie, Hautes-Pyrénées" },
  { id: "nouvelle-aquitaine", name: "Nouvelle-Aquitaine", codes: ["75"], marker: [0.15, 45.3], places: ["Pyrénées-Atlantiques", "Landes de Gascogne", "Plateau de Millevaches"], photo: "nouvelle-aquitaine", caption: "Pic du Midi d'Ossau depuis le lac de Gentau" },
  { id: "centre-val-de-loire", name: "Centre-Val de Loire", codes: ["24"], marker: [1.65, 47.5], places: ["Val de Loire", "Sologne", "Perche"], photo: "centre-val-de-loire", caption: "La Loire à Amboise" },
  { id: "pays-de-la-loire", name: "Pays de la Loire", codes: ["52"], marker: [-0.95, 47.35], places: ["Corniche vendéenne", "Marais breton", "Alpes mancelles"], photo: "pays-de-la-loire", caption: "Côte sauvage du Pouliguen, Loire-Atlantique" },
  { id: "corse", name: "Corse", codes: ["94"], marker: [9.1, 42.15], places: ["GR 20", "Aiguilles de Bavella", "Cap Corse"], photo: "corse", caption: "Aiguilles de Bavella" },
];
export const REGION_OF_CODE: Record<string, string> = Object.fromEntries(ATLAS_REGIONS.flatMap((r) => r.codes.map((c) => [c, r.id])));

export type AtlasCategory = "trail" | "rando" | "velo" | "vtt" | "evenements" | "traversees";
export const ATLAS_CATEGORIES: [AtlasCategory, string][] = [["trail", "Trail et course à pied"], ["rando", "Randonnée et itinérance"], ["velo", "Vélo de route"], ["vtt", "VTT et gravel"], ["evenements", "Événements outdoor"], ["traversees", "Grandes traversées"]];

export interface AtlasItem { key: string; kind: "itineraire" | "parcours" | "evenement"; categories: AtlasCategory[]; name: string; place: string; distanceM?: number; gainM?: number; text: string; href: string; pos: [number, number]; date?: string }

type Ring = [number, number][];
type Geom = { type: "Polygon"; coordinates: Ring[] } | { type: "MultiPolygon"; coordinates: Ring[][] };
export interface RegionFeature { properties: { code: string; nom: string }; geometry: Geom }

const inRing = ([x, y]: [number, number], ring: Ring) => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const inPoly = (p: [number, number], rings: Ring[]) => inRing(p, rings[0]) && !rings.slice(1).some((h) => inRing(p, h));

/** Région de l'atlas contenant le point (contours réels), ou null hors France métropolitaine. */
export function regionAt(p: [number, number], features: RegionFeature[]): string | null {
  for (const f of features) {
    const g = f.geometry, hit = g.type === "Polygon" ? inPoly(p, g.coordinates) : g.coordinates.some((poly) => inPoly(p, poly));
    if (hit) return REGION_OF_CODE[f.properties.code] ?? null;
  }
  return null;
}

/** Noms de régions tels qu'écrits dans la bibliothèque (« Normandie / PACA / … ») → région de l'atlas. */
const REGION_NAMES: Record<string, string> = {
  "bretagne": "bretagne-normandie", "normandie": "bretagne-normandie", "hauts-de-france": "hdf-idf", "île-de-france": "hdf-idf",
  "grand est": "est-bfc", "bourgogne-franche-comté": "est-bfc", "auvergne-rhône-alpes": "aura", "provence-alpes-côte d'azur": "paca", "paca": "paca",
  "occitanie": "occitanie", "nouvelle-aquitaine": "nouvelle-aquitaine", "centre-val de loire": "centre-val-de-loire", "pays de la loire": "pays-de-la-loire", "corse": "corse",
};
const regionsOf = (e: { region: string }) => e.region.split("/").map((n) => n.trim().toLowerCase()).filter(Boolean);
/** Itinéraires traversant une région : d'abord ceux qui y restent, puis les plus longs. */
export function tracesOf<T extends { region: string; distanceM: number }>(id: string, lib: readonly T[], max = 3): T[] {
  return lib.filter((e) => regionsOf(e).some((n) => REGION_NAMES[n] === id))
    .sort((a, b) => regionsOf(a).length - regionsOf(b).length || b.distanceM - a.distanceM).slice(0, max);
}
