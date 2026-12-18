import type { jsPDF } from "jspdf";
import { pdfSafe } from "./nutrition/pdf";

/**
 * Mise en page commune des documents PDF « organisation » (planning, budget) :
 * en-tête à l'identité du site, indicateurs, encadrés, tableaux sobres, pied de page numéroté.
 * Tout est dessiné en vectoriel (texte net et sélectionnable), en A4.
 */
export const K = { ink: "#16211c", mute: "#55655e", line: "#d9d6cc", soft: "#ece9e1", paper: "#f4f1e8", pine: "#12624b", ember: "#b5532a", white: "#ffffff", red: "#b3261e", amber: "#8a5a12" };
export const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
/** Couleur éclaircie (mélange avec du blanc) : a = part de la couleur, 0–1. */
export const tint = (hex: string, a: number) => "#" + rgb(hex).map((c) => Math.round(255 - (255 - c) * a).toString(16).padStart(2, "0")).join("");
/**
 * Texte prêt pour les polices intégrées du PDF (codage WinAnsi) : les caractères que jsPDF ignorerait
 * (€, apostrophe typographique, points de suspension, tirets, œ) sont écrits par leur code WinAnsi ;
 * espaces fines et insécables deviennent des espaces ordinaires.
 */
const WINANSI: Record<string, string> = { "€": "\x80", "‚": "\x82", "„": "\x84", "…": "\x85", "‘": "\x91", "’": "\x92", "“": "\x93", "”": "\x94", "•": "\x95", "–": "\x96", "—": "\x97", "œ": "\x9c", "Œ": "\x8c", "Ÿ": "\x9f" };
export const T = (s: string) => pdfSafe(s.replace(/\s?→\s?/g, " \u2013 ").replace(/[\u202f\u00a0]/g, "\u0001")).replace(/\u0001/g, "\u00a0").replace(/[\u2009\u2002\u2003]/g, " ").replace(/[€‚„…‘’“”•–—œŒŸ]/g, (c) => WINANSI[c]);

export const fill = (d: jsPDF, hex: string) => d.setFillColor(...rgb(hex));
export const ink = (d: jsPDF, hex: string) => d.setTextColor(...rgb(hex));
export const stroke = (d: jsPDF, hex: string) => d.setDrawColor(...rgb(hex));
export const font = (d: jsPDF, size: number, style: "normal" | "bold" = "normal", family: "helvetica" | "times" = "helvetica") => { d.setFont(family, style); d.setFontSize(size); };
export const W = (d: jsPDF) => d.internal.pageSize.getWidth();
export const H = (d: jsPDF) => d.internal.pageSize.getHeight();
export const M = 12; // marge (mm)

export async function reportDoc(orientation: "portrait" | "landscape", compress = true): Promise<jsPDF> {
  const { jsPDF } = await import("jspdf");
  const d = new jsPDF({ orientation, unit: "mm", format: "a4", compress });
  d.setLineHeightFactor(1.25); font(d, 9); ink(d, K.ink);
  return d;
}

/** Texte coupé à une largeur, avec « … » si besoin. */
export function fit(d: jsPDF, s: string, maxW: number) {
  let t = T(s); if (d.getTextWidth(t) <= maxW) return t;
  const ell = T("…");
  while (t.length > 1 && d.getTextWidth(t + ell) > maxW) t = t.slice(0, -1);
  return t.trimEnd() + ell;
}

/** Logo du site : carré arrondi vert, crête blanche, point orange. */
export function logo(d: jsPDF, x: number, y: number, s = 8) {
  fill(d, K.pine); d.roundedRect(x, y, s, s, s * 0.25, s * 0.25, "F");
  stroke(d, K.white); d.setLineWidth(s * 0.07); d.setLineJoin("round"); d.setLineCap("round");
  const p = (u: number, v: number): [number, number] => [x + (u / 32) * s, y + (v / 32) * s];
  const pts = [p(5, 23), p(12.5, 12), p(17, 18), p(20.5, 13.5), p(27, 23)];
  for (let i = 1; i < pts.length; i++) d.line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
  fill(d, "#e8875c"); d.circle(...p(12.5, 8.6), s * 0.065, "F");
  d.setLineCap("butt"); d.setLineJoin("miter");
}

export interface Frame { kicker: string; title: string; subtitle: string; exportedOn: string }
/** En-tête de page : logo, rubrique, titre, sous-titre ; date d'export à droite (le numéro de page est ajouté à la fin). Renvoie l'ordonnée de départ du contenu. */
export function pageHeader(d: jsPDF, f: Frame): number {
  const w = W(d), top = 11;
  logo(d, M, top + 1.5, 9);
  font(d, 7.2, "bold"); ink(d, K.ember); d.setCharSpace(0.35); d.text(fit(d, f.kicker.toUpperCase(), w - 2 * M - 80), M + 12, top + 2.6); d.setCharSpace(0);
  font(d, 17, "normal", "times"); ink(d, K.ink); d.text(fit(d, f.title, w - 2 * M - 80), M + 12, top + 9.2);
  font(d, 8.4); ink(d, K.mute); d.text(fit(d, f.subtitle, w - 2 * M - 70), M + 12, top + 13.8);
  font(d, 8); d.text(T(`Exporté le ${f.exportedOn}`), w - M, top + 9.2, { align: "right" });
  stroke(d, K.ink); d.setLineWidth(0.45); d.line(M, top + 17.5, w - M, top + 17.5);
  ink(d, K.ink); font(d, 9);
  return top + 23;
}
/** Pied de page et numéro de page sur toutes les pages (à appeler à la fin). */
export function finishPages(d: jsPDF, label: string) {
  const n = d.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    d.setPage(i); const w = W(d), h = H(d);
    font(d, 8); ink(d, K.mute); d.text(`Page ${i} / ${n}`, w - M, 11 + 13.8, { align: "right" });
    stroke(d, K.line); d.setLineWidth(0.25); d.line(M, h - 10, w - M, h - 10);
    font(d, 7.2); d.text(fit(d, `Crête · ${label}`, w / 2), M, h - 6); d.text(`${i} / ${n}`, w - M, h - 6, { align: "right" });
  }
  ink(d, K.ink);
}
export const contentBottom = (d: jsPDF) => H(d) - 13;

/** Pastille (état, statut). Renvoie sa largeur. */
export function chip(d: jsPDF, x: number, y: number, text: string, fg: string, bg: string, size = 6.8) {
  font(d, size, "bold"); const t = T(text), w = d.getTextWidth(t) + 4, h = size * 0.5;
  fill(d, bg); d.roundedRect(x, y - h * 0.72, w, h, h / 2, h / 2, "F");
  ink(d, fg); d.text(t, x + 2, y); ink(d, K.ink); font(d, 9);
  return w;
}
/** Petite barre de progression. */
export function bar(d: jsPDF, x: number, y: number, w: number, pct: number, color: string, h = 1.4) {
  fill(d, K.soft); d.roundedRect(x, y, w, h, h / 2, h / 2, "F");
  if (pct > 0) { fill(d, color); d.roundedRect(x, y, Math.max(h, (w * Math.min(100, pct)) / 100), h, h / 2, h / 2, "F"); }
}

export interface Kpi { label: string; value: string; sub?: string; color?: string; progress?: { pct: number; color: string } }
/** Bandeau d'indicateurs dans un cadre arrondi, séparés par des filets. Renvoie l'ordonnée sous le bandeau. */
export function kpiStrip(d: jsPDF, x: number, y: number, w: number, cells: Kpi[], h = 19, valueSize = 15) {
  stroke(d, K.line); d.setLineWidth(0.3); d.roundedRect(x, y, w, h, 2.2, 2.2, "S");
  const cw = w / cells.length;
  cells.forEach((c, i) => {
    const cx = x + i * cw + 4, cwIn = cw - 7;
    if (i) { stroke(d, K.line); d.line(x + i * cw, y + 2.5, x + i * cw, y + h - 2.5); }
    font(d, 7.4); ink(d, K.mute); d.text(fit(d, c.label, cwIn), cx, y + 5);
    font(d, valueSize, "normal", "times"); ink(d, c.color ?? K.ink); d.text(fit(d, c.value, cwIn), cx, y + 5 + valueSize * 0.42);
    if (c.progress) bar(d, cx, y + h - 4.4, cwIn, c.progress.pct, c.progress.color);
    else if (c.sub) { font(d, 7.2); ink(d, K.mute); d.text(fit(d, c.sub, cwIn), cx, y + h - 3.3); }
  });
  ink(d, K.ink); font(d, 9);
  return y + h;
}

export interface Card { title: string; color: string; items: [string, string][] }
/** Encadrés côte à côte (filet coloré en haut). Renvoie l'ordonnée sous les encadrés. */
export function cards(d: jsPDF, x: number, y: number, w: number, list: Card[], gap = 3.5) {
  const cw = (w - gap * (list.length - 1)) / list.length;
  const bodies = list.map((c) => c.items.map(([a, b]) => { font(d, 7.6, "bold"); const la = d.splitTextToSize(T(a), cw - 7) as string[]; font(d, 7.4); const lb = b ? d.splitTextToSize(T(b), cw - 7) as string[] : []; return { la, lb }; }));
  const hOf = (i: number) => 9 + bodies[i].reduce((s, it) => s + (it.la.length + it.lb.length) * 3.2 + 1.6, 0);
  const h = Math.max(...list.map((_, i) => hOf(i)));
  list.forEach((c, i) => {
    const cx = x + i * (cw + gap);
    stroke(d, K.line); d.setLineWidth(0.3); d.roundedRect(cx, y, cw, h, 1.8, 1.8, "S");
    fill(d, c.color); d.rect(cx + 0.6, y, cw - 1.2, 0.9, "F");
    font(d, 8.2, "bold"); ink(d, K.ink); d.text(fit(d, c.title, cw - 7), cx + 3.5, y + 5.6);
    let yy = y + 9.6;
    for (const it of bodies[i]) { font(d, 7.6, "bold"); ink(d, K.ink); d.text(it.la, cx + 3.5, yy); yy += it.la.length * 3.2; font(d, 7.4); ink(d, K.mute); if (it.lb.length) { d.text(it.lb, cx + 3.5, yy); yy += it.lb.length * 3.2; } yy += 1.6; }
  });
  ink(d, K.ink); font(d, 9);
  return y + h;
}

/** Titre de section (serif) avec une précision à droite. Renvoie l'ordonnée sous le titre. */
export function section(d: jsPDF, x: number, y: number, w: number, title: string, aside?: string) {
  y += 4; // la ligne de base est sous l'ordonnée reçue : le titre ne touche jamais ce qui précède
  font(d, 12, "normal", "times"); ink(d, K.ink); d.text(T(title), x, y);
  if (aside) { font(d, 7.4); ink(d, K.mute); d.text(fit(d, aside, w / 2), x + w, y, { align: "right" }); }
  ink(d, K.ink); font(d, 9);
  return y + 3.5;
}

export interface TCol { h: string; w: number; align?: "left" | "right" }
export interface TCell { t: string; sub?: string; color?: string; bold?: boolean; chip?: { fg: string; bg: string }; bar?: { pct: number; color: string }; square?: string }
/**
 * Tableau sobre : en-tête sur fond papier (répété sur chaque nouvelle page), filets entre les lignes,
 * nombres alignés à droite, ligne de total en gras sous un filet épais. Renvoie l'ordonnée sous le tableau.
 */
export function table(d: jsPDF, cols: TCol[], rows: TCell[][], x: number, y0: number, opts: { foot?: TCell[]; fontSize?: number; newPage: () => number }) {
  const fs = opts.fontSize ?? 7.8, lh = fs * 0.4, pad = 1.6, total = cols.reduce((s, c) => s + c.w, 0);
  const head = (y: number) => {
    fill(d, K.paper); d.rect(x, y, total, 6.2, "F"); stroke(d, "#c9c5b9"); d.setLineWidth(0.3); d.line(x, y + 6.2, x + total, y + 6.2);
    font(d, fs - 0.6); ink(d, K.mute);
    let cx = x; for (const c of cols) { d.text(fit(d, c.h, c.w - 3), c.align === "right" ? cx + c.w - 1.8 : cx + 1.8, y + 4.1, { align: c.align ?? "left" }); cx += c.w; }
    ink(d, K.ink); return y + 6.2;
  };
  const measure = (r: TCell[]) => r.map((c, i) => {
    font(d, fs, c.bold ? "bold" : "normal");
    const inner = cols[i].w - 3.6 - (c.square ? 3 : 0);
    const main = c.chip || c.bar ? [T(c.t)] : (d.splitTextToSize(T(c.t || ""), inner) as string[]);
    font(d, fs - 1.1); const sub = c.sub ? (d.splitTextToSize(T(c.sub), inner) as string[]) : [];
    return { main, sub, h: main.length * lh + sub.length * (lh - 0.35) };
  });
  const drawRow = (r: TCell[], y: number, m: ReturnType<typeof measure>, h: number) => {
    let cx = x;
    r.forEach((c, i) => {
      const col = cols[i], right = col.align === "right";
      let tx = right ? cx + col.w - 1.8 : cx + 1.8; const ty = y + pad + lh * 0.82;
      if (c.square) { fill(d, c.square); d.rect(tx, ty - 1.9, 1.9, 1.9, "F"); tx += 3; }
      if (c.chip) chip(d, tx, ty, c.t, c.chip.fg, c.chip.bg, fs - 1);
      else if (c.bar) { bar(d, tx, ty - 1.2, col.w - 14, c.bar.pct, c.bar.color); font(d, fs - 0.6); ink(d, K.ink); d.text(T(c.t), cx + col.w - 1.8, ty, { align: "right" }); }
      else { font(d, fs, c.bold ? "bold" : "normal"); ink(d, c.color ?? K.ink); d.text(m[i].main, tx, ty, { align: right ? "right" : "left" }); }
      if (m[i].sub.length) { font(d, fs - 1.1); ink(d, c.color && !c.chip ? c.color : K.mute); d.text(m[i].sub, tx, ty + m[i].main.length * lh - 0.2, { align: right ? "right" : "left" }); }
      cx += col.w;
    });
    ink(d, K.ink);
    return y + h;
  };
  let y = head(y0);
  for (const r of rows) {
    const m = measure(r), h = Math.max(...m.map((c) => c.h)) + pad * 2;
    if (y + h > contentBottom(d)) { d.addPage(); y = head(opts.newPage()); }
    y = drawRow(r, y, m, h);
    stroke(d, K.line); d.setLineWidth(0.25); d.line(x, y, x + total, y);
  }
  if (opts.foot) {
    const f = opts.foot.map((c) => ({ ...c, bold: true })), m = measure(f), h = Math.max(...m.map((c) => c.h)) + pad * 2;
    if (y + h > contentBottom(d)) { d.addPage(); y = head(opts.newPage()); }
    stroke(d, K.ink); d.setLineWidth(0.45); d.line(x, y, x + total, y);
    y = drawRow(f, y, m, h);
  }
  font(d, 9); ink(d, K.ink);
  return y;
}

/** Paragraphe gris sur la largeur donnée. Renvoie l'ordonnée sous le texte. */
export function note(d: jsPDF, x: number, y: number, w: number, s: string, size = 7.4) {
  font(d, size); ink(d, K.mute); const ls = d.splitTextToSize(T(s), w) as string[]; d.text(ls, x, y); ink(d, K.ink); font(d, 9);
  return y + ls.length * size * 0.42;
}

/** Dates et montants en français. */
export const frDate = (iso: string, o: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) => new Date(`${iso}T12:00:00`).toLocaleDateString("fr-FR", o);
export const frEur = (n: number, sign = false) => `${sign && n > 0 ? "+" : n < 0 ? "-" : ""}${Math.abs(n).toLocaleString("fr-FR", { maximumFractionDigits: 0 })}\u00a0€`;
export const frPct = (n: number, digits = 1) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits })}\u00a0%`;
export function blobOf(d: jsPDF) { return d.output("blob") as Blob; }

/** Télécharge un PDF (navigateur). */
export function saveBlob(blob: Blob, name: string) {
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
