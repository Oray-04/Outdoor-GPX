import type { EventModel } from "./events";
import { timeline } from "./race-prep";

/**
 * Planning de l'organisation : tâches datées (début, échéance), sous-tâches, dépendances « fin → début »,
 * priorités, responsables et avancement. Enregistré avec l'événement.
 */
export type Priority = "basse" | "normale" | "haute" | "critique";
export type TaskState = "a-faire" | "en-cours" | "bloque" | "termine";
/** État affiché : l'état saisi, ou « en retard » si l'échéance est passée (tâche ni terminée ni bloquée). */
export type ShownState = TaskState | "retard";
export interface SubTask { id: string; label: string; done: boolean }
/** Commentaire du fil d'une tâche. `author` n'est renseigné que si l'identité est sûre ; sinon `initials` garde la mention d'origine. */
export interface TaskComment { id: string; text: string; author?: string; initials?: string; /** AAAA-MM-JJ ou date-heure ISO ; absente si inconnue */ date?: string; /** issu de l'ancienne description */ migrated?: boolean }
/** Pôle d'organisation : responsable, adjoints, membres. */
export interface Pole { id: string; name: string; lead?: string; deputies: string[]; members: string[] }
export interface PlanTask {
  id: string; title: string;
  /** ancienne description unique (schéma 1) : conservée telle quelle pour la réversibilité, affichée comme premier commentaire */
  description?: string;
  comments?: TaskComment[];
  /** motif obligatoire quand l'état est « bloquée » */
  blockedReason?: string;
  /** pôle (identifiant) */
  pole?: string;
  /** dates AAAA-MM-JJ ; l'échéance est incluse */
  start: string; end: string;
  state: TaskState; priority: Priority;
  /** avancement saisi (0–100), utilisé quand la tâche n'a pas de sous-tâches */
  progress: number;
  owner?: string; group?: string; milestone?: boolean;
  /** tâches qui doivent être terminées avant que celle-ci commence */
  deps: string[]; subtasks: SubTask[];
  /** valeur d'état d'origine non reconnue (import), conservée */
  stateRaw?: string;
  /** échéance d'origine antérieure au début (conservée ; la tâche est affichée sur un jour) */
  endRaw?: string;
  /** champs inconnus conservés tels quels (données importées par script, versions futures) */
  [extra: string]: unknown;
}
/** Version du schéma. 1 : tâches + groupes. 2 : état « bloquée », pôles, fil de commentaires, champs inconnus conservés. */
export const PLANNING_SCHEMA = 2;
export interface PlanningModel { v: number; tasks: PlanTask[]; groups: string[]; poles?: Pole[]; updatedAt?: number; /** version du schéma lu avant migration */ migratedFrom?: number; [extra: string]: unknown }

export const PRIORITY: Record<Priority, { label: string; rank: number }> = { critique: { label: "Critique", rank: 0 }, haute: { label: "Haute", rank: 1 }, normale: { label: "Normale", rank: 2 }, basse: { label: "Basse", rank: 3 } };
export const STATE_LABEL: Record<ShownState, string> = { "a-faire": "À faire", "en-cours": "En cours", bloque: "Bloquée", termine: "Terminée", retard: "En retard" };
export const TASK_STATES: TaskState[] = ["a-faire", "en-cours", "bloque", "termine"];
/** Les 8 pôles d'organisation (structure seule : responsables et membres à renseigner). */
export const DEFAULT_POLES: [string, string][] = [
  ["p1", "Direction / coordination"], ["p2", "Administratif / collectivités"], ["p3", "Parcours / balisage / environnement / course"], ["p4", "Sécurité / secours / circulation"],
  ["p5", "Budget / trésorerie / achats"], ["p6", "Sponsors / partenaires / subventions"], ["p7", "Communication / inscriptions / animation"], ["p8", "Bénévoles / logistique / ravitaillements"],
];
export const defaultPoles = (): Pole[] => DEFAULT_POLES.map(([id, name]) => ({ id, name, deputies: [], members: [] }));

let seq = 0;
export const pid = (p: string) => `${p}${Date.now().toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

// ── Dates (jours civils, sans fuseau) ──
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const toDay = (s: string) => { const [y, m, d] = s.split("-").map(Number); return Math.round(Date.UTC(y, m - 1, d) / 86400000); };
export const fromDay = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => fromDay(toDay(s) + n);
export const todayISO = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
/** Durée en jours, échéance incluse (une tâche d'un jour dure 1). */
export const duration = (t: Pick<PlanTask, "start" | "end">) => toDay(t.end) - toDay(t.start) + 1;

// ── États et avancement ──
export const progressOf = (t: PlanTask) => (t.state === "termine" ? 100 : t.subtasks.length ? Math.round((100 * t.subtasks.filter((s) => s.done).length) / t.subtasks.length) : Math.max(0, Math.min(100, Math.round(t.progress))));
export const isLate = (t: PlanTask, today = todayISO()) => t.state !== "termine" && t.end < today;
/** Avancement tel que saisi (sous-tâches cochées ou curseur), sans l'arrondi à 100 % des tâches terminées. */
export const rawProgress = (t: PlanTask) => (t.subtasks.length ? Math.round((100 * t.subtasks.filter((s) => s.done).length) / t.subtasks.length) : Math.max(0, Math.min(100, Math.round(t.progress))));
export type CoherenceIssue =
  | { kind: "termine-incomplet"; progress: number; message: string; fix: Partial<PlanTask>; action: string }
  | { kind: "complete-non-terminee"; progress: number; message: string; fix: { state: TaskState }; action: string }
  | { kind: "commencee-a-faire"; progress: number; message: string; fix: { state: TaskState }; action: string };
/**
 * Incohérences entre état et avancement, avec la correction proposée. Rien n'est appliqué automatiquement.
 * Règles : terminée = 100 % ; à 100 % → proposer « terminée » ; au-delà de 0 % sur « à faire » → proposer « en cours ».
 */
export function coherence(t: PlanTask): CoherenceIssue | null {
  const pr = rawProgress(t);
  if (t.state === "termine" && pr < 100) return { kind: "termine-incomplet", progress: pr, message: `Terminée mais avancement saisi à ${pr} %`, fix: t.subtasks.length ? { subtasks: t.subtasks.map((s) => ({ ...s, done: true })) } : { progress: 100 }, action: t.subtasks.length ? "Cocher toutes les sous-tâches" : "Mettre l'avancement à 100 %" };
  if (t.state !== "termine" && t.state !== "bloque" && pr >= 100) return { kind: "complete-non-terminee", progress: pr, message: "Avancement à 100 % mais tâche non terminée", fix: { state: "termine" }, action: "Passer à « Terminée »" };
  if (t.state === "a-faire" && pr > 0) return { kind: "commencee-a-faire", progress: pr, message: `« À faire » mais avancement à ${pr} %`, fix: { state: "en-cours" }, action: "Passer à « En cours »" };
  return null;
}
export const coherenceIssues = (m: PlanningModel) => m.tasks.map((t) => ({ task: t, issue: coherence(t) })).filter((x): x is { task: PlanTask; issue: CoherenceIssue } => !!x.issue);
/** Applique la correction proposée pour une tâche (action explicite de l'utilisateur). */
export function applyCoherenceFix(m: PlanningModel, id: string): PlanningModel {
  const t = m.tasks.find((x) => x.id === id), issue = t && coherence(t); if (!issue) return m;
  return "state" in issue.fix && issue.fix.state ? setState(m, id, issue.fix.state as TaskState) : patchTaskRaw(m, id, (x) => ({ ...x, ...issue.fix }));
}
export const shownState = (t: PlanTask, today = todayISO()): ShownState => (t.state === "bloque" || t.state === "termine" ? t.state : isLate(t, today) ? "retard" : t.state);
/** Avancement global : moyenne des avancements pondérée par la durée des tâches (les jalons comptent pour un jour). */
export function overallProgress(m: PlanningModel) {
  const w = m.tasks.reduce((s, t) => s + duration(t), 0);
  return w ? Math.round(m.tasks.reduce((s, t) => s + progressOf(t) * duration(t), 0) / w) : 0;
}
export function stateCounts(m: PlanningModel, today = todayISO()): Record<ShownState, number> {
  const c: Record<ShownState, number> = { "a-faire": 0, "en-cours": 0, bloque: 0, termine: 0, retard: 0 };
  for (const t of m.tasks) c[shownState(t, today)]++;
  return c;
}
/**
 * Compteurs détaillés : tâches par statut d'origine (hors jalons), avec le nombre en retard dans chacun ;
 * jalons comptés à part ; total des retards.
 */
export function detailedCounts(m: PlanningModel, today = todayISO()) {
  const byState = Object.fromEntries(TASK_STATES.map((s) => [s, { n: 0, late: 0 }])) as Record<TaskState, { n: number; late: number }>;
  const milestones = { total: 0, done: 0, late: 0 }; let late = 0, tasks = 0;
  for (const t of m.tasks) {
    const l = isLate(t, today);
    if (t.milestone) { milestones.total++; if (t.state === "termine") milestones.done++; if (l) milestones.late++; continue; }
    tasks++; byState[t.state].n++; if (l) { byState[t.state].late++; late++; }
  }
  return { byState, milestones, late, tasks };
}
/** Vue alternative de l'avancement : tâches terminées / total des tâches (jalons exclus). */
export function completionRatio(m: PlanningModel) { const ts = m.tasks.filter((t) => !t.milestone); const done = ts.filter((t) => t.state === "termine").length; return { done, total: ts.length, pct: ts.length ? Math.round((100 * done) / ts.length) : 0 }; }
/** Dépendances non respectées : la tâche commence avant la fin d'une tâche dont elle dépend. */
export function depConflicts(m: PlanningModel): { task: string; dep: string }[] {
  const by = new Map(m.tasks.map((t) => [t.id, t]));
  return m.tasks.flatMap((t) => t.deps.filter((d) => by.has(d) && toDay(t.start) <= toDay(by.get(d)!.end)).map((d) => ({ task: t.id, dep: d })));
}
/** Vrai si ajouter « taskId dépend de depId » créerait une boucle (ou si c'est la même tâche). */
export function wouldCycle(m: PlanningModel, taskId: string, depId: string): boolean {
  if (taskId === depId) return true;
  const by = new Map(m.tasks.map((t) => [t.id, t])), seen = new Set<string>(), stack = [depId];
  while (stack.length) { const id = stack.pop()!; if (id === taskId) return true; if (seen.has(id)) continue; seen.add(id); stack.push(...(by.get(id)?.deps ?? [])); }
  return false;
}
/** Prochaines échéances non terminées. */
export const upcoming = (m: PlanningModel, today = todayISO(), n = 3) => m.tasks.filter((t) => t.state !== "termine" && t.end >= today).sort((a, b) => a.end.localeCompare(b.end) || PRIORITY[a.priority].rank - PRIORITY[b.priority].rank).slice(0, n);

// ── Modifications ──
export const patchTask = (m: PlanningModel, id: string, p: Partial<PlanTask>): PlanningModel => ({ ...m, tasks: m.tasks.map((t) => (t.id === id ? normalizeTask({ ...t, ...p }) : t)) });
/** Garde des dates cohérentes : échéance jamais avant le début, jalon = un seul jour. */
function normalizeTask(t: PlanTask): PlanTask { let { start, end } = t; if (end < start) end = start; if (t.milestone) start = end; return { ...t, start, end }; }
export function addTask(m: PlanningModel, p: Partial<PlanTask> & { start: string }): { planning: PlanningModel; id: string } {
  const id = pid("t");
  const t: PlanTask = normalizeTask({ id, title: "Nouvelle tâche", state: "a-faire", priority: "normale", progress: 0, deps: [], subtasks: [], end: addDays(p.start, 2), ...p });
  return { planning: { ...m, tasks: [...m.tasks, t] }, id };
}
/** Supprime une tâche et les dépendances qui la visaient. */
export const removeTask = (m: PlanningModel, id: string): PlanningModel => ({ ...m, tasks: m.tasks.filter((t) => t.id !== id).map((t) => (t.deps.includes(id) ? { ...t, deps: t.deps.filter((d) => d !== id) } : t)) });
export function duplicateTask(m: PlanningModel, id: string): PlanningModel {
  const t = m.tasks.find((x) => x.id === id); if (!t) return m;
  const copy: PlanTask = { ...t, id: pid("t"), title: `${t.title} (copie)`, state: "a-faire", progress: 0, subtasks: t.subtasks.map((s) => ({ ...s, id: pid("s"), done: false })) };
  const tasks = [...m.tasks]; tasks.splice(tasks.indexOf(t) + 1, 0, copy); return { ...m, tasks };
}
/**
 * Décale une tâche de `delta` jours (déplacement de la barre). Avec `cascade`, les tâches qui en dépendent sont
 * repoussées juste ce qu'il faut pour commencer après sa fin (et ainsi de suite) ; elles ne sont jamais avancées.
 */
export function shiftTask(m: PlanningModel, id: string, delta: number, cascade = true): PlanningModel {
  if (!delta) return m;
  let tasks = m.tasks.map((t) => (t.id === id ? { ...t, start: addDays(t.start, delta), end: addDays(t.end, delta) } : t));
  return cascade ? { ...m, tasks: pushDependents(tasks, id) } : { ...m, tasks };
}
/** Change le début ou l'échéance (redimensionnement), puis repousse les dépendants si besoin. */
export function resizeTask(m: PlanningModel, id: string, edge: "start" | "end", date: string, cascade = true): PlanningModel {
  let tasks = m.tasks.map((t) => (t.id === id ? normalizeTask(edge === "start" ? { ...t, start: date > t.end ? t.end : date } : { ...t, end: date < t.start ? t.start : date }) : t));
  return cascade ? { ...m, tasks: pushDependents(tasks, id) } : { ...m, tasks };
}
function pushDependents(tasks: PlanTask[], from: string): PlanTask[] {
  const by = new Map(tasks.map((t) => [t.id, { ...t }])), queue = [from], guard = new Set<string>();
  while (queue.length) {
    const id = queue.shift()!, src = by.get(id)!; if (guard.has(id) && guard.size > tasks.length * 4) break; guard.add(id);
    for (const t of by.values()) if (t.deps.includes(id)) { const min = toDay(src.end) + 1, s = toDay(t.start); if (s < min) { const d = min - s; t.start = fromDay(s + d); t.end = fromDay(toDay(t.end) + d); queue.push(t.id); } }
  }
  return tasks.map((t) => by.get(t.id)!);
}
export function addDep(m: PlanningModel, taskId: string, depId: string): PlanningModel {
  if (wouldCycle(m, taskId, depId)) return m;
  return { ...m, tasks: m.tasks.map((t) => (t.id === taskId && !t.deps.includes(depId) ? { ...t, deps: [...t.deps, depId] } : t)) };
}
export const removeDep = (m: PlanningModel, taskId: string, depId: string): PlanningModel => ({ ...m, tasks: m.tasks.map((t) => (t.id === taskId ? { ...t, deps: t.deps.filter((d) => d !== depId) } : t)) });
/** Recale toutes les tâches qui commencent avant la fin d'une tâche dont elles dépendent. */
export function fixConflicts(m: PlanningModel): PlanningModel { let r = m; for (const t of m.tasks) r = { ...r, tasks: pushDependents(r.tasks, t.id) }; return r; }
export const moveTaskTo = (m: PlanningModel, id: string, targetId: string): PlanningModel => {
  if (id === targetId) return m; const t = m.tasks.find((x) => x.id === id), tg = m.tasks.find((x) => x.id === targetId); if (!t || !tg) return m;
  const rest = m.tasks.filter((x) => x.id !== id), i = rest.indexOf(tg), from = m.tasks.indexOf(t), to = m.tasks.indexOf(tg);
  rest.splice(from < to ? i + 1 : i, 0, { ...t, group: tg.group }); return { ...m, tasks: rest };
};
// sous-tâches
export const addSubtask = (m: PlanningModel, id: string, label: string): PlanningModel => patchTaskRaw(m, id, (t) => ({ ...t, subtasks: [...t.subtasks, { id: pid("s"), label, done: false }] }));
/** Coche / modifie une sous-tâche. L'état de la tâche n'est jamais changé automatiquement (voir `coherence`). */
export const patchSubtask = (m: PlanningModel, id: string, sid: string, p: Partial<SubTask>): PlanningModel => patchTaskRaw(m, id, (t) => ({ ...t, subtasks: t.subtasks.map((s) => (s.id === sid ? { ...s, ...p } : s)) }));
export const removeSubtask = (m: PlanningModel, id: string, sid: string): PlanningModel => patchTaskRaw(m, id, (t) => ({ ...t, subtasks: t.subtasks.filter((s) => s.id !== sid) }));
const patchTaskRaw = (m: PlanningModel, id: string, fn: (t: PlanTask) => PlanTask): PlanningModel => ({ ...m, tasks: m.tasks.map((t) => (t.id === id ? fn(t) : t)) });
/**
 * Changer l'état. « Terminée » met l'avancement à 100 %. « Bloquée » exige un motif (sinon rien ne change) ;
 * quitter « bloquée » retire le motif. L'avancement n'est jamais modifié pour les autres états.
 */
export function setState(m: PlanningModel, id: string, state: TaskState, reason?: string): PlanningModel {
  if (state === "bloque" && !reason?.trim()) return m;
  return patchTaskRaw(m, id, (t) => {
    const { blockedReason: _r, ...rest } = t; void _r;
    return { ...rest, state, ...(state === "bloque" ? { blockedReason: reason!.trim().slice(0, 500) } : {}), progress: state === "termine" ? 100 : t.progress };
  });
}
/** Tâches bloquées sans motif (données importées) : à compléter. */
export const blockedWithoutReason = (m: PlanningModel) => m.tasks.filter((t) => t.state === "bloque" && !t.blockedReason?.trim());
export const addGroup = (m: PlanningModel, name: string): PlanningModel => (m.groups.includes(name) || !name.trim() ? m : { ...m, groups: [...m.groups, name.trim()] });
export function renameGroup(m: PlanningModel, from: string, to: string): PlanningModel {
  const name = to.trim(); if (!name || m.groups.includes(name)) return m;
  return { ...m, groups: m.groups.map((g) => (g === from ? name : g)), tasks: m.tasks.map((t) => (t.group === from ? { ...t, group: name } : t)) };
}
export const removeGroup = (m: PlanningModel, name: string): PlanningModel => ({ ...m, groups: m.groups.filter((g) => g !== name), tasks: m.tasks.map((t) => (t.group === name ? { ...t, group: undefined } : t)) });

// ── Planning de départ : l'échéancier de la préparation, mis en tâches ──
const DEFAULT_GROUPS = ["Préparation", "Dernière ligne droite", "Jour J", "Après l'épreuve"];
/** Durée type (jours) avant l'échéance de chaque étape de l'échéancier. */
const LEAD: Record<string, number> = { secours: 21, budget: 14, autorisations: 30, dossier: 7, services: 7, presse: 7, essais: 3, balisage: 2, veille: 1, jour: 1, debalisage: 2, merci: 5 };
/** Enchaînements logiques de l'échéancier (accords et secours avant le dossier, balisage avant le jour J…). */
const LINKS: [string, string][] = [["dossier", "autorisations"], ["dossier", "secours"], ["veille", "balisage"], ["veille", "essais"], ["jour", "veille"], ["debalisage", "jour"], ["merci", "jour"]];
export function defaultPlanning(ev: Pick<EventModel, "date" | "prep">): PlanningModel {
  if (!ISO.test(ev.date)) return { v: PLANNING_SCHEMA, tasks: [], groups: [...DEFAULT_GROUPS], poles: defaultPoles() };
  const steps = timeline(ev.date, !!ev.prep?.multiDept), idOf = new Map<string, string>(), tasks: PlanTask[] = [];
  const day = toDay(ev.date);
  for (const s of steps) {
    if (!s.due) continue; const id = pid("t"); idOf.set(s.id, id);
    const end = s.due, start = s.id === "jour" ? end : addDays(end, -((LEAD[s.id] ?? 3) - 1)), d = toDay(end) - day;
    const group = d > 0 ? DEFAULT_GROUPS[3] : d === 0 ? DEFAULT_GROUPS[2] : d >= -30 ? DEFAULT_GROUPS[1] : DEFAULT_GROUPS[0];
    const note = [s.when, s.detail, s.indicative ? "Date indicative : seul l'ordre des étapes est donné par le guide." : ""].filter(Boolean).join("\n");
    tasks.push({ id, title: s.label, ...(note ? { comments: [{ id: `${id}-note`, text: note }] } : {}), start, end, state: ev.prep?.done?.includes(`t:${s.id}`) ? "termine" : "a-faire", priority: s.id === "dossier" || s.id === "secours" || s.id === "jour" ? "critique" : s.id === "autorisations" || s.id === "balisage" ? "haute" : "normale", progress: 0, group, milestone: s.id === "jour", deps: [], subtasks: [] });
  }
  for (const [t, dep] of LINKS) { const a = tasks.find((x) => x.id === idOf.get(t)), b = idOf.get(dep); if (a && b) a.deps.push(b); }
  // le jour J est déjà un jalon : on ne crée pas de doublon
  return { v: PLANNING_SCHEMA, tasks, groups: [...DEFAULT_GROUPS], poles: defaultPoles() };
}

// ── Nettoyage et migration (données synchronisées, importées par script, anciennes versions) ──
const KNOWN_TASK_KEYS = new Set(["id", "title", "description", "comments", "blockedReason", "pole", "start", "end", "state", "priority", "progress", "owner", "group", "milestone", "deps", "subtasks", "stateRaw", "endRaw"]);
const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** État à partir d'un code ou d'un libellé (« Terminé », « en cours », « Bloquée »…). */
export function parseState(v: unknown): TaskState | null {
  if (typeof v !== "string") return null; const f = fold(v);
  if (["a faire", "afaire", "todo", "a realiser", "non commence", "pas commence", "prevu"].includes(f)) return "a-faire";
  if (["en cours", "encours", "in progress", "commence", "demarre"].includes(f)) return "en-cours";
  if (["bloque", "bloquee", "blocked", "en attente bloque"].includes(f)) return "bloque";
  if (["termine", "terminee", "fait", "faite", "done", "realise", "realisee", "clos", "cloture"].includes(f)) return "termine";
  return null;
}
/** Priorité à partir d'un code ou d'un libellé (« Moyenne » = normale, « Urgente » = critique…). */
export function parsePriority(v: unknown): Priority | null {
  if (typeof v !== "string") return null; const f = fold(v);
  if (["basse", "faible", "low", "mineure"].includes(f)) return "basse";
  if (["normale", "moyenne", "medium", "normal", "standard"].includes(f)) return "normale";
  if (["haute", "elevee", "high", "importante", "forte"].includes(f)) return "haute";
  if (["critique", "urgente", "urgent", "critical", "tres haute", "bloquante", "max"].includes(f)) return "critique";
  return null;
}
const jsonSafe = (v: unknown) => { try { return JSON.parse(JSON.stringify(v)) as unknown; } catch { return undefined; } };
function normalizeComment(c: unknown): TaskComment | null {
  if (!c || typeof c !== "object") return null; const r = c as Partial<TaskComment>;
  const text = typeof r.text === "string" ? r.text.slice(0, 8000) : ""; if (!text.trim()) return null;
  return { id: typeof r.id === "string" ? r.id : pid("c"), text, ...(typeof r.author === "string" && r.author ? { author: r.author.slice(0, 80) } : {}), ...(typeof r.initials === "string" && r.initials ? { initials: r.initials.slice(0, 6) } : {}), ...(typeof r.date === "string" && /^\d{4}-\d{2}-\d{2}/.test(r.date) ? { date: r.date.slice(0, 25) } : {}), ...(r.migrated ? { migrated: true } : {}) };
}
function normalizeOne(t: PlanTask): PlanTask {
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(t)) if (!KNOWN_TASK_KEYS.has(k)) { const j = jsonSafe(v); if (j !== undefined) extra[k] = j; }
  const parsed = TASK_STATES.includes(t.state) ? t.state : parseState(t.state);
  const stateRaw = !parsed && typeof t.state === "string" && t.state ? t.state.slice(0, 40) : typeof t.stateRaw === "string" ? t.stateRaw : undefined;
  const description = typeof t.description === "string" && t.description ? t.description.slice(0, 8000) : undefined;
  // échéance antérieure au début (données importées) : affichée sur un jour, valeur d'origine conservée
  const endRaw = typeof t.endRaw === "string" ? t.endRaw : t.end < t.start ? t.end : undefined;
  let comments = (Array.isArray(t.comments) ? t.comments : []).map(normalizeComment).filter((c): c is TaskComment => !!c);
  // schéma 1 → 2 : l'ancienne description devient le premier commentaire (elle reste aussi stockée telle quelle)
  if (description && !comments.some((c) => c.migrated)) comments = [{ id: `${t.id}-desc`, text: description, migrated: true }, ...comments];
  return normalizeTask({
    ...extra,
    id: t.id, title: String(t.title ?? "").slice(0, 160), ...(description ? { description } : {}), ...(comments.length ? { comments } : {}),
    start: t.start, end: t.end,
    state: parsed ?? "a-faire", ...(stateRaw ? { stateRaw } : {}), ...(endRaw ? { endRaw } : {}),
    ...(typeof t.blockedReason === "string" && t.blockedReason ? { blockedReason: t.blockedReason.slice(0, 500) } : {}),
    priority: t.priority in PRIORITY ? t.priority : parsePriority(t.priority) ?? "normale",
    progress: Number.isFinite(Number(t.progress)) ? Math.max(0, Math.min(100, Number(t.progress))) : 0,
    ...(typeof t.owner === "string" && t.owner ? { owner: t.owner.slice(0, 80) } : {}), ...(typeof t.group === "string" && t.group ? { group: t.group.slice(0, 60) } : {}),
    ...(typeof t.pole === "string" && t.pole ? { pole: t.pole.slice(0, 40) } : {}), ...(t.milestone ? { milestone: true } : {}),
    deps: (Array.isArray(t.deps) ? t.deps : []).filter((d): d is string => typeof d === "string"),
    subtasks: (Array.isArray(t.subtasks) ? t.subtasks : []).filter((x): x is SubTask => !!x && typeof x.id === "string").map((x) => ({ id: x.id, label: String(x.label ?? "").slice(0, 200), done: !!x.done })),
  });
}
function normalizePole(x: unknown): Pole | null {
  if (!x || typeof x !== "object") return null; const r = x as Partial<Pole>; if (typeof r.id !== "string" || typeof r.name !== "string") return null;
  const names = (a: unknown) => (Array.isArray(a) ? a : []).filter((n): n is string => typeof n === "string" && !!n.trim()).map((n) => n.slice(0, 80));
  return { id: r.id, name: r.name.slice(0, 80), ...(typeof r.lead === "string" && r.lead ? { lead: r.lead.slice(0, 80) } : {}), deputies: names(r.deputies), members: names(r.members) };
}
/**
 * Lit un planning quelle que soit sa version et renvoie le schéma courant, sans rien perdre :
 * champs inconnus conservés, état non reconnu gardé dans `stateRaw`, description gardée et reprise en commentaire.
 */
export function normalizePlanning(raw: unknown): PlanningModel | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Partial<PlanningModel>, from = typeof r.v === "number" ? r.v : 1;
  const extra: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (!["v", "tasks", "groups", "poles", "updatedAt", "migratedFrom"].includes(k)) { const j = jsonSafe(v); if (j !== undefined) extra[k] = j; }
  const groups = (Array.isArray(r.groups) ? r.groups : []).filter((g): g is string => typeof g === "string").map((g) => g.slice(0, 60));
  const tasks = (Array.isArray(r.tasks) ? r.tasks : []).filter((t): t is PlanTask => !!t && typeof t.id === "string" && ISO.test(t.start) && ISO.test(t.end)).map(normalizeOne);
  const ids = new Set(tasks.map((t) => t.id));
  for (const t of tasks) t.deps = t.deps.filter((d) => ids.has(d) && d !== t.id);
  const poles = Array.isArray(r.poles) ? r.poles.map(normalizePole).filter((x): x is Pole => !!x) : defaultPoles();
  return { ...extra, v: PLANNING_SCHEMA, tasks, groups, poles, updatedAt: typeof r.updatedAt === "number" ? r.updatedAt : undefined, ...(from < PLANNING_SCHEMA ? { migratedFrom: from } : typeof r.migratedFrom === "number" ? { migratedFrom: r.migratedFrom } : {}) };
}
/** Bilan d'une migration : ce qui est conservé, ce qui a été repris (affiché après la première ouverture). */
export function migrationReport(raw: unknown, m: PlanningModel) {
  const r = (raw ?? {}) as { v?: number; tasks?: unknown[]; groups?: unknown[] };
  const rawTasks = Array.isArray(r.tasks) ? r.tasks as Partial<PlanTask>[] : [];
  return {
    from: typeof r.v === "number" ? r.v : 1, to: PLANNING_SCHEMA,
    tasksBefore: rawTasks.length, tasksAfter: m.tasks.length, groupsBefore: Array.isArray(r.groups) ? r.groups.length : 0, groupsAfter: m.groups.length,
    rejected: rawTasks.filter((t) => !t || typeof t.id !== "string" || !ISO.test(String(t.start)) || !ISO.test(String(t.end))).map((t) => String(t?.title ?? t?.id ?? "?")),
    descriptionsToComments: m.tasks.filter((t) => t.comments?.some((c) => c.migrated)).length,
    unknownStates: m.tasks.filter((t) => t.stateRaw).map((t) => `${t.title} (« ${t.stateRaw} »)`),
    extraFields: [...new Set(m.tasks.flatMap((t) => Object.keys(t).filter((k) => !KNOWN_TASK_KEYS.has(k))))],
    deps: m.tasks.reduce((s, t) => s + t.deps.length, 0), depsBefore: rawTasks.reduce((s, t) => s + (Array.isArray(t?.deps) ? t.deps.length : 0), 0),
  };
}
export const planningOf = (ev: Pick<EventModel, "date" | "prep" | "planning">): PlanningModel => normalizePlanning(ev.planning) ?? defaultPlanning(ev);
/** Personnes proposées comme responsables : équipe d'organisation puis bénévoles. */
export const ownerSuggestions = (ev: Pick<EventModel, "team" | "volunteers">) => [...new Set([...ev.team.map((m) => m.name), ...ev.volunteers.map((v) => v.name)].filter(Boolean))];

// ── Fil de commentaires ──
export function addComment(m: PlanningModel, id: string, c: { text: string; author?: string; date?: string }): PlanningModel {
  const text = c.text.trim(); if (!text) return m;
  return patchTaskRaw(m, id, (t) => ({ ...t, comments: [...(t.comments ?? []), { id: pid("c"), text: text.slice(0, 8000), ...(c.author?.trim() ? { author: c.author.trim().slice(0, 80) } : {}), date: c.date ?? new Date().toISOString().slice(0, 16) }] }));
}
export const patchComment = (m: PlanningModel, id: string, cid: string, p: Partial<TaskComment>): PlanningModel => patchTaskRaw(m, id, (t) => ({ ...t, comments: (t.comments ?? []).map((c) => (c.id === cid ? { ...c, ...p } : c)) }));
/** Supprime un commentaire. Supprimer le commentaire issu de l'ancienne description efface aussi celle-ci (sinon il réapparaîtrait). */
export const removeComment = (m: PlanningModel, id: string, cid: string): PlanningModel => patchTaskRaw(m, id, (t) => {
  const c = (t.comments ?? []).find((x) => x.id === cid), comments = (t.comments ?? []).filter((x) => x.id !== cid);
  const { description: _d, ...rest } = t; void _d;
  return { ...(c?.migrated ? rest : t), comments };
});
/** Initiales en tête de commentaire (« MB : … », « PV - … »), ou déjà notées sur le commentaire. */
export function commentInitials(c: TaskComment): string | null {
  if (c.initials) return c.initials.toUpperCase();
  const m = c.text.match(/^\s*\[?([A-ZÀ-Ý]{2,3})\]?\s*[:\-–—]\s/); return m ? m[1] : null;
}
/**
 * Personne correspondant à des initiales, seulement si l'identité est sûre : une et une seule personne connue
 * (pôles, équipe, responsables) a ces initiales. Sinon null : les initiales restent affichées telles quelles.
 */
export function resolveInitials(ini: string, people: string[]): string | null {
  const norm = (n: string) => n.replace(/\s+/g, " ").trim().split(" ").filter((w) => /^\p{L}/u.test(w)).map((w) => w[0]!.toUpperCase()).join("");
  const cands = [...new Set(people.map((p) => p.replace(/\s+/g, " ").trim()).filter((p) => p.includes(" ") && norm(p) === ini.toUpperCase()))];
  return cands.length === 1 ? cands[0] : null;
}

// ── Date de l'épreuve (event.date) ──
const JOUR_J = /\bjour\s*-?\s*j\b/i;
/** Tâche « Jour J » : groupe ou titre « Jour J », ou jalon du jour de l'épreuve du planning type. */
export const isRaceDayTask = (t: PlanTask) => JOUR_J.test(t.group ?? "") || JOUR_J.test(t.title) || /^jour de l['’]épreuve/i.test(t.title);
/** Tâches « Jour J » dont l'échéance n'est pas le jour de l'épreuve. */
export function raceDayMismatches(m: PlanningModel, eventDate: string): PlanTask[] {
  if (!ISO.test(eventDate)) return [];
  return m.tasks.filter((t) => isRaceDayTask(t) && t.end !== eventDate);
}
/** Aligne des tâches sur le jour de l'épreuve : l'échéance devient ce jour, la durée est conservée (dépendants repoussés si besoin). */
export function alignToRaceDay(m: PlanningModel, ids: string[], eventDate: string): PlanningModel {
  if (!ISO.test(eventDate)) return m;
  let r = m; for (const id of ids) { const t = r.tasks.find((x) => x.id === id); if (t) r = shiftTask(r, id, toDay(eventDate) - toDay(t.end)); }
  return r;
}
/** Semaine de course : du J−7 au jour J inclus. Vrai si la tâche a lieu, même en partie, dans cette période. */
export function inRaceWeek(t: PlanTask, eventDate: string): boolean {
  if (!ISO.test(eventDate)) return false; const j = toDay(eventDate);
  return toDay(t.start) <= j && toDay(t.end) >= j - 7;
}

// ── Dépendances : propositions et contrôles ──
const foldT = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
/** Enchaînements types (avant → après), reconnus dans les titres. */
const LOGICAL_PAIRS: [RegExp, RegExp, string][] = [
  [/\bdevis\b/, /\b(commande|commander|achat|acheter|bon de commande)\b/, "devis avant commande"],
  [/\b(commande|commander)\b/, /\b(livraison|reception|recuperer|recuperation|retrait)\b/, "commande avant livraison"],
  [/\b(demande|dossier|deposer|depot)\b/, /\b(autorisation|arrete|accord|recepisse|avis)\b/, "demande avant autorisation"],
  [/\bbalisage\b/, /\bdebalisage\b/, "balisage avant débalisage"],
  [/\b(recrut|appel aux benevoles|recherche de benevoles)/, /\b(affectation|planning des benevoles|briefing|brief)\b/, "recrutement avant affectation des bénévoles"],
  [/\b(convention|contrat|partenariat)\b/, /\b(signature|versement|paiement|facture)\b/, "convention avant paiement"],
  [/\bouverture des inscriptions\b/, /\bcloture des inscriptions\b/, "ouverture avant clôture des inscriptions"],
  [/\breconnaissance\b/, /\b(balisage|trace definitif)\b/, "reconnaissance avant balisage"],
];
/** Vrai si `taskId` dépend déjà, directement ou non, de `depId`. */
function dependsOn(m: PlanningModel, taskId: string, depId: string): boolean {
  const by = new Map(m.tasks.map((t) => [t.id, t])), seen = new Set<string>(), stack = [...(by.get(taskId)?.deps ?? [])];
  while (stack.length) { const id = stack.pop()!; if (id === depId) return true; if (seen.has(id)) continue; seen.add(id); stack.push(...(by.get(id)?.deps ?? [])); }
  return false;
}
export interface DepSuggestion { task: string; dep: string; reason: string; scope: string }
/**
 * Dépendances proposées — jamais créées automatiquement : enchaînements types reconnus dans les titres entre tâches
 * d'un même pôle (à défaut, d'un même groupe), puis, au sein d'un pôle, enchaînement chronologique (la tâche précédente
 * se termine avant le début de la suivante). Seules les propositions compatibles avec les dates sont faites.
 */
export function suggestDeps(m: PlanningModel): DepSuggestion[] {
  const scopeOf = (t: PlanTask) => (t.pole ? `pole:${t.pole}` : t.group ? `groupe:${t.group}` : "");
  const scopes = new Map<string, PlanTask[]>();
  for (const t of m.tasks) { const k = scopeOf(t); if (k) scopes.set(k, [...(scopes.get(k) ?? []), t]); }
  const out: DepSuggestion[] = [], seen = new Set<string>();
  const push = (a: PlanTask, b: PlanTask, reason: string, scope: string) => {
    const key = `${b.id}|${a.id}`; if (seen.has(key) || a.id === b.id || toDay(a.end) >= toDay(b.start) || dependsOn(m, b.id, a.id) || wouldCycle(m, b.id, a.id)) return;
    seen.add(key); out.push({ task: b.id, dep: a.id, reason, scope });
  };
  for (const [scope, ts] of scopes) {
    for (const a of ts) for (const b of ts) for (const [ra, rb, why] of LOGICAL_PAIRS) if (ra.test(foldT(a.title)) && rb.test(foldT(b.title)) && !(rb.test(foldT(a.title)) && ra.test(foldT(b.title)))) push(a, b, why, scope);
    // enchaînement chronologique : seulement au sein d'un pôle (les groupes libres sont trop hétérogènes)
    if (!scope.startsWith("pole:")) continue;
    const sorted = [...ts].filter((t) => !t.milestone).sort((x, y) => x.start.localeCompare(y.start) || x.end.localeCompare(y.end));
    for (let i = 1; i < sorted.length; i++) { const b = sorted[i]; if (b.deps.length) continue; const prev = sorted.slice(0, i).filter((a) => toDay(a.end) < toDay(b.start)).at(-1); if (prev) push(prev, b, "tâche précédente du même pôle (se termine avant le début)", scope); }
  }
  return out;
}
export type DepIssueKind = "chevauchement" | "boucle" | "terminee-avant-prealable" | "prealable-bloque";
export interface DepIssue { task: string; dep: string; kind: DepIssueKind; message: string; severity: "impossible" | "incoherent" }
/**
 * Dépendances impossibles (la tâche commence avant la fin de sa tâche préalable, ou boucle) ou incohérentes
 * (tâche terminée alors que sa tâche préalable ne l'est pas ; tâche préalable bloquée).
 */
export function depIssues(m: PlanningModel): DepIssue[] {
  const by = new Map(m.tasks.map((t) => [t.id, t])), out: DepIssue[] = [];
  for (const t of m.tasks) for (const d of t.deps) {
    const a = by.get(d); if (!a) continue;
    if (dependsOn(m, d, t.id)) out.push({ task: t.id, dep: d, kind: "boucle", severity: "impossible", message: `« ${t.title} » et « ${a.title} » dépendent l'une de l'autre (boucle)` });
    else if (toDay(t.start) <= toDay(a.end)) out.push({ task: t.id, dep: d, kind: "chevauchement", severity: "impossible", message: `« ${t.title} » commence le ${t.start.split("-").reverse().join("/")}, avant la fin de « ${a.title} » (${a.end.split("-").reverse().join("/")})` });
    if (t.state === "termine" && a.state !== "termine") out.push({ task: t.id, dep: d, kind: "terminee-avant-prealable", severity: "incoherent", message: `« ${t.title} » est terminée alors que « ${a.title} », qui doit la précéder, ne l'est pas` });
    if (a.state === "bloque" && t.state !== "termine") out.push({ task: t.id, dep: d, kind: "prealable-bloque", severity: "incoherent", message: `« ${t.title} » attend « ${a.title} », bloquée${a.blockedReason ? ` (${a.blockedReason})` : ""}` });
  }
  return out;
}

// ── Anomalies de dates ──
/** Années plausibles autour de l'épreuve : de 3 ans avant à 2 ans après (à défaut, autour de l'année en cours). */
export function plausibleYears(eventDate: string, now = new Date()): [number, number] { const y = ISO.test(eventDate) ? Number(eventDate.slice(0, 4)) : now.getFullYear(); return [y - 3, y + 2]; }
export interface DateAnomaly { task: PlanTask; message: string }
/** Dates aberrantes (année hors de la période plausible) et échéances antérieures au début. */
export function dateAnomalies(m: PlanningModel, eventDate: string): DateAnomaly[] {
  const [y0, y1] = plausibleYears(eventDate), out: DateAnomaly[] = [], fr = (d: string) => d.split("-").reverse().join("/");
  for (const t of m.tasks) {
    const bad = [t.start, t.end].filter((d) => { const y = Number(d.slice(0, 4)); return y < y0 || y > y1; });
    if (bad.length) out.push({ task: t, message: `« ${t.title} » : ${[...new Set(bad)].map(fr).join(" et ")}, année inhabituelle (attendu ${y0}–${y1})` });
    if (t.endRaw) out.push({ task: t, message: `« ${t.title} » : échéance d'origine ${fr(t.endRaw)} antérieure au début ${fr(t.start)}` });
  }
  return out;
}
