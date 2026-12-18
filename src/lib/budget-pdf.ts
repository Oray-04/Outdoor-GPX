import type { jsPDF } from "jspdf";
import { FLOW_LABEL, STATUS_LABEL, budgetTotals, flowOf, forecastLabel, isRegistration, resolveLines, synthesis, treasury, type BudgetContext, type BudgetModel, type Flow, type LineStatus } from "./budget";
import { K, M, W, T, blobOf, cards, contentBottom, fill, finishPages, fit, font, frDate, frEur, frPct, ink, kpiStrip, note, pageHeader, reportDoc, section, stroke, table, tint, type Frame, type TCell } from "./report-pdf";

/** Couleurs des catégories : les mêmes que les graphiques du site (rang dans la liste dépenses / recettes). */
const SERIES = ["#b5532a", "#d08a3c", "#2f6fd6", "#6b4bc4", "#1d7a8a", "#55655e", "#a6508a", "#1e7a58"];
const STATUS_CHIP: Record<LineStatus, [string, string]> = { prevu: ["#4f5a55", "#eceeec"], engage: ["#1f5fc4", "#e4edfb"], regle: ["#1e7a58", "#e3f1ea"] };

export interface BudgetPdfInput { event: { name: string; date: string; place?: string }; budget: BudgetModel; ctx: BudgetContext; today?: string; compress?: boolean }

export async function budgetPdfDoc(i: BudgetPdfInput): Promise<jsPDF> {
  const b = i.budget, ctx = i.ctx, ev = i.event, today = i.today ?? new Date().toISOString().slice(0, 10);
  const d = await reportDoc("portrait", i.compress ?? true);
  const t = budgetTotals(b, ctx), s = synthesis(b, ctx), R = resolveLines(b, ctx), n = s.participants;
  const ttc = b.mode !== "ht";
  const exportedOn = frDate(today, { day: "numeric", month: "long", year: "numeric" });
  const frame: Frame = { kicker: `${ev.name} · Organisation`, title: "Budget de l’événement", subtitle: `Prévisionnel et réel · ${ttc ? "TTC" : "HT"}${n ? ` · ${n} participants prévus` : ""}`, exportedOn };
  const w = W(d), cw = w - 2 * M;
  const color = (catId: string) => { const c = b.categories.find((x) => x.id === catId); if (!c) return "#9aa39f"; const k = b.categories.filter((x) => x.flow === c.flow).indexOf(c); return c.flow === "recette" ? [K.pine, "#2f6fd6", "#6b4bc4", "#d08a3c", "#1d7a8a", "#a6508a", "#55655e"][k] ?? "#9aa39f" : SERIES[k] ?? "#9aa39f"; };
  const pct = (a: number, f: number) => (f > 0 ? Math.round((100 * a) / f) : 0);

  // ── Page 1 : synthèse ──
  let y = pageHeader(d, frame);
  y = kpiStrip(d, M, y, cw, [
    { label: "Dépenses prévues", value: frEur(t.depenses.forecast), sub: `réel ${frEur(t.depenses.actual)} · ${pct(t.depenses.actual, t.depenses.forecast)} %` },
    { label: "Recettes prévues", value: frEur(t.recettes.forecast), sub: `réel ${frEur(t.recettes.actual)} · ${pct(t.recettes.actual, t.recettes.forecast)} %` },
    { label: "Solde prévisionnel", value: frEur(t.solde.forecast, true), sub: `réel à ce jour ${frEur(t.solde.actual, true)}`, color: t.solde.forecast < 0 ? K.red : K.pine },
    { label: "Taux de couverture", value: s.coverage.forecast == null ? "N/A" : frPct(s.coverage.forecast * 100), sub: "recettes ÷ dépenses", color: s.coverage.forecast != null && s.coverage.forecast < 1 ? K.red : K.pine },
  ], 21, 16) + 4;
  // indicateurs secondaires
  const sec: [string, string][] = [
    ["Coût par participant", n ? `${(t.depenses.forecast / n).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €` : "N/A"],
    ["Inscription moyenne", n ? `${(s.registration.forecast / n).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €` : "N/A"],
    ["Résultat par participant", s.resultPerParticipant.forecast == null ? "N/A" : `${s.resultPerParticipant.forecast > 0 ? "+" : ""}${s.resultPerParticipant.forecast.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`],
    ["Dépassements", t.alerts.length ? `${t.alerts.length} ligne${t.alerts.length > 1 ? "s" : ""}` : "Aucun"],
  ];
  stroke(d, K.line); d.setLineWidth(0.25); d.line(M, y, M + cw, y);
  sec.forEach(([a, v], k) => { const x = M + (k * cw) / 4 + (k ? 3.5 : 0); if (k) d.line(M + (k * cw) / 4, y + 2, M + (k * cw) / 4, y + 11); font(d, 7.2); ink(d, K.mute); d.text(T(a), x, y + 5); font(d, 10, "bold"); ink(d, k === 3 && t.alerts.length ? K.red : K.ink); d.text(T(v), x, y + 10); });
  d.line(M, y + 13, M + cw, y + 13); y += 20;

  const bars = (flow: Flow, title: string, colorOf: (id: string) => string) => {
    const tot = flow === "depense" ? t.depenses : t.recettes;
    const cats = t.categories.filter((c) => c.category.flow === flow && (c.forecast || c.actual)).sort((a, z) => z.forecast - a.forecast);
    y = section(d, M, y, cw, title, `Total prévu ${frEur(tot.forecast)} · réel ${frEur(tot.actual)}`) + 1;
    const nameW = 36, numW = 18, partW = 13, barW = cw - nameW - 2 * numW - partW - 6;
    font(d, 6.8); ink(d, K.mute); d.text("Catégorie", M, y + 2.5); d.text("Prévu (clair) · réel (plein)", M + nameW, y + 2.5);
    d.text("Prévu", M + nameW + barW + 2 + numW, y + 2.5, { align: "right" }); d.text("Réel", M + nameW + barW + 4 + 2 * numW, y + 2.5, { align: "right" }); d.text("Part", M + cw, y + 2.5, { align: "right" });
    stroke(d, K.line); d.setLineWidth(0.25); d.line(M, y + 3.8, M + cw, y + 3.8); y += 7.5;
    const max = Math.max(1, ...cats.map((c) => Math.max(c.forecast, c.actual)));
    if (!cats.length) { y = note(d, M, y, cw, "Aucun montant saisi."); }
    for (const c of cats) {
      const col = colorOf(c.category.id); font(d, 7.6); ink(d, K.ink); d.text(fit(d, c.category.name, nameW - 3), M, y);
      fill(d, "#f1efe8"); d.roundedRect(M + nameW, y - 2.6, barW, 3.4, 0.6, 0.6, "F");
      fill(d, tint(col, 0.22)); stroke(d, tint(col, 0.45)); d.setLineWidth(0.2); d.roundedRect(M + nameW, y - 2.6, Math.max(0.6, (barW * c.forecast) / max), 3.4, 0.6, 0.6, "FD");
      if (c.actual) { fill(d, col); d.roundedRect(M + nameW, y - 1.6, Math.max(0.6, (barW * c.actual) / max), 1.4, 0.4, 0.4, "F"); }
      font(d, 7.6, "bold"); d.text(T(frEur(c.forecast)), M + nameW + barW + 2 + numW, y, { align: "right" });
      font(d, 7.6); ink(d, K.mute); d.text(T(frEur(c.actual)), M + nameW + barW + 4 + 2 * numW, y, { align: "right" });
      d.text(T(tot.forecast ? frPct((100 * c.forecast) / tot.forecast) : "—"), M + cw, y, { align: "right" }); ink(d, K.ink);
      y += 5.4;
    }
    y += 3;
  };
  bars("depense", "Dépenses par catégorie", color);
  bars("recette", "Recettes par source", color);

  // prochains règlements : dépenses non réglées, datées à partir d'aujourd'hui
  const due = b.lines.filter((l) => flowOf(b, l) === "depense" && l.status !== "regle" && l.date && l.date >= today).map((l) => ({ l, rest: R.get(l.id)!.forecast - R.get(l.id)!.actual })).filter((x) => x.rest > 0).sort((a, z) => a.l.date!.localeCompare(z.l.date!)).slice(0, 6);
  if (y + 30 < contentBottom(d)) {
    y = section(d, M, y, cw, "Prochains règlements", "dépenses datées, non réglées") + 1;
    if (due.length) y = table(d, [{ h: "Date prévue", w: cw * 0.22 }, { h: "Poste", w: cw * 0.58 }, { h: "Montant", w: cw * 0.2, align: "right" }], due.map(({ l, rest }) => [{ t: frDate(l.date!) }, { t: l.label || "Sans libellé", sub: b.categories.find((c) => c.id === l.categoryId)?.name }, { t: frEur(rest) }]), M, y, { foot: [{ t: "Total à régler" }, { t: "" }, { t: frEur(due.reduce((a, x) => a + x.rest, 0)) }], newPage: () => pageHeader(d, frame) }) + 4;
    else y = note(d, M, y + 2, cw, "Aucun règlement daté à venir : datez les lignes pour les voir ici.") + 3;
  }
  if (y < contentBottom(d) - 8) note(d, M, y, cw, `Écart = réel − prévu sur les lignes engagées ou réglées. Montants ${ttc ? "TTC" : "HT"}. Détail des lignes en page suivante, plan de trésorerie ensuite.`);

  // ── Page 2 : détail des lignes ──
  d.addPage();
  const detailFrame = { ...frame, subtitle: `Détail des lignes · ${ttc ? "TTC" : "HT"} · ${b.lines.length} ligne${b.lines.length > 1 ? "s" : ""} dans ${b.categories.length} catégorie${b.categories.length > 1 ? "s" : ""}` };
  y = pageHeader(d, detailFrame);
  const detail = (flow: Flow) => {
    const lines = b.categories.filter((c) => c.flow === flow).flatMap((c) => b.lines.filter((l) => l.categoryId === c.id).map((l) => ({ l, c })));
    const done = lines.filter((x) => x.l.status === "regle").length, eng = lines.filter((x) => x.l.status === "engage").length;
    if (y + 20 > contentBottom(d)) { d.addPage(); y = pageHeader(d, detailFrame); }
    y = section(d, M, y, cw, FLOW_LABEL[flow].plural, `${lines.length} ligne${lines.length > 1 ? "s" : ""} · ${done} réglée${done > 1 ? "s" : ""}, ${eng} engagée${eng > 1 ? "s" : ""}`) + 1;
    if (!lines.length) { y = note(d, M, y + 2, cw, "Aucune ligne.") + 4; return; }
    const rows: TCell[][] = lines.map(({ l, c }) => {
      const r = R.get(l.id)!, st = l.status ?? "prevu", [fg, bg] = STATUS_CHIP[st], over = r.alert != null;
      const sub = [forecastLabel(l), l.party, over ? (r.alert === "depassement" ? "Dépassement du prévu" : "Recette inférieure au prévu") : null].filter(Boolean).join(" · ") || undefined;
      return [{ t: c.name, square: color(c.id) }, { t: l.label || "Sans libellé", sub, color: over ? K.red : undefined }, { t: STATUS_LABEL[flow][st], chip: { fg, bg } }, { t: frEur(r.forecast) }, { t: r.actual ? frEur(r.actual) : "—" }, { t: frEur(r.forecast - r.actual), color: K.mute }];
    });
    const f = lines.reduce((a, { l }) => a + R.get(l.id)!.forecast, 0), a = lines.reduce((x, { l }) => x + R.get(l.id)!.actual, 0);
    y = table(d, [{ h: "Catégorie", w: cw * 0.19 }, { h: "Poste", w: cw * 0.32 }, { h: "Statut", w: cw * 0.11 }, { h: "Prévu", w: cw * 0.12, align: "right" }, { h: "Réel", w: cw * 0.11, align: "right" }, { h: flow === "depense" ? "Reste à payer" : "Reste à encaisser", w: cw * 0.15, align: "right" }], rows, M, y,
      { foot: [{ t: "Total" }, { t: "" }, { t: "" }, { t: frEur(f) }, { t: frEur(a) }, { t: frEur(f - a) }], newPage: () => pageHeader(d, { ...detailFrame, subtitle: `${FLOW_LABEL[flow].plural} (suite)` }) }) + 7;
  };
  detail("depense"); detail("recette");
  if (y + 16 > contentBottom(d)) { d.addPage(); y = pageHeader(d, detailFrame); }
  fill(d, "#eef5f1"); stroke(d, K.pine); d.setLineWidth(0.4); d.roundedRect(M, y, cw, 13, 2, 2, "FD");
  ([["Solde prévisionnel", frEur(t.solde.forecast, true), t.solde.forecast < 0 ? K.red : K.pine], ["Solde réel à ce jour", frEur(t.solde.actual, true), t.solde.actual < 0 ? K.red : K.pine], ["Couverture des dépenses", s.coverage.forecast == null ? "N/A" : frPct(s.coverage.forecast * 100), K.ink]] as [string, string, string][]).forEach(([a, v, c], k) => {
    const x = M + (k * cw) / 3 + 4; if (k) { stroke(d, "#c4dbd0"); d.line(M + (k * cw) / 3, y + 2, M + (k * cw) / 3, y + 11); }
    font(d, 7.2); ink(d, K.mute); d.text(T(a), x, y + 4.6); font(d, 14, "normal", "times"); ink(d, c); d.text(T(v), x, y + 10.6);
  });
  y += 18;
  if (y < contentBottom(d) - 8) note(d, M, y, cw, "Statuts : prévu (estimation), engagé (devis signé ou acompte), réglé (payé en totalité). Colonnes non reprises dans le document : TVA, fournisseur (sauf en sous-titre), notes.");

  // ── Page 3 : trésorerie ──
  d.addPage();
  const tr = /^\d{4}-\d{2}-\d{2}$/.test(ev.date) ? treasury(b, ev.date, ctx) : null;
  y = pageHeader(d, { ...frame, subtitle: "Plan de trésorerie autour du jour de course · flux prévus à la date de chaque ligne" });
  if (!tr) {
    y = note(d, M, y + 2, cw, "Renseignez la date de l’événement pour calculer le plan de trésorerie.", 9) + 6;
  } else {
    const rows = tr.rows;
    y = section(d, M, y, cw, "Trésorerie cumulée prévue", "barres : flux net de la période · ligne : cumul") + 2;
    const ch = 52, L = 16, gx = M + L, gw = cw - L, vals = rows.flatMap((r) => [r.planned.net, r.planned.cum, 0]);
    const step = (() => { const span = Math.max(...vals) - Math.min(...vals) || 1; const raw = span / 5, p = 10 ** Math.floor(Math.log10(raw)); return [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw)!; })();
    const lo = Math.floor(Math.min(...vals) / step) * step, hi = Math.ceil(Math.max(...vals) / step) * step || step;
    const Y = (v: number) => y + 3 + ((ch - 12) * (hi - v)) / (hi - lo || 1), X = (k: number) => gx + (gw * (k + 0.5)) / rows.length;
    for (let v = lo; v <= hi + 1e-6; v += step) { stroke(d, v === 0 ? "#9aa39e" : K.soft); d.setLineWidth(0.2); d.line(gx, Y(v), gx + gw, Y(v)); font(d, 6.6); ink(d, K.mute); d.text(T(v.toLocaleString("fr-FR")), gx - 2, Y(v) + 1, { align: "right" }); }
    rows.forEach((r, k) => {
      const v = r.planned.net, top = Y(Math.max(v, 0)), h = Math.abs(Y(v) - Y(0));
      fill(d, v >= 0 ? "#7fb59c" : "#e3a07f"); d.roundedRect(X(k) - 5.5, top, 11, Math.max(0.4, h), 0.6, 0.6, "F");
      font(d, 7); ink(d, K.ink); d.text(fit(d, r.label, gw / rows.length - 2), X(k), y + ch - 3, { align: "center" });
    });
    stroke(d, K.pine); d.setLineWidth(0.7);
    for (let k = 1; k < rows.length; k++) d.line(X(k - 1), Y(rows[k - 1].planned.cum), X(k), Y(rows[k].planned.cum));
    rows.forEach((r, k) => {
      fill(d, K.white); stroke(d, K.pine); d.setLineWidth(0.5); d.circle(X(k), Y(r.planned.cum), 1, "FD");
      // étiquette : au-dessus du point, décalée du côté où la courbe ne passe pas, sur fond blanc pour rester lisible
      const prevHigher = k > 0 && rows[k - 1].planned.cum > r.planned.cum, nextHigher = k < rows.length - 1 && rows[k + 1].planned.cum > r.planned.cum;
      font(d, 7, "bold"); const lbl = T(frEur(r.planned.cum, true)), lw = d.getTextWidth(lbl);
      const side = prevHigher && !nextHigher ? 1 : !prevHigher && nextHigher ? -1 : 0;
      let lx = side === 1 ? X(k) + 1.8 : side === -1 ? X(k) - 1.8 - lw : X(k) - lw / 2; if (lx + lw > M + cw) lx = M + cw - lw; if (lx < gx) lx = gx;
      const ly = Y(r.planned.cum) - 2.6;
      fill(d, K.white); d.rect(lx - 0.6, ly - 2.6, lw + 1.2, 3.4, "F"); ink(d, K.pine); d.text(lbl, lx, ly);
    });
    y += ch + 4;
    y = section(d, M, y, cw, "Plan de trésorerie", `montants prévus, ${ttc ? "TTC" : "HT"}`) + 1;
    const range = (s0: string) => s0.replace(/(\d{4})-(\d{2})-(\d{2})/g, "$3/$2/$1");
    y = table(d, [{ h: "Période", w: cw * 0.32 }, { h: "Dépenses", w: cw * 0.17, align: "right" }, { h: "Recettes", w: cw * 0.17, align: "right" }, { h: "Net", w: cw * 0.17, align: "right" }, { h: "Cumul", w: cw * 0.17, align: "right" }],
      rows.map((r) => [{ t: r.label, sub: range(r.range), bold: r.key === "course" }, { t: r.planned.dep ? frEur(r.planned.dep) : "—" }, { t: r.planned.rec ? frEur(r.planned.rec) : "—" }, { t: frEur(r.planned.net, true), color: r.planned.net < 0 ? K.red : undefined }, { t: frEur(r.planned.cum, true), color: K.pine, bold: true }]),
      M, y, { foot: [{ t: "Total" }, { t: frEur(t.depenses.forecast) }, { t: frEur(t.recettes.forecast) }, { t: frEur(t.solde.forecast, true) }, { t: frEur(rows[rows.length - 1]?.planned.cum ?? 0, true) }], newPage: () => pageHeader(d, frame) }) + 5;
    // points d'attention, calculés
    const peak = [...rows].sort((a, z) => z.planned.dep - a.planned.dep)[0], low = [...rows].sort((a, z) => a.planned.cum - z.planned.cum)[0];
    const pending = b.lines.filter((l) => flowOf(b, l) === "recette" && (l.status ?? "prevu") === "prevu" && !R.get(l.id)!.actual).reduce((a, l) => a + R.get(l.id)!.forecast, 0);
    const toCollect = t.recettes.forecast - t.recettes.actual, regRest = b.lines.filter((l) => flowOf(b, l) === "recette" && isRegistration(b, l)).reduce((a, l) => a + R.get(l.id)!.forecast - R.get(l.id)!.actual, 0);
    if (y + 26 > contentBottom(d)) { d.addPage(); y = pageHeader(d, frame); }
    y = cards(d, M, y, cw, [
      { title: "Pic de dépenses", color: K.ember, items: [[`${peak.label} : ${frEur(peak.planned.dep)}`, `Trésorerie la plus basse prévue : ${frEur(low.planned.cum, true)} (${low.label}).`]] },
      { title: "Recettes à confirmer", color: "#c27a12", items: [[`${frEur(pending)} encore au stade « prévu »`, pending ? `Sans elles, le solde prévisionnel serait de ${frEur(t.solde.forecast - pending, true)}.` : "Toutes les recettes sont engagées ou encaissées."]] },
      { title: "Reste à encaisser", color: K.pine, items: [[frEur(toCollect), regRest > 0 ? `dont ${frEur(regRest)} d’inscriptions.` : ""]] },
    ]) + 5;
  }
  if (y + 24 > contentBottom(d)) { d.addPage(); y = pageHeader(d, frame); }
  y = section(d, M, y, cw, "Hors taxes et toutes taxes", "converti avec le taux de TVA de chaque ligne") + 1;
  y = table(d, [{ h: "Totaux", w: cw * 0.24 }, { h: "Prévu HT", w: cw * 0.19, align: "right" }, { h: "Prévu TTC", w: cw * 0.19, align: "right" }, { h: "Réel HT", w: cw * 0.19, align: "right" }, { h: "Réel TTC", w: cw * 0.19, align: "right" }],
    (["depenses", "recettes"] as const).map((k) => [{ t: k === "depenses" ? "Dépenses" : "Recettes" }, { t: frEur(t.ht[k].forecast) }, { t: frEur(t.ttc[k].forecast) }, { t: frEur(t.ht[k].actual) }, { t: frEur(t.ttc[k].actual) }]), M, y, { newPage: () => pageHeader(d, frame) }) + 4;
  if (y < contentBottom(d) - 8) note(d, M, y, cw, `Réel à ce jour (${frDate(today, { day: "numeric", month: "long", year: "numeric" })}) : ${frEur(t.depenses.actual)} dépensés, ${frEur(t.recettes.actual)} encaissés, soit ${frEur(t.solde.actual, true)}.${tr && (tr.undated.planned || tr.undated.actual) ? ` Lignes sans date, hors plan : prévu ${frEur(tr.undated.planned, true)}, réel ${frEur(tr.undated.actual, true)}.` : ""}`);
  finishPages(d, `${ev.name} · Budget de l’événement`);
  return d;
}

export async function budgetPdf(i: BudgetPdfInput): Promise<Blob> { return blobOf(await budgetPdfDoc(i)); }
