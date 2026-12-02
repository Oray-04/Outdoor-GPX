import { coherence, normalizePlanning, parsePriority, parseState, PLANNING_SCHEMA, PRIORITY, STATE_LABEL, pid, type PlanTask, type PlanningModel, type Priority, type TaskState } from "./planning";
import { cleanName, fold } from "./planning-people";
import { fromExcelSerial, type XCell, type XSheet } from "./xlsx";
import type { Grid } from "./budget-import";

/**
 * Import et export du planning : CSV / XLSX avec correspondance des colonnes, aperçu et rapport par ligne ;
 * sauvegarde / restauration JSON complète.
 */
export type PField = "title" | "pole" | "group" | "owner" | "start" | "end" | "state" | "priority" | "progress" | "milestone" | "comment" | "blockedReason" | "deps";
export const PFIELDS: Record<PField, string> = { title: "Tâche", pole: "Pôle", group: "Groupe", owner: "Responsable", start: "Début", end: "Échéance", state: "Statut", priority: "Priorité", progress: "Avancement", milestone: "Jalon", comment: "Commentaire", blockedReason: "Motif de blocage", deps: "Dépend de" };
export type PMap = Partial<Record<PField, number>>;
const HEAD: [PField, RegExp][] = [
  ["blockedReason", /\b(motif|raison du blocage|blocage)\b/],
  ["deps", /\b(depend|predecesseur|apres|prerequis|precede par)/],
  ["start", /\b(debut|date de debut|demarrage|start|commence)/],
  ["end", /\b(echeance|fin|date de fin|date limite|deadline|pour le|date butoir|end)\b/],
  ["progress", /\b(avancement|progression|progres|realise|pourcentage|progress)\b/],
  ["state", /\b(statut|etat|status)\b/],
  ["priority", /\b(priorite|urgence|importance|priority)\b/],
  ["milestone", /\b(jalon|milestone)\b/],
  ["pole", /\b(pole|commission)\b/],
  ["owner", /\b(responsable|pilote|porteur|referent|qui|assigne|owner)\b/],
  ["group", /\b(groupe|categorie|rubrique|theme|domaine|phase|section)\b/],
  ["comment", /\b(commentaires?|notes?|description|remarques?|observations?|details?)\b/],
  ["title", /\b(taches?|actions?|intitule|libelle|titre|quoi|objet|activite)\b/],
];
/** Ligne d'en-tête et colonnes reconnues (première ligne contenant au moins deux intitulés connus). */
export function guessPlanningColumns(grid: Grid): { headerRow: number; map: PMap } {
  for (let r = 0; r < Math.min(grid.length, 15); r++) {
    const map: PMap = {}; let hits = 0;
    (grid[r] ?? []).forEach((c, i) => { const h = fold(c?.text ?? ""); if (!h || h.length > 40) return; for (const [f, re] of HEAD) if (map[f] == null && re.test(h)) { map[f] = i; hits++; break; } });
    if (hits >= 2 && (map.title != null || map.end != null)) {
      if (map.title == null) { const free = (grid[r] ?? []).findIndex((c, i) => c?.text && !Object.values(map).includes(i)); if (free >= 0) map.title = free; }
      return { headerRow: r, map };
    }
  }
  return { headerRow: -1, map: { title: 0, end: 1 } };
}

// ── Valeurs ──
const pad = (n: number) => String(n).padStart(2, "0");
const validDate = (y: number, m: number, d: number) => { const dt = new Date(Date.UTC(y, m - 1, d)); return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d; };
/** Date JJ/MM/AAAA (ou JJ/MM/AA, JJ-MM-AAAA, JJ.MM.AAAA), AAAA-MM-JJ, ou numéro de série Excel. */
export function parseDate(s: string, opts: { serial?: boolean } = {}): string | null {
  const t = s.trim(); if (!t) return null;
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/);
  if (m && validDate(+m[1], +m[2], +m[3])) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = t.match(/^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2}|\d{4})(?:\s.*)?$/);
  if (m) { const y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; if (validDate(y, +m[2], +m[1])) return `${y}-${pad(+m[2])}-${pad(+m[1])}`; return null; }
  if (opts.serial && /^\d{4,6}(\.\d+)?$/.test(t)) { const n = Number(t); if (n > 1 && n < 2958466) return fromExcelSerial(Math.floor(n)); }
  return null;
}
/** Avancement : « 0,75 », « 75 % », « 0 % », « 75 ». `fractions` : la colonne est écrite entre 0 et 1. */
export function parseProgress(s: string, fractions: boolean): number | null {
  const t = s.replace(/\s/g, "").replace(",", "."); if (!t) return null;
  const pc = t.match(/^(-?\d+(?:\.\d+)?)%$/); if (pc) return Math.round(Number(pc[1]));
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t); return Math.round(fractions || (n > 0 && n < 1) ? n * 100 : n);
}
const yes = (s: string) => /^(oui|o|x|vrai|true|1|yes|jalon)$/i.test(s.trim());

// ── Aperçu ──
export interface PRow {
  row: number; include: boolean; task: PlanTask; depTitles: string[];
  /** erreurs : la ligne ne peut pas être importée telle quelle */
  errors: string[];
  /** anomalies : la ligne est importée, à vérifier */
  warnings: string[];
  /** anomalie grave (année aberrante) : ligne décochée par défaut */
  suspect?: boolean;
}
export interface PreviewOptions { eventDate?: string; poles: { id: string; name: string }[] }
/** Pôle reconnu par son numéro (« 3 »), son nom ou un mot de son nom. */
export function matchPole(text: string, poles: { id: string; name: string }[]): string | undefined {
  const f = fold(text); if (!f) return undefined;
  const num = f.match(/^(?:pole\s*)?(\d)\b/); if (num) return poles[Number(num[1]) - 1]?.id;
  const words = (p: { name: string }) => fold(p.name).split(" ").filter((w) => w.length > 3);
  return poles.find((p) => fold(p.name) === f)?.id ?? poles.find((p) => words(p).includes(f))?.id ?? poles.find((p) => words(p).some((w) => f.includes(w) || (f.length > 3 && w.startsWith(f))))?.id;
}
export function previewPlanningImport(grid: Grid, headerRow: number, map: PMap, opts: PreviewOptions): PRow[] {
  const rows: PRow[] = [], eventYear = opts.eventDate ? Number(opts.eventDate.slice(0, 4)) : new Date().getFullYear();
  const cell = (r: number, f: PField) => (map[f] != null ? grid[r]?.[map[f]!] : undefined);
  const txt = (r: number, f: PField) => (cell(r, f)?.text ?? "").trim();
  // colonne d'avancement écrite en fractions (toutes les valeurs numériques entre 0 et 1) ?
  const progVals: number[] = [];
  for (let r = headerRow + 1; r < grid.length; r++) { const t = txt(r, "progress").replace(",", "."); if (/^\d+(\.\d+)?$/.test(t)) progVals.push(Number(t)); }
  const fractions = progVals.length > 0 && progVals.every((v) => v <= 1) && progVals.some((v) => v > 0 && v < 1);
  const allTitles = new Set<string>(); for (let r = headerRow + 1; r < grid.length; r++) { const t = txt(r, "title"); if (t) allTitles.add(fold(t)); }
  for (let r = headerRow + 1; r < grid.length; r++) {
    if (!(grid[r] ?? []).some((c) => c?.text?.trim())) continue;
    const errors: string[] = [], warnings: string[] = []; let suspect = false;
    const title = txt(r, "title");
    if (!title) errors.push("Tâche sans intitulé");
    const dateOf = (f: "start" | "end") => {
      const raw = txt(r, f), c = cell(r, f); if (!raw) return null;
      const d = parseDate(raw, { serial: c?.formula == null || c?.cached != null });
      if (!d) { if (/jour\s*j/i.test(raw) && opts.eventDate) { warnings.push(`${PFIELDS[f]} « ${raw} » : date de l'épreuve retenue`); return opts.eventDate; } errors.push(`${PFIELDS[f]} « ${raw} » non reconnue (attendu JJ/MM/AAAA)`); return null; }
      const y = Number(d.slice(0, 4)); if (y < eventYear - 3 || y > eventYear + 2) { suspect = true; warnings.push(`${PFIELDS[f]} ${d.split("-").reverse().join("/")} : année ${y} inhabituelle pour une épreuve en ${eventYear} (ligne décochée, à corriger)`); }
      return d;
    };
    let start = dateOf("start"), end = dateOf("end");
    if (!start && !end && !errors.some((e) => e.startsWith("Début") || e.startsWith("Échéance"))) errors.push("Aucune date (début ou échéance)");
    if (start && !end) end = start; if (end && !start) start = end;
    if (start && end && end < start) { warnings.push(`Échéance (${end.split("-").reverse().join("/")}) avant le début (${start.split("-").reverse().join("/")}) : dates inversées à l'import`); [start, end] = [end, start]; }
    const sRaw = txt(r, "state"), state = sRaw ? parseState(sRaw) : "a-faire";
    if (sRaw && !state) warnings.push(`Statut « ${sRaw} » non reconnu : « À faire » retenu, valeur d'origine conservée`);
    const pRaw = txt(r, "priority"), priority = pRaw ? parsePriority(pRaw) : "normale";
    if (pRaw && !priority) warnings.push(`Priorité « ${pRaw} » non reconnue : « Normale » retenue`);
    const prRaw = txt(r, "progress"); let progress = prRaw ? parseProgress(prRaw, fractions) : 0;
    if (prRaw && progress == null) { warnings.push(`Avancement « ${prRaw} » non reconnu : 0 % retenu`); progress = 0; }
    if (progress! < 0 || progress! > 100) { warnings.push(`Avancement ${progress} % hors de 0–100 : ramené dans l'intervalle`); progress = Math.max(0, Math.min(100, progress!)); }
    const ownerRaw = txt(r, "owner"), owner = ownerRaw ? cleanName(ownerRaw) : undefined;
    const poleRaw = txt(r, "pole"), pole = poleRaw ? matchPole(poleRaw, opts.poles) : undefined;
    if (poleRaw && !pole) warnings.push(`Pôle « ${poleRaw} » non reconnu`);
    const blockedReason = txt(r, "blockedReason"), comment = txt(r, "comment");
    if (state === "bloque" && !blockedReason) warnings.push("Bloquée sans motif : à compléter");
    const task: PlanTask = {
      id: pid("t"), title: title.slice(0, 160), start: start ?? "", end: end ?? "", state: (state ?? "a-faire") as TaskState, priority: (priority ?? "normale") as Priority, progress: progress ?? 0,
      deps: [], subtasks: [], ...(state === null && sRaw ? { stateRaw: sRaw } : {}), ...(owner ? { owner } : {}), ...(txt(r, "group") ? { group: txt(r, "group").slice(0, 60) } : {}), ...(pole ? { pole } : {}),
      ...(yes(txt(r, "milestone")) ? { milestone: true } : {}), ...(state === "bloque" && blockedReason ? { blockedReason } : {}),
      ...(comment ? { comments: comment.split(/\s*\n\s*\n\s*|\s+\|\s+/).filter(Boolean).map((text) => { const m2 = text.match(/^(.{2,80}?) \((\d{2})\/(\d{2})\/(\d{4})\) : ([\s\S]+)$/); return m2 ? { id: pid("c"), author: m2[1], date: `${m2[4]}-${m2[3]}-${m2[2]}`, text: m2[5] } : { id: pid("c"), text }; }) } : {}),
    };
    if (start && end) { const c = coherence(task); if (c) warnings.push(`Statut / avancement : ${c.message.toLowerCase()} (non corrigé)`); }
    rows.push({ row: r + 1, include: errors.length === 0 && !suspect, ...(suspect ? { suspect } : {}), task, depTitles: splitDeps(txt(r, "deps"), allTitles), errors, warnings });
  }
  return rows;
}
/** Tâches préalables listées dans une cellule : intitulé entier s'il existe, sinon séparés par « | », retour à la ligne ou « ; ». */
function splitDeps(raw: string, titles: Set<string>): string[] {
  if (!raw.trim()) return []; if (titles.has(fold(raw))) return [raw.trim()];
  const parts = /\n|\s\|\s/.test(raw) ? raw.split(/\s*\n\s*|\s+\|\s+/) : raw.split(/\s*;\s*/);
  return parts.map((x) => x.trim()).filter(Boolean);
}
/** Ajoute les lignes retenues au planning (ou remplace toutes les tâches) ; dépendances résolues par intitulé. */
export function applyPlanningImport(m: PlanningModel, rows: PRow[], mode: "ajouter" | "remplacer"): { planning: PlanningModel; unresolved: string[] } {
  const kept = rows.filter((r) => r.include && r.task.start && r.task.end);
  const base = mode === "remplacer" ? [] : m.tasks, all = [...base, ...kept.map((r) => r.task)];
  const byTitle = new Map<string, string>(); for (const t of all) { const k = fold(t.title); if (k && !byTitle.has(k)) byTitle.set(k, t.id); }
  const unresolved: string[] = [];
  const tasks = all.map((t) => { const r = kept.find((x) => x.task === t); if (!r || !r.depTitles.length) return t; const deps = r.depTitles.map((d) => { const id = byTitle.get(fold(d)); if (!id || id === t.id) unresolved.push(`${t.title} → « ${d} »`); return id; }).filter((x): x is string => !!x && x !== t.id); return { ...t, deps: [...new Set(deps)] }; });
  const groups = [...(mode === "remplacer" ? [] : m.groups)]; for (const t of tasks) if (t.group && !groups.includes(t.group)) groups.push(t.group);
  return { planning: normalizePlanning({ ...m, tasks, groups })!, unresolved };
}

// ── Export ──
const frDate = (d: string) => d.split("-").reverse().join("/");
export const EXPORT_HEAD = ["Tâche", "Pôle", "Groupe", "Responsable", "Début", "Échéance", "Statut", "Motif de blocage", "Priorité", "Avancement", "Jalon", "Dépend de", "Commentaires", "Identifiant"];
function exportRows(m: PlanningModel) {
  const title = new Map(m.tasks.map((t) => [t.id, t.title])), pole = new Map((m.poles ?? []).map((p, i) => [p.id, `${i + 1}. ${p.name}`]));
  return m.tasks.map((t) => ({ t, cols: [t.title, t.pole ? pole.get(t.pole) ?? t.pole : "", t.group ?? "", t.owner ?? "", t.start, t.end, STATE_LABEL[t.state], t.blockedReason ?? "", PRIORITY[t.priority].label, t.state === "termine" ? 100 : t.subtasks.length ? Math.round((100 * t.subtasks.filter((s) => s.done).length) / t.subtasks.length) : t.progress, t.milestone ? "Oui" : "", t.deps.map((d) => title.get(d) ?? d).join(" | "), (t.comments ?? []).map((c) => `${c.author ? `${c.author}${c.date ? ` (${frDate(c.date.slice(0, 10))})` : ""} : ` : ""}${c.text}`).join(" | "), t.id] as (string | number)[] }));
}
const csvCell = (v: string | number) => { const s = typeof v === "number" ? String(v) : v; const safe = /^[=+\-@]/.test(s) ? `'${s}` : s; return /[";\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
/** CSV pour Excel en français (séparateur « ; », dates JJ/MM/AAAA, avancement en %). */
export function planningCsv(m: PlanningModel): string {
  const rows = exportRows(m).map(({ cols }) => cols.map((v, i) => (i === 4 || i === 5 ? frDate(String(v)) : i === 9 ? `${v} %` : v)));
  return "﻿" + [EXPORT_HEAD, ...rows].map((r) => r.map(csvCell).join(";")).join("\r\n") + "\r\n";
}
/** Classeur : feuille « Planning » (vraies dates, avancement en %) et feuille « Pôles ». */
export function planningSheets(m: PlanningModel): XSheet[] {
  const rows: XCell[][] = [EXPORT_HEAD, ...exportRows(m).map(({ cols }) => cols.map((v, i): XCell => (i === 4 || i === 5 ? { date: String(v) } : i === 9 ? { v: Number(v) / 100, pct: true } : v)))];
  const poles: XCell[][] = [["N°", "Pôle", "Responsable", "Adjoints", "Membres", "Tâches"], ...(m.poles ?? []).map((p, i): XCell[] => [i + 1, p.name, p.lead ?? "", p.deputies.join(", "), p.members.join(", "), m.tasks.filter((t) => t.pole === p.id).length])];
  return [{ name: "Planning", rows, widths: [44, 30, 22, 22, 12, 12, 12, 26, 10, 12, 8, 34, 50, 18] }, { name: "Pôles", rows: poles, widths: [5, 44, 24, 30, 40, 8] }];
}

// ── Sauvegarde JSON ──
export const PLANNING_BACKUP = "crete-planning";
export const planningBackup = (event: { id: string; name: string; date: string }, m: PlanningModel) => JSON.stringify({ type: PLANNING_BACKUP, version: PLANNING_SCHEMA, savedAt: new Date().toISOString(), event, planning: m }, null, 2);
/** Lit une sauvegarde (ou un planning brut, ou la sauvegarde d'origine prise avant migration). */
export function readPlanningBackup(text: string): { planning: PlanningModel; event?: { id?: string; name?: string } } {
  let raw: unknown; try { raw = JSON.parse(text); } catch { throw new Error("Ce fichier n'est pas une sauvegarde JSON valide."); }
  const o = raw as { type?: string; planning?: unknown; event?: { id?: string; name?: string }; tasks?: unknown };
  const planning = normalizePlanning(o?.planning ?? (Array.isArray(o?.tasks) ? raw : undefined));
  if (!planning) throw new Error("Aucun planning reconnu dans ce fichier.");
  return { planning, event: o?.event };
}
