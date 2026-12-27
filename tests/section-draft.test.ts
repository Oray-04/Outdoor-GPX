import { describe, expect, it } from "vitest";
import { SECTIONS, conflicts, editEvent, editPois, merge, rebase, realign, stable, viewEvent } from "../src/lib/section-draft";
import type { EventModel } from "../src/lib/events";
import type { Poi, SavedRoute } from "../src/lib/types";

const coords = Array.from({ length: 60 }, (_, i) => [6 + i * 0.002, 45, 1000 + i] as [number, number, number]);
const poi = (id: string, i: number, extra = {}): Poi => ({ id, type: "ravito", name: id, lng: coords[i][0], lat: coords[i][1], ...extra });
const route = (id: string, pois: Poi[]) => ({ id, name: id, coords, pois, updatedAt: 1 }) as unknown as SavedRoute;
const raw = { id: "e", name: "Trail", organizer: "", date: "2027-06-20", place: "", region: "", description: "", rules: "", practical: "", registrationUrl: "", races: [{ id: "c", label: "10", sport: "trail", distanceKm: 10, gainM: 1, startTime: "08:00", maxHours: 5, routeId: "R" }], posts: [], volunteers: [], team: [], origin: "mine", createdAt: 1,
  budget: { lines: [{ id: "l", a: 1 }], updatedAt: 5 }, planning: { tasks: [{ id: "t" }], updatedAt: 6 } } as unknown as EventModel;
const B = SECTIONS.budget.fields, P = SECTIONS.planning.fields, L = SECTIONS.logistique.fields;
const line = (v: number) => (e: EventModel) => ({ ...e, budget: { lines: [{ id: "l", a: v }], updatedAt: 99 } }) as unknown as EventModel;

describe("brouillon d'une rubrique", () => {
  it("comparaison indépendante de l'ordre des clés et de l'heure", () => {
    expect(stable({ a: 1, b: { c: 2, d: undefined }, updatedAt: 1 })).toBe(stable({ b: { c: 2 }, updatedAt: 2, a: 1 }));
    expect(stable({ x: { updatedAt: 1 } })).not.toBe(stable({ x: { updatedAt: 2 } }));
  });
  it("revenir à la valeur d'origine : plus rien en attente", () => {
    const d = editEvent(raw, null, B, line(2)); expect(d).not.toBeNull(); expect(editEvent(raw, d, B, line(1))).toBeNull();
  });
  it("chaque rubrique n'écrit que ses champs, même si l'événement a changé entre-temps", () => {
    const d = editEvent(raw, null, B, (e) => ({ ...line(2)(e), name: "ignoré", planning: undefined }))!;
    const later = { ...raw, name: "Nouveau nom", planning: { tasks: [{ id: "t2" }] } } as unknown as EventModel;
    expect(conflicts(later, d, B)).toBe(false);
    const out = merge(later, [], d).ev; expect(out.name).toBe("Nouveau nom"); expect(out.planning).toEqual(later.planning); expect(out.budget!.lines[0]).toEqual({ id: "l", a: 2 });
    expect(conflicts(line(3)(raw), d, B)).toBe(true); expect(conflicts(line(2)(raw), d, B)).toBe(false); expect(conflicts(later, editEvent(raw, null, P, (e) => ({ ...e, planning: undefined }))!, P)).toBe(true);
  });
  it("modification faite pendant l'envoi : elle seule reste en attente", () => {
    const sent = editEvent(raw, null, B, line(2))!, more = editEvent(raw, sent, B, line(3))!, saved = merge(raw, [], sent).ev;
    expect(rebase(saved, [], sent, B)).toBeNull(); expect(viewEvent(saved, rebase(saved, [], more, B)).budget!.lines[0]).toEqual({ id: "l", a: 3 });
  });
});

describe("logistique : postes et points des parcours", () => {
  const routes = [route("R", [poi("A", 10)])], ev = realignSaved();
  function realignSaved() { const d = editPois(raw, [route("R", [])], null, L, "R", [poi("A", 10)])!; return { ...merge(raw, [route("R", [])], d).ev }; }
  it("un point ajouté crée le poste, sans toucher aux données enregistrées", () => {
    const d = editPois(ev, routes, null, L, "R", [...routes[0].pois, poi("N", 30)])!;
    expect(viewEvent(ev, d).posts.map((p) => p.poiId)).toEqual(expect.arrayContaining(["A", "N"])); expect(routes[0].pois).toHaveLength(1); expect(ev.posts.some((p) => p.poiId === "N")).toBe(false);
    const m = merge(ev, routes, d); expect(m.routes.map((r) => r.id)).toEqual(["R"]); expect(m.routes[0].pois.map((p) => p.id)).toEqual(["A", "N"]);
    expect(editPois(ev, routes, d, L, "R", routes[0].pois)).toBeNull();
  });
  it("point ajouté ailleurs pendant l'édition : gardé", () => {
    const d = editPois(ev, routes, null, L, "R", [...routes[0].pois, poi("N", 30)])!, now = [route("R", [poi("A", 10), poi("Z", 50)])];
    const m = merge(ev, now, d); expect(m.routes[0].pois.map((p) => p.id).sort()).toEqual(["A", "N", "Z"]); expect(m.ev.posts.filter((p) => p.poiId).length).toBe(3);
  });
  it("point commun : modifié sur les deux parcours ; bénévole d'un poste supprimé remis à « non affecté »", () => {
    const c = poi("C", 20, { common: true }), two = [route("R", [c]), route("S", [c])];
    const d = editPois(ev, two, null, L, "R", [{ ...c, name: "Col" }])!; expect(merge(ev, two, d).routes.map((r) => r.pois[0].name)).toEqual(["Col", "Col"]);
    const post = ev.posts.find((p) => p.poiId === "A")!, withV = { ...ev, volunteers: [{ id: "v", name: "Lou", postId: post.id }] } as unknown as EventModel;
    expect(viewEvent(withV, editPois(withV, routes, null, L, "R", [])).volunteers[0].postId).toBe("");
  });
  it("sans brouillon, le réalignement ne crée aucune modification en attente", () => { expect(realign(ev, routes, null, L)).toBeNull(); });
});
