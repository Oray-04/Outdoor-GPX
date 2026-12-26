"use client";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/lib/auth";
import { cloud } from "@/lib/cloud";
import { STATUS_LABEL } from "@/lib/moderation";
import { REPORT_REASONS, REPORT_STATE, reportError, type AdminReport, type ReportState } from "@/lib/reports";
import { KIND_LABEL as KIND, setStatus } from "@/lib/panel";
import { DecisionForm } from "./decision-form";
import { contentHref as HREF } from "./publications-panel";

/** File des signalements envoyés par les membres. `onChange` : met à jour le compteur de l'onglet. */
export function ReportsPanel({ onChange }: { onChange: () => void }) {
  const auth = useAuth();
  const [list, setList] = useState<AdminReport[] | null>(null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<number | null>(null); // signalement dont le contenu est en cours de masquage
  const load = useCallback(async () => {
    const { data, error } = await cloud()!.rpc("admin_reports");
    if (error) setErr(reportError(error)); else { setErr(null); setList((data ?? []) as AdminReport[]); }
  }, []);
  useEffect(() => { if (auth.isAdmin) void load(); }, [auth.isAdmin, load]);
  const set = async (id: number, state: ReportState) => {
    setBusy(true); const { error } = await cloud()!.rpc("admin_set_report_state", { p_id: id, p_state: state }); setBusy(false);
    if (error) setErr(reportError(error)); else { await load(); onChange(); }
  };
  const hide = async (r: AdminReport, reason: string, message: string) => {
    setBusy(true); const { error } = await setStatus(r.kind, r.content_id, "hidden", reason, message); setBusy(false);
    if (error) setErr(error); else { setOpen(null); await load(); onChange(); }
  };
  const todo = list?.filter((r) => r.state === "nouveau").length;
  return (
    <section className="min-w-0"><h2 className="mb-2 text-lg font-medium">Signalements{list && ` (${todo} à traiter)`}</h2>
      {!auth.isAdmin ? <p className="text-sm text-ink-600">Réservé aux administrateurs.</p> : <>
        {err && <p role="alert" className="mb-2 text-sm text-danger">{err}</p>}
        <ul className="grid gap-2">{list?.map((r) => (
          <li key={r.id} data-report-row={r.state} className="min-w-0 rounded-xl bg-white p-3 ring-1 ring-ink-900/8">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              {r.content_name ? <Link href={HREF[r.kind](r.content_id)} className="min-w-0 font-medium [overflow-wrap:anywhere] hover:text-pine-700">{r.content_name}</Link> : <span className="font-medium text-ink-500">Contenu supprimé</span>}
              <Badge tone={r.state === "nouveau" ? "ember" : r.state === "traite" ? "pine" : "neutral"}>{REPORT_STATE[r.state]}</Badge></div>
            <p className="mt-1 text-sm">{REPORT_REASONS[r.reason] ?? r.reason}</p>
            {r.message && <p className="mt-1 whitespace-pre-line text-sm text-ink-700 [overflow-wrap:anywhere]">{r.message}</p>}
            <p className="mt-1 text-xs text-ink-500">{KIND[r.kind]}{r.content_status && r.content_status !== "published" && ` · ${STATUS_LABEL[r.content_status]}`} · {new Date(r.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })} · {r.reporter ? `compte ${r.reporter}` : "compte supprimé"}{r.state === "nouveau" && r.same_content > 1 && ` · ${r.same_content} signalements en attente sur ce contenu`}</p>
            <div className="mt-2 flex flex-wrap gap-2">{r.state === "nouveau"
              ? <>{r.content_status === "published" && <Button className="min-h-11" size="sm" variant="secondary" disabled={busy} aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>Masquer le contenu</Button>}<Button className="min-h-11" size="sm" variant="secondary" disabled={busy} onClick={() => void set(r.id, "traite")}>Marquer traité</Button><Button className="min-h-11" size="sm" variant="ghost" disabled={busy} onClick={() => void set(r.id, "rejete")}>Rejeter</Button></>
              : <Button className="min-h-11" size="sm" variant="ghost" disabled={busy} onClick={() => void set(r.id, "nouveau")}>Rouvrir</Button>}</div>
            {open === r.id && <DecisionForm submit="Masquer ce contenu" note="Le contenu disparaît du public tout de suite et tous ses signalements en attente passent à « traité »." busy={busy} onCancel={() => setOpen(null)} onSubmit={(a, b) => void hide(r, a, b)} />}
          </li>))}{list && !list.length && <li className="text-sm text-ink-500">Aucun signalement.</li>}</ul></>}
    </section>
  );
}
