import type { jsPDF } from "jspdf";
import { PRIORITY, STATE_LABEL, detailedCounts, duration, overallProgress, progressOf, shownState, toDay, todayISO, type PlanningModel, type PlanTask, type ShownState } from "./planning";
import { K, M, W, T, blobOf, cards, contentBottom, fill, finishPages, fit, font, frDate, ink, kpiStrip, note, pageHeader, reportDoc, stroke, table, tint, type Frame, type TCell } from "./report-pdf";

/** Couleurs d'état (barres du Gantt) et pastilles (texte, fond) : les mêmes que sur le site. */
export const STATE_BAR: Record<ShownState, string> = { "a-faire": "#8a958f", "en-cours": "#2f6fd6", bloque: "#c27a12", termine: "#1e7a58", retard: "#b3261e" };
const STATE_CHIP: Record<ShownState, [string, string]> = { "a-faire": ["#4f5a55", "#eceeec"], "en-cours": ["#1f5fc4", "#e4edfb"], bloque: ["#8a5a12", "#f8ecd6"], termine: ["#1e7a58", "#e3f1ea"], retard: ["#a12a21", "#f9e3e1"] };
const PRIO_COLOR = { critique: "#a12a21", haute: "#8a5a12", normale: K.mute, basse: K.mute } as const;
const initials = (s: string) => s.split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]!.toUpperCase()).join("");

export interface PlanningPdfInput { event: { name: string; date: string; place?: string }; planning: PlanningModel; today?: string; compress?: boolean }

/** Regroupement de la frise : groupe, sinon pôle, sinon « Sans groupe » ; groupes classés par date de début. */
function groupsOf(m: PlanningModel) {
  const name = (t: PlanTask) => t.group || m.poles?.find((p) => p.id === t.pole)?.name || "Sans groupe";
  const map = new Map<string, PlanTask[]>();
  for (const t of [...m.tasks].filter((x) => !x.milestone).sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))) {
    const k = name(t); if (!map.has(k)) map.set(k, []); map.get(k)!.push(t);
  }
  return [...map.entries()];
}

/** Fenêtre de temps : du premier mois d'une tâche au dernier mois (jour J inclus). */
function timeWindow(m: PlanningModel, eventDate: string, today: string) {
  const ds = [...m.tasks.flatMap((t) => [t.start, t.end]), ...(/^\d{4}-\d{2}-\d{2}$/.test(eventDate) ? [eventDate] : []), today].sort();
  const s = new Date(`${ds[0].slice(0, 7)}-01T00:00:00Z`), e0 = new Date(`${ds[ds.length - 1].slice(0, 7)}-01T00:00:00Z`);
  const e = new Date(Date.UTC(e0.getUTCFullYear(), e0.getUTCMonth() + 1, 0));
  const months: { iso: string; label: string }[] = [];
  for (let d = new Date(s); d <= e; d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1))) {
    const iso = d.toISOString().slice(0, 10), mo = d.toLocaleDateString("fr-FR", { month: "short", timeZone: "UTC" });
    months.push({ iso, label: d.getUTCMonth() === 0 || !months.length ? `${mo} ${d.getUTCFullYear()}` : mo });
  }
  return { start: s.toISOString().slice(0, 10), end: e.toISOString().slice(0, 10), months };
}

/** Hachures (tâche bloquée) dans un rectangle, sans débordement. */
function hatch(d: jsPDF, x: number, y: number, w: number, h: number, color: string) {
  stroke(d, color); d.setLineWidth(0.35);
  for (let x0 = x - h; x0 < x + w; x0 += 1.6) {
    let ax = x0, ay = y + h, bx = x0 + h, by = y;
    if (ax < x) { ay -= x - ax; ax = x; } if (bx > x + w) { by += bx - (x + w); bx = x + w; }
    if (bx > ax) d.line(ax, ay, bx, by);
  }
}

export async function planningPdfDoc(i: PlanningPdfInput): Promise<jsPDF> {
  const m = i.planning, today = i.today ?? todayISO(), ev = i.event;
  const d = await reportDoc("landscape", i.compress ?? true);
  const exportedOn = frDate(today, { day: "numeric", month: "long", year: "numeric" });
  const hasDate = /^\d{4}-\d{2}-\d{2}$/.test(ev.date);
  const subtitle = [hasDate ? frDate(ev.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" }).replace(/^./, (c) => c.toUpperCase()) : "", ev.place].filter(Boolean).join(" · ");
  const frame: Frame = { kicker: `${ev.name} · Organisation`, title: "Planning de l’organisation", subtitle: subtitle || "Planning de l’événement", exportedOn };
  const w = W(d), cw = w - 2 * M;

  // ── Page 1 : indicateurs + frise (Gantt) ──
  let y = pageHeader(d, frame);
  const c = detailedCounts(m, today), prog = overallProgress(m);
  const next = m.tasks.filter((t) => !t.milestone && t.state !== "termine" && t.end >= today).sort((a, b) => a.end.localeCompare(b.end))[0];
  const crit = m.tasks.filter((t) => !t.milestone && t.state === "en-cours" && t.priority === "critique").length;
  const blocked = m.tasks.filter((t) => t.state === "bloque");
  y = kpiStrip(d, M, y, cw, [
    { label: "Avancement global", value: `${prog} %`, progress: { pct: prog, color: K.pine } },
    { label: "À faire", value: String(c.byState["a-faire"].n), sub: `sur ${c.tasks} tâche${c.tasks > 1 ? "s" : ""}` },
    { label: "En cours", value: String(c.byState["en-cours"].n), sub: crit ? `dont ${crit} critique${crit > 1 ? "s" : ""}` : "aucune critique" },
    { label: "Bloquées", value: String(c.byState.bloque.n), sub: blocked[0] ? blocked[0].title : "aucune", color: blocked.length ? K.amber : undefined },
    { label: "En retard", value: String(c.late), sub: c.late ? "échéance dépassée" : "aucune échéance dépassée", color: c.late ? K.red : undefined },
    { label: "Prochaine échéance", value: next ? frDate(next.end, { day: "numeric", month: "short" }) : "—", sub: next ? `${next.title} · J-${toDay(next.end) - toDay(today)}` : "aucune" },
  ]) + 5;

  const groups = groupsOf(m), milestones = m.tasks.filter((t) => t.milestone).sort((a, b) => a.start.localeCompare(b.start));
  const win = timeWindow(m, ev.date, today), span = toDay(win.end) - toDay(win.start) + 1;
  const NAME = 74, ROW = 5.6, HEAD = 6.4, gx = M + NAME, gw = cw - NAME;
  const X = (iso: string) => gx + (gw * (toDay(iso) - toDay(win.start))) / span;
  type Row = { kind: "group"; label: string; tasks: PlanTask[] } | { kind: "task"; t: PlanTask } | { kind: "milestones" };
  const rows: Row[] = [...groups.flatMap(([label, ts]): Row[] => [{ kind: "group", label, tasks: ts }, ...ts.map((t): Row => ({ kind: "task", t }))]), ...(milestones.length || hasDate ? [{ kind: "milestones" } as Row] : [])];
  const legendH = 7, every = win.months.length > 15 ? 2 : 1;
  const ganttHead = (y0: number) => {
    stroke(d, K.line); d.setLineWidth(0.3);
    font(d, 7.2); ink(d, K.mute); d.text("Tâche", M + 2.5, y0 + 4.3);
    win.months.forEach((mo, k) => { const x = X(mo.iso); d.line(x, y0, x, y0 + HEAD); if (k % every === 0) d.text(T(mo.label), x + 1.2, y0 + 4.3); });
    stroke(d, "#c9c5b9"); d.line(M, y0 + HEAD, M + cw, y0 + HEAD);
    return y0 + HEAD;
  };
  const drawSegment = (from: number, to: number, yTop: number) => {
    let yy = ganttHead(yTop); const yStart = yTop, yEnd = yy + (to - from) * ROW;
    stroke(d, K.soft); d.setLineWidth(0.2); win.months.forEach((mo) => d.line(X(mo.iso), yy, X(mo.iso), yEnd));
    for (let k = from; k < to; k++) {
      const r = rows[k];
      if (r.kind === "group" || r.kind === "milestones") { fill(d, K.paper); d.rect(M, yy, cw, ROW, "F"); }
      stroke(d, K.soft); d.setLineWidth(0.2); d.line(M, yy + ROW, M + cw, yy + ROW);
      if (r.kind === "group") {
        font(d, 7.6, "bold"); ink(d, K.ink); d.text(fit(d, r.label, NAME - 5), M + 2.5, yy + 3.8);
        const s = r.tasks.reduce((a, t) => (t.start < a ? t.start : a), r.tasks[0].start), e = r.tasks.reduce((a, t) => (t.end > a ? t.end : a), r.tasks[0].end);
        fill(d, "#a9b2ad"); d.roundedRect(X(s), yy + ROW / 2 - 0.45, Math.max(0.8, X(e) - X(s)), 0.9, 0.4, 0.4, "F");
      } else if (r.kind === "task") {
        const t = r.t, st = shownState(t, today), col = STATE_BAR[st], pr = progressOf(t);
        fill(d, col); d.circle(M + 4.2, yy + ROW / 2, 0.85, "F");
        let right = M + NAME - 2;
        if (t.owner) { fill(d, K.pine); d.circle(right - 1.9, yy + ROW / 2, 1.9, "F"); font(d, 5, "bold"); ink(d, K.white); d.text(initials(t.owner), right - 1.9, yy + ROW / 2 + 0.7, { align: "center" }); right -= 5; }
        if (t.priority === "critique" || t.priority === "haute") { font(d, 6.2, "bold"); ink(d, PRIO_COLOR[t.priority]); const lbl = PRIORITY[t.priority].label; d.text(lbl, right, yy + 3.7, { align: "right" }); right -= d.getTextWidth(lbl) + 1.6; }
        font(d, 7.4); ink(d, K.ink); d.text(fit(d, t.title || "Sans titre", right - (M + 6.5)), M + 6.5, yy + 3.7);
        const bx = X(t.start), bw = Math.max(1.2, X(t.end) + gw / span - bx), by = yy + 1.1, bh = ROW - 2.2;
        if (st === "bloque") { fill(d, "#f3dcb5"); d.roundedRect(bx, by, bw, bh, 0.8, 0.8, "F"); hatch(d, bx, by, bw, bh, "#d9a75c"); stroke(d, col); d.setLineWidth(0.3); d.roundedRect(bx, by, bw, bh, 0.8, 0.8, "S"); }
        else { fill(d, tint(col, 0.16)); stroke(d, col); d.setLineWidth(0.3); d.roundedRect(bx, by, bw, bh, 0.8, 0.8, "FD"); if (pr > 0) { fill(d, col); d.roundedRect(bx, by, Math.max(0.8, (bw * pr) / 100), bh, 0.8, 0.8, "F"); } }
      } else {
        font(d, 7.6, "bold"); ink(d, K.ink); d.text("Jalons", M + 2.5, yy + 3.8);
        const marks = [...milestones.map((t) => ({ iso: t.start, label: `${t.title} · ${frDate(t.start, { day: "numeric", month: "short" })}`, color: K.ink })), ...(hasDate ? [{ iso: ev.date, label: `Jour J · ${frDate(ev.date, { day: "numeric", month: "short" })}`, color: K.ember }] : [])];
        for (const mk of marks) {
          const x = X(mk.iso), cy = yy + ROW / 2, s = 1.5; fill(d, mk.color);
          d.triangle(x - s, cy, x, cy - s, x + s, cy, "F"); d.triangle(x - s, cy, x, cy + s, x + s, cy, "F");
          font(d, 6.6, mk.color === K.ember ? "bold" : "normal"); ink(d, mk.color);
          const lbl = T(mk.label), lw = d.getTextWidth(lbl);
          const lx = x + 2.4 + lw < M + cw ? x + 2.4 : x - 2.4 - lw;
          fill(d, K.paper); d.rect(lx - 0.5, cy - 1.6, lw + 1, 3.2, "F"); d.text(lbl, lx, cy + 0.9);
        }
      }
      yy += ROW;
    }
    // colonne des noms, cadre, aujourd'hui
    stroke(d, K.line); d.setLineWidth(0.3); d.line(gx, yStart, gx, yy); d.roundedRect(M, yStart, cw, yy - yStart, 1.8, 1.8, "S");
    if (today >= win.start && today <= win.end) {
      const x = X(today); stroke(d, K.ember); d.setLineWidth(0.45); d.line(x, yStart + HEAD, x, yy);
      font(d, 6, "bold"); ink(d, K.ember); fill(d, K.white); const lbl = "Aujourd’hui", lw = d.getTextWidth(T(lbl)); d.rect(x + 0.8, yStart + HEAD + 0.5, lw + 1.6, 2.8, "F"); d.text(T(lbl), x + 1.6, yStart + HEAD + 2.6);
    }
    ink(d, K.ink);
    return yy;
  };
  const legend = (y0: number) => {
    let x = M; font(d, 7.2); ink(d, K.mute);
    for (const s of ["a-faire", "en-cours", "bloque", "termine", "retard"] as ShownState[]) { fill(d, STATE_BAR[s]); d.roundedRect(x, y0 - 2.2, 4, 2.4, 0.5, 0.5, "F"); const l = T(STATE_LABEL[s]); d.text(l, x + 5.2, y0); x += d.getTextWidth(l) + 10; }
    d.text(T("Barre pleine : avancement · hachures : bloquée · ligne orange : aujourd’hui · losange : jalon"), x, y0);
    ink(d, K.ink);
  };
  if (!rows.length) {
    y = note(d, M, y + 4, cw, "Aucune tâche dans le planning pour le moment.", 9);
  } else {
    let k = 0;
    while (k < rows.length) {
      const room = contentBottom(d) - legendH - y - HEAD - 2, n = Math.max(1, Math.floor(room / ROW)), to = Math.min(rows.length, k + n);
      y = drawSegment(k, to, y); k = to;
      legend(y + 5);
      if (k < rows.length) { d.addPage(); y = pageHeader(d, { ...frame, subtitle: `${frame.subtitle} · frise (suite)` }); }
    }
  }

  // ── Page suivante : points d'attention + liste détaillée ──
  d.addPage();
  const listFrame = { ...frame, subtitle: `Liste détaillée des tâches · triée par échéance · ${c.tasks} tâche${c.tasks > 1 ? "s" : ""}, ${c.milestones.total} jalon${c.milestones.total > 1 ? "s" : ""}` };
  y = pageHeader(d, listFrame);
  const upcomingTasks = m.tasks.filter((t) => !t.milestone && t.state !== "termine" && t.end >= today).sort((a, b) => a.end.localeCompare(b.end)).slice(0, 2);
  const upcomingMs = milestones.filter((t) => t.start >= today).slice(0, 2);
  const owners = new Map<string, number>(); for (const t of m.tasks.filter((x) => !x.milestone)) owners.set(t.owner?.trim() || "", (owners.get(t.owner?.trim() || "") ?? 0) + 1);
  const named = [...owners.entries()].filter(([o]) => o).sort((a, b) => b[1] - a[1]);
  const inDays = (iso: string) => { const n = toDay(iso) - toDay(today); return n === 0 ? "Aujourd’hui" : n > 0 ? `Dans ${n} jour${n > 1 ? "s" : ""}` : `Il y a ${-n} jour${n < -1 ? "s" : ""}`; };
  y = cards(d, M, y, cw, [
    { title: "À débloquer", color: "#c27a12", items: blocked.length ? blocked.slice(0, 2).map((t) => [t.title || "Sans titre", [t.blockedReason || "Motif à indiquer", t.owner].filter(Boolean).join(" · ")] as [string, string]) : [["Aucune tâche bloquée", ""]] },
    { title: "Échéances proches", color: K.ember, items: upcomingTasks.length ? upcomingTasks.map((t) => [`${frDate(t.end, { day: "numeric", month: "short" })} · ${t.title}`, [PRIORITY[t.priority].label, `${progressOf(t)} %`, t.owner].filter(Boolean).join(" · ")] as [string, string]) : [["Aucune échéance à venir", ""]] },
    { title: "Jalons", color: K.ink, items: [...upcomingMs.map((t) => [`${frDate(t.start)} · ${t.title}`, inDays(t.start)] as [string, string]), ...(hasDate ? [[`${frDate(ev.date)} · Jour J`, inDays(ev.date)] as [string, string]] : [])].slice(0, 3) },
    { title: "Responsables", color: K.pine, items: [...(named.length ? [[named.slice(0, 3).map(([o]) => o).join(" · "), named.slice(0, 3).map(([, n]) => `${n} tâche${n > 1 ? "s" : ""}`).join(" · ")] as [string, string]] : []), ...(owners.get("") ? [["Sans responsable", `${owners.get("")} tâche${owners.get("")! > 1 ? "s" : ""} à attribuer`] as [string, string]] : [])] },
  ]) + 5;
  const poleName = (t: PlanTask) => m.poles?.find((p) => p.id === t.pole)?.name ?? t.group ?? "—";
  const sorted = [...m.tasks].sort((a, b) => a.end.localeCompare(b.end) || a.start.localeCompare(b.start));
  const tw = [0.09, 0.29, 0.11, 0.12, 0.07, 0.09, 0.09, 0.05, 0.09].map((f) => f * cw);
  const rowsT: TCell[][] = sorted.map((t) => {
    const st = shownState(t, today), [fg, bg] = STATE_CHIP[st], pr = progressOf(t);
    const sub = t.state === "bloque" ? `Bloquée : ${t.blockedReason || "motif à indiquer"}` : t.subtasks.length ? `${t.subtasks.filter((s) => s.done).length}/${t.subtasks.length} sous-tâches` : undefined;
    return [
      { t: t.milestone ? "Jalon" : STATE_LABEL[st], chip: t.milestone ? { fg: K.ink, bg: K.soft } : { fg, bg } },
      { t: t.title || "Sans titre", sub },
      { t: poleName(t) }, { t: t.owner || "—" },
      t.milestone ? { t: "—", color: K.mute } : { t: PRIORITY[t.priority].label, color: PRIO_COLOR[t.priority], bold: t.priority === "critique" || t.priority === "haute" },
      { t: frDate(t.start) }, { t: frDate(t.end), color: st === "retard" ? K.red : undefined, bold: st === "retard" },
      { t: t.milestone ? "—" : `${duration(t)} j` }, t.milestone ? { t: t.state === "termine" ? "Franchi" : "À venir", color: K.mute } : { t: `${pr} %`, bar: { pct: pr, color: STATE_BAR[st] } },
    ];
  });
  if (rowsT.length) y = table(d, [{ h: "État", w: tw[0] }, { h: "Tâche", w: tw[1] }, { h: "Pôle / groupe", w: tw[2] }, { h: "Responsable", w: tw[3] }, { h: "Priorité", w: tw[4] }, { h: "Début", w: tw[5] }, { h: "Échéance", w: tw[6] }, { h: "Durée", w: tw[7], align: "right" }, { h: "Avancement", w: tw[8] }], rowsT, M, y, { newPage: () => pageHeader(d, { ...listFrame, subtitle: "Liste détaillée des tâches (suite)" }) });
  y += 4;
  if (y < contentBottom(d) - 6) note(d, M, y, cw, `Avancement global pondéré par la durée : ${prog} %. Une tâche « bloquée » n’avance pas tant que son motif n’est pas levé.`);
  finishPages(d, `${ev.name} · Planning de l’organisation`);
  return d;
}

export async function planningPdf(i: PlanningPdfInput): Promise<Blob> { return blobOf(await planningPdfDoc(i)); }
