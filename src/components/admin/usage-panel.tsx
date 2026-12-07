"use client";
import { undoable, ask } from "@/components/ui/feedback";
import { useEffect, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { AlertTriangle, Check, ExternalLink, Loader2, RefreshCw, ShieldOff } from "lucide-react";
import { cloud } from "@/lib/cloud";
import { useAuth } from "@/lib/auth";
import { FREE, mb, usageAlerts, type Usage } from "@/lib/usage";

const SUPABASE_PROJECT = "eleyyduvfpohhoouoeql";

export function UsagePanel() {
  const auth = useAuth();
  const [u, setU] = useState<Usage | null>(null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const load = async () => { const c = cloud(); if (!c) return; setBusy(true); const { data, error } = await c.rpc("admin_usage"); setBusy(false); if (error) setErr(error.message); else { setErr(null); setU(data as Usage); } };
  useEffect(() => { if (auth.isAdmin) void load(); }, [auth.isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cloud()) return <p className="text-sm text-ink-600">Mode local : aucun service Supabase connecté, donc aucune consommation.</p>;
  if (!auth.user || !auth.isAdmin) return <p className="text-sm text-ink-600">Réservé aux administrateurs. <Link href="/connexion" className="font-medium text-pine-700 underline">Se connecter</Link></p>;
  if (!u) return <p className="flex items-center gap-2 text-sm text-ink-500">{err ? <><AlertTriangle className="size-4 text-danger" />{err}</> : <><Loader2 className="size-4 animate-spin" />Chargement…</>}</p>;
  const pct = (100 * u.db_bytes) / u.db_quota_bytes, alerts = usageAlerts(u);
  const Tile = ({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "warn" | "danger" }) => (
    <div className={clsx("rounded-xl p-4 ring-1", tone === "danger" ? "bg-danger/5 ring-danger/30" : tone === "warn" ? "bg-warn/10 ring-warn/30" : "bg-white ring-ink-900/8")} data-usage={label}><p className="text-xs font-medium text-ink-500">{label}</p><p className="mt-1 font-display text-2xl font-medium tabular-nums">{value}</p>{sub && <p className="text-xs text-ink-500">{sub}</p>}</div>);
  return (
    <div className="grid gap-5" data-usage-panel>
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-lg font-medium">Consommation Supabase</h2><p className="text-xs text-ink-500">Offre gratuite : en cas de dépassement, Supabase restreint le service mais ne facture rien. Relevé du {new Date(u.checked_at).toLocaleString("fr-FR")}.</p></div>
        <button type="button" onClick={() => void load()} disabled={busy} className="inline-flex h-9 items-center gap-2 rounded-lg bg-white px-3 text-sm font-medium ring-1 ring-ink-900/8 hover:bg-ink-50 disabled:opacity-50" data-action="actualiser"><RefreshCw className={clsx("size-4", busy && "animate-spin")} />Actualiser</button></div>
      {alerts.length ? <ul className="grid gap-2" data-usage-alerts>{alerts.map((a, i) => <li key={i} className={clsx("flex items-start gap-2 rounded-lg px-3 py-2 text-sm", a.level === "danger" ? "bg-danger/10 text-danger" : "bg-warn/10 text-ink-800")}><AlertTriangle className="mt-1 size-4 shrink-0" />{a.text}</li>)}</ul>
        : <p className="flex items-center gap-2 rounded-lg bg-pine-50 px-3 py-2 text-sm text-pine-800" data-usage-ok><Check className="size-4" />Aucune consommation anormale.</p>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Utilisateurs" value={String(u.users)} sub={`${u.active_7d} actif(s) sur 7 j · ${u.active_30d} sur 30 j`} />
        <Tile label="Base de données" value={mb(u.db_bytes)} sub={`${pct.toFixed(1)} % de ${mb(u.db_quota_bytes)}`} tone={pct >= 80 ? "danger" : pct >= 60 ? "warn" : undefined} />
        <Tile label="Écritures" value={String(u.writes_24h)} sub={`sur 24 h (${u.writes_1h} sur 1 h) · ${u.rows_24h} lignes`} />
        <Tile label="Blocages / incidents" value={`${u.blocks_active} / ${u.incidents_24h}`} sub="blocages actifs / incidents 24 h" tone={u.blocks_active || u.incidents_24h >= 5 ? "warn" : undefined} />
        <Tile label="Documents synchronisés" value={String(u.documents)} sub={mb(u.documents_bytes)} />
        <Tile label="Contenus publiés" value={String(u.public_routes + u.public_events + u.public_collections)} sub={`${u.public_routes} parcours · ${u.public_events} événements · ${u.public_collections} collections`} />
        <Tile label="Fonctions serveur" value="0" sub="aucune fonction Edge déployée" />
        <Tile label="Stockage de fichiers" value="0" sub="non utilisé (photos sur l'appareil)" />
      </div>
      <div className="rounded-xl bg-ink-50 p-4 text-sm">
        <p className="font-medium">Requêtes de lecture et bande passante</p>
        <p className="mt-1 text-ink-600">Ces deux mesures ne sont pas accessibles depuis la base : elles se lisent dans le tableau de bord Supabase (quota gratuit de bande passante : {FREE.egressGB} Go par mois, à vérifier sur leur site).</p>
        <a href={`https://supabase.com/dashboard/project/${SUPABASE_PROJECT}/reports/api-overview`} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 font-medium text-pine-700 underline">Rapports d&apos;API du projet<ExternalLink className="size-4" /></a>
        <a href="https://supabase.com/dashboard/org/_/usage" target="_blank" rel="noopener noreferrer" className="ml-4 mt-2 inline-flex items-center gap-1 font-medium text-pine-700 underline">Consommation de l&apos;organisation<ExternalLink className="size-4" /></a>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div><h3 className="mb-2 text-sm font-semibold">Derniers incidents</h3>{u.incidents.length ? <ul className="grid gap-1 text-sm">{u.incidents.map((x, i) => <li key={i} className="flex gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-ink-900/8"><span className="w-28 shrink-0 tabular-nums text-ink-500">{new Date(x.at).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</span><b>{x.kind}</b><span className="min-w-0 truncate text-ink-600">{x.detail}</span></li>)}</ul> : <p className="text-sm text-ink-500">Aucun.</p>}
          {u.blocks_active > 0 && <button type="button" onClick={async () => { if (!(await ask("Lever tous les blocages temporaires ?", { confirm: "Lever", danger: false }))) return; const { error } = await cloud()!.rpc("admin_unblock_all"); if (error) setErr(error.message); void load(); }} className="mt-2 inline-flex items-center gap-2 text-sm font-medium text-pine-700 underline" data-action="debloquer"><ShieldOff className="size-4" />Lever les blocages</button>}</div>
        <div><h3 className="mb-2 text-sm font-semibold">Comptes les plus volumineux</h3>{u.top_users.length ? <ul className="grid gap-1 text-sm">{u.top_users.map((t) => <li key={t.user_short} className="flex justify-between rounded-lg bg-white px-3 py-2 ring-1 ring-ink-900/8"><span className="font-mono text-xs">{t.user_short}…</span><span className="tabular-nums">{t.docs} doc. · {mb(t.bytes)}</span></li>)}</ul> : <p className="text-sm text-ink-500">Aucun.</p>}</div>
      </div>
      <details className="rounded-xl bg-white p-4 text-sm ring-1 ring-ink-900/8"><summary className="cursor-pointer font-medium">Limites en vigueur</summary>
        <ul className="mt-2 grid gap-1 sm:grid-cols-2">{Object.entries(u.limits).map(([k, v]) => <li key={k} className="flex justify-between gap-2 border-b border-ink-50 py-1"><span className="text-ink-600">{k}</span><b className="tabular-nums">{v}</b></li>)}</ul>
        <p className="mt-2 text-xs text-ink-500">Modifiables en SQL dans la table <code>app_limits</code> (SQL Editor de Supabase).</p></details>
    </div>
  );
}
