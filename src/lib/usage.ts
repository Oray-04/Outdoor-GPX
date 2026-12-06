/** Consommation Supabase : repères de l'offre gratuite et alertes (avertissements seulement, aucune action coûteuse). */
/** Quotas de l'offre gratuite Supabase utilisés comme repères (à vérifier sur supabase.com/pricing). */
export const FREE = { mau: 50_000, egressGB: 5 };
export interface Usage {
  checked_at: string; users: number; active_7d: number; active_30d: number; db_bytes: number; db_quota_bytes: number;
  documents: number; documents_bytes: number; public_routes: number; public_events: number; public_collections: number;
  writes_1h: number; writes_24h: number; rows_24h: number; blocks_active: number; incidents_24h: number;
  incidents: { at: string; kind: string; detail: string }[]; top_users: { user_short: string; docs: number; bytes: number }[]; limits: Record<string, number>;
}
export const mb = (b: number) => `${(b / 1048576).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} Mo`;

/** Alertes calculées à partir des chiffres (aucune action automatique coûteuse : seulement des avertissements). */
export function usageAlerts(u: Usage): { level: "danger" | "warn"; text: string }[] {
  const out: { level: "danger" | "warn"; text: string }[] = [], pct = (100 * u.db_bytes) / u.db_quota_bytes;
  if (pct >= (u.limits.db_pct_readonly ?? 95)) out.push({ level: "danger", text: `Base à ${pct.toFixed(0)} % : nouveaux enregistrements suspendus.` });
  else if (pct >= (u.limits.db_pct_degrade ?? 80)) out.push({ level: "danger", text: `Base à ${pct.toFixed(0)} % : mode économie actif (publications suspendues).` });
  else if (pct >= 60) out.push({ level: "warn", text: `Base à ${pct.toFixed(0)} % du quota gratuit : surveillez la croissance.` });
  if (u.blocks_active) out.push({ level: "warn", text: `${u.blocks_active} compte(s) temporairement bloqué(s) pour excès d'écritures.` });
  if (u.incidents_24h >= 5) out.push({ level: "warn", text: `${u.incidents_24h} incidents sur 24 h : comportement anormal possible.` });
  if (u.writes_1h > (u.limits.writes_stmts_per_min ?? 120) * 20) out.push({ level: "warn", text: `Activité d'écriture élevée : ${u.writes_1h} requêtes sur la dernière heure.` });
  if (u.active_30d > FREE.mau * 0.6) out.push({ level: "warn", text: `${u.active_30d} utilisateurs actifs sur 30 jours (quota gratuit : ${FREE.mau.toLocaleString("fr-FR")}).` });
  return out;
}

