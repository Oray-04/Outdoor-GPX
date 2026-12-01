import type { EventModel } from "./events";
import { timeline } from "./race-prep";

/**
 * Planning de l'organisation : tâches datées (début, échéance), sous-tâches, dépendances « fin → début »,
 * priorités, responsables et avancement. Enregistré avec l'événement.
 */
export type Priority = "basse" | "normale" | "haute" | "critique";
export type TaskState = "a-faire" | "en-cours" | "termine";
/** État affiché : l'état saisi, ou « en retard » si l'échéance est passée sans que la tâche soit terminée. */
export type ShownState = TaskState | "retard";
export interface SubTask { id: string; label: string; done: boolean }
export interface PlanTask {
  id: string; title: string; description?: string;
  /** dates AAAA-MM-JJ ; l'échéance est incluse */
  start: string; end: string;
  state: TaskState; priority: Priority;
  /** avancement saisi (0–100), utilisé quand la tâche n'a pas de sous-tâches */
  progress: number;
  owner?: string; group?: string; milestone?: boolean;
  /** tâches qui doivent être terminées avant que celle-ci commence */
  deps: string[]; subtasks: SubTask[];
}
export interface PlanningModel { v: 1; tasks: PlanTask[]; groups: string[]; updatedAt?: number }

export const PRIORITY: Record<Priority, { label: string; rank: number }> = { critique: { label: "Critique", rank: 0 }, haute: { label: "Haute", rank: 1 }, normale: { label: "Normale", rank: 2 }, basse: { label: "Basse", rank: 3 } };
export const STATE_LABEL: Record<ShownState, string> = { "a-faire": "À faire", "en-cours": "En cours", termine: "Terminée", retard: "En retard" };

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
export const shownState = (t: PlanTask, today = todayISO()): ShownState => (t.state !== "termine" && t.end < today ? "retard" : t.state);
/** Avancement global : moyenne des avancements pondérée par la durée des tâches (les jalons comptent pour un jour). */
export function overallProgress(m: PlanningModel) {
  const w = m.tasks.reduce((s, t) => s + duration(t), 0);
  return w ? Math.round(m.tasks.reduce((s, t) => s + progressOf(t) * duration(t), 0) / w) : 0;
}
export function stateCounts(m: PlanningModel, today = todayISO()): Record<ShownState, number> {
  const c: Record<ShownState, number> = { "a-faire": 0, "en-cours": 0, termine: 0, retard: 0 };
  for (const t of m.tasks) c[shownState(t, today)]++;
  return c;
}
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
export const patchSubtask = (m: PlanningModel, id: string, sid: string, p: Partial<SubTask>): PlanningModel => patchTaskRaw(m, id, (t) => {
  const subtasks = t.subtasks.map((s) => (s.id === sid ? { ...s, ...p } : s)), all = subtasks.length > 0 && subtasks.every((s) => s.done);
  // cocher la dernière sous-tâche termine la tâche ; en décocher une la remet en cours
  return { ...t, subtasks, state: all ? "termine" : t.state === "termine" ? "en-cours" : subtasks.some((s) => s.done) && t.state === "a-faire" ? "en-cours" : t.state };
});
export const removeSubtask = (m: PlanningModel, id: string, sid: string): PlanningModel => patchTaskRaw(m, id, (t) => ({ ...t, subtasks: t.subtasks.filter((s) => s.id !== sid) }));
const patchTaskRaw = (m: PlanningModel, id: string, fn: (t: PlanTask) => PlanTask): PlanningModel => ({ ...m, tasks: m.tasks.map((t) => (t.id === id ? fn(t) : t)) });
/** Changer l'état : « terminée » met l'avancement à 100 %, « à faire » le remet à 0 si rien n'était coché. */
export function setState(m: PlanningModel, id: string, state: TaskState): PlanningModel {
  return patchTaskRaw(m, id, (t) => ({ ...t, state, progress: state === "termine" ? 100 : state === "a-faire" && !t.subtasks.some((s) => s.done) ? 0 : t.progress === 100 ? 50 : t.progress }));
}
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
  if (!ISO.test(ev.date)) return { v: 1, tasks: [], groups: [...DEFAULT_GROUPS] };
  const steps = timeline(ev.date, !!ev.prep?.multiDept), idOf = new Map<string, string>(), tasks: PlanTask[] = [];
  const day = toDay(ev.date);
  for (const s of steps) {
    if (!s.due) continue; const id = pid("t"); idOf.set(s.id, id);
    const end = s.due, start = s.id === "jour" ? end : addDays(end, -((LEAD[s.id] ?? 3) - 1)), d = toDay(end) - day;
    const group = d > 0 ? DEFAULT_GROUPS[3] : d === 0 ? DEFAULT_GROUPS[2] : d >= -30 ? DEFAULT_GROUPS[1] : DEFAULT_GROUPS[0];
    tasks.push({ id, title: s.label, description: [s.when, s.detail, s.indicative ? "Date indicative : seul l'ordre des étapes est donné par le guide." : ""].filter(Boolean).join("\n"), start, end, state: "a-faire", priority: s.id === "dossier" || s.id === "secours" || s.id === "jour" ? "critique" : s.id === "autorisations" || s.id === "balisage" ? "haute" : "normale", progress: 0, group, milestone: s.id === "jour", deps: [], subtasks: [] });
  }
  for (const [t, dep] of LINKS) { const a = tasks.find((x) => x.id === idOf.get(t)), b = idOf.get(dep); if (a && b) a.deps.push(b); }
  // le jour J est déjà un jalon : on ne crée pas de doublon
  return { v: 1, tasks, groups: [...DEFAULT_GROUPS] };
}

// ── Nettoyage (données synchronisées) ──
export function normalizePlanning(raw: unknown): PlanningModel | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Partial<PlanningModel>, groups = (Array.isArray(r.groups) ? r.groups : []).filter((g): g is string => typeof g === "string").map((g) => g.slice(0, 60));
  const tasks = (Array.isArray(r.tasks) ? r.tasks : []).filter((t): t is PlanTask => !!t && typeof t.id === "string" && ISO.test(t.start) && ISO.test(t.end)).map((t) => normalizeTask({
    id: t.id, title: String(t.title ?? "").slice(0, 160), ...(typeof t.description === "string" ? { description: t.description.slice(0, 4000) } : {}), start: t.start, end: t.end,
    state: (["a-faire", "en-cours", "termine"] as const).includes(t.state) ? t.state : "a-faire", priority: t.priority in PRIORITY ? t.priority : "normale",
    progress: Number.isFinite(t.progress) ? Math.max(0, Math.min(100, t.progress)) : 0,
    ...(typeof t.owner === "string" && t.owner ? { owner: t.owner.slice(0, 80) } : {}), ...(typeof t.group === "string" && t.group ? { group: t.group.slice(0, 60) } : {}), ...(t.milestone ? { milestone: true } : {}),
    deps: (Array.isArray(t.deps) ? t.deps : []).filter((d): d is string => typeof d === "string"),
    subtasks: (Array.isArray(t.subtasks) ? t.subtasks : []).filter((s): s is SubTask => !!s && typeof s.id === "string").map((s) => ({ id: s.id, label: String(s.label ?? "").slice(0, 200), done: !!s.done })),
  }));
  const ids = new Set(tasks.map((t) => t.id));
  for (const t of tasks) t.deps = t.deps.filter((d) => ids.has(d) && d !== t.id);
  return { v: 1, tasks, groups, updatedAt: typeof r.updatedAt === "number" ? r.updatedAt : undefined };
}
export const planningOf = (ev: Pick<EventModel, "date" | "prep" | "planning">): PlanningModel => normalizePlanning(ev.planning) ?? defaultPlanning(ev);
/** Personnes proposées comme responsables : équipe d'organisation puis bénévoles. */
export const ownerSuggestions = (ev: Pick<EventModel, "team" | "volunteers">) => [...new Set([...ev.team.map((m) => m.name), ...ev.volunteers.map((v) => v.name)].filter(Boolean))];
