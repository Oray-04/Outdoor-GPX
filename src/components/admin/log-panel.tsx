"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { REASONS } from "@/lib/moderation";
import { KIND_LABEL, LOG_ACTION, PAGE_SIZE, panel, type LogEntry } from "@/lib/panel";
import { REPORT_REASONS } from "@/lib/reports";
import { contentHref } from "./publications-panel";

const target = (l: LogEntry) => l.kind === "account" ? `Compte ${l.subject ?? "supprimé"}` : l.content_name ?? `${KIND_LABEL[l.kind]} ${l.content_id ?? ""}`;
const who = (l: LogEntry) => l.actor ? `par ${l.actor}` : l.action === "suppression_definitive" ? "tâche automatique" : "par un compte supprimé";

/** Journal en ajout seul : consultation uniquement, la base refuse toute modification. */
export function LogPanel() {
  const [list, setList] = useState<LogEntry[] | null>(null), [more, setMore] = useState(false), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const load = useCallback(async (before: number | null) => {
    setBusy(true); const r = await panel<LogEntry[]>("admin_log", { p_before: before }); setBusy(false); setErr(r.error);
    if (r.data) { const d = r.data; setMore(d.length === PAGE_SIZE); setList((cur) => before == null ? d : [...(cur ?? []), ...d]); }
  }, []);
  useEffect(() => { void load(null); }, [load]);
  // absente (base pas à jour) ou jamais lancée : la purge n'est pas active ; on le dit au lieu de le laisser croire
  const [purge, setPurge] = useState<{ at: string; ok: boolean; late: boolean } | null | undefined>();
  useEffect(() => { let dead = false; void panel<{ at: string; ok: boolean; late: boolean }>("admin_purge_status").then((r) => { if (!dead) setPurge(r.data?.at ? r.data : null); }); return () => { dead = true; }; }, []);
  return (
    <section className="min-w-0"><h2 className="text-lg font-medium">Journal de modération</h2>
      <p className="mt-1 text-sm text-ink-600">Chaque action y est inscrite et ne peut être ni modifiée ni effacée. Conservation : 12 mois.</p>
      {purge !== undefined && <p data-purge={purge ? (purge.ok && !purge.late ? "ok" : "alerte") : "inactive"} className={`mt-1 text-sm ${purge && purge.ok && !purge.late ? "text-ink-600" : "font-medium text-ink-900"}`}>{!purge ? "Suppression automatique des données arrivées à échéance : pas encore active." : `Dernière suppression automatique : ${new Date(purge.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}${!purge.ok ? ", avec une erreur" : purge.late ? ". Elle ne tourne plus depuis plus de 2 jours" : ""}.`}</p>}
      {err && <p role="alert" className="mt-3 text-sm text-danger">{err}</p>}
      <ol className="mt-3 grid gap-2">{list?.map((l) => (
        <li key={l.id} data-log={l.action} className="min-w-0 rounded-xl bg-white p-3 text-sm ring-1 ring-ink-900/8">
          <p className="[overflow-wrap:anywhere]"><span className="font-medium">{LOG_ACTION[l.action] ?? l.action}</span> · {l.kind !== "account" && l.content_id && l.content_name != null ? <Link href={contentHref[l.kind](l.content_id)} className="hover:text-pine-700">{target(l)}</Link> : target(l)}</p>
          {(l.reason || l.message) && <p className="mt-1 text-ink-700 [overflow-wrap:anywhere]">{l.reason && (REASONS[l.reason] ?? REPORT_REASONS[l.reason] ?? l.reason)}{l.reason && l.message && " : "}{l.message}</p>}
          <p className="mt-1 text-xs text-ink-500"><time dateTime={l.at}>{new Date(l.at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}</time> · {who(l)}{l.kind !== "account" && l.subject && ` · auteur du contenu : ${l.subject}`}</p>
        </li>))}{list && !list.length && <li className="text-sm text-ink-500">Aucune action pour le moment.</li>}</ol>
      {more && <Button className="mt-3" variant="secondary" disabled={busy} onClick={() => void load(list![list!.length - 1].id)}>Voir les actions plus anciennes</Button>}
    </section>
  );
}
