import { PRIORITY, isLate, toDay, todayISO, type PlanTask } from "./planning";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** Tâches à traiter en premier : en retard, bloquées, puis par priorité et échéance. */
export function priorityTasks(tasks: PlanTask[], today = todayISO(), n = 3): PlanTask[] {
  const score = (t: PlanTask) => (isLate(t, today) ? 0 : t.state === "bloque" ? 1 : 2) * 10 + PRIORITY[t.priority].rank;
  return tasks.filter((t) => t.state !== "termine" && !t.milestone).sort((a, b) => score(a) - score(b) || a.end.localeCompare(b.end)).slice(0, n);
}
/** Jalons de la frise : tâches importantes non terminées d'ici le jour J, espacées pour rester lisibles. */
export function frieze(tasks: PlanTask[], today: string, eventDate: string, max = 4) {
  if (!ISO.test(eventDate) || eventDate <= today) return [];
  const span = toDay(eventDate) - toDay(today), out: { t: PlanTask; x: number }[] = [];
  const cands = tasks.filter((t) => t.state !== "termine" && t.end >= today && t.end < eventDate && (t.milestone || t.priority === "critique" || t.priority === "haute"))
    .sort((a, b) => PRIORITY[a.priority].rank - PRIORITY[b.priority].rank || a.end.localeCompare(b.end));
  for (const t of cands) { const x = (100 * (toDay(t.end) - toDay(today))) / span; if (x < 8 || x > 90) continue; if (out.every((o) => Math.abs(o.x - x) >= 15)) out.push({ t, x }); if (out.length >= max) break; }
  return out.sort((a, b) => a.x - b.x);
}

