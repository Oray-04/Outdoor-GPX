"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { REASONS, STATUS_LABEL, type ContentStatus } from "@/lib/moderation";
import { DECISIONS, decisionsFor, KIND_LABEL, panel, setStatus, type AdminContent, type Decision } from "@/lib/panel";
import { collectionHref, eventHref, routeHref } from "@/lib/url";
import { adminInput, DecisionForm } from "./decision-form";

export const contentHref = { route: routeHref, event: eventHref, collection: collectionHref };
const NOTE: Partial<Record<Decision, string>> = {
  hide: "Le contenu disparaît du public tout de suite ; son auteur le voit encore. Vous pouvez le rétablir ; sinon, il est supprimé définitivement après 30 jours.",
  remove: "Le contenu disparaît du site, y compris pour son auteur, qui ne peut pas le republier. Vous pouvez le rétablir pendant 30 jours.",
  reject: "Le contenu n'est pas publié et ne peut pas être renvoyé. Vous pouvez revenir sur cette décision pendant 30 jours.",
};
const day = (d: string) => new Date(d).toLocaleDateString("fr-FR");
const keyOf = (c: AdminContent) => `${c.kind}:${c.content_id}`;

/** Tous les parcours, événements et collections publiés, avec leur statut. `owner` : contenus d'un seul compte. */
export function PublicationsPanel({ owner, onChange }: { owner?: string; onChange?: () => void }) {
  const [status, setFilter] = useState<ContentStatus | "">(""), [query, setQuery] = useState("");
  const [list, setList] = useState<AdminContent[] | null>(null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ key: string; d: Decision } | null>(null);
  const last = useRef(0); // une réponse lente ne doit pas remplacer celle de la recherche suivante
  const load = useCallback(async () => {
    const n = ++last.current, r = await panel<AdminContent[]>("admin_contents", { p_status: status || null, p_query: query, p_owner: owner ?? null });
    if (n !== last.current) return;
    setErr(r.error); if (r.data) setList(r.data);
  }, [status, query, owner]);
  useEffect(() => { const t = setTimeout(() => void load(), query ? 300 : 0); return () => clearTimeout(t); }, [load, query]);
  const act = async (call: Promise<{ error: string | null }>) => {
    setBusy(true); const { error } = await call; setBusy(false);
    if (error) { setErr(error); return; }
    setOpen(null); await load(); onChange?.();
  };
  return (
    <section className="min-w-0">
      {!owner && <><h2 className="text-lg font-medium">Contenus publiés</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_14rem]">
          <label className="grid gap-1 text-sm font-medium">Rechercher un titre<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} className={`${adminInput} h-11`} /></label>
          <label className="grid gap-1 text-sm font-medium">Statut<select value={status} onChange={(e) => setFilter(e.target.value as ContentStatus | "")} className={`${adminInput} h-11`}><option value="">Tous</option>{(["pending", "published", "hidden", "removed"] as const).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></label>
        </div></>}
      {err && <p role="alert" className="mt-3 text-sm text-danger">{err}</p>}
      <ul className="mt-3 grid gap-2">{list?.map((c) => { const k = keyOf(c); return (
        <li key={k} data-content={k} className="min-w-0 rounded-xl bg-white p-3 ring-1 ring-ink-900/8">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            {c.name != null ? <Link href={contentHref[c.kind](c.content_id)} className="min-w-0 font-medium [overflow-wrap:anywhere] hover:text-pine-700">{c.name || "Sans titre"}</Link> : <span className="font-medium text-ink-500">Contenu supprimé</span>}
            <Badge tone={c.status === "published" ? "pine" : c.status === "removed" ? "neutral" : "ember"}>{STATUS_LABEL[c.status]}</Badge></div>
          <p className="mt-1 text-xs text-ink-500">{KIND_LABEL[c.kind]} · par {c.owner} · {day(c.updated_at)}{c.reports > 0 && ` · ${c.reports} signalement${c.reports > 1 ? "s" : ""} en attente`}</p>
          {(c.status === "hidden" || c.status === "removed") && <p className="mt-1 text-sm text-ink-700 [overflow-wrap:anywhere]">{REASONS[c.reason ?? ""] ?? "Motif non précisé"} : {c.message}<span className="block text-xs text-ink-500">{c.purged ? "Supprimé définitivement. Rétablir permet à l'auteur de republier." : c.contested ? "Contestation en cours : la suppression définitive attend." : c.purge_at && `Suppression définitive à partir du ${day(c.purge_at)}.`}</span></p>}
          {c.status === "pending" && c.message && <p className="mt-1 text-sm text-ink-700 [overflow-wrap:anywhere]">{c.message}{c.kind === "event" && " Ouvrez la page et vérifiez le site affiché à côté du bouton d'inscription."}</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            {decisionsFor(c.status).map((d) => <Button key={d} className="min-h-11" size="sm" variant={d === "remove" || d === "reject" ? "ghost" : "secondary"} disabled={busy} aria-expanded={DECISIONS[d].form ? open?.key === k && open.d === d : undefined}
              onClick={() => DECISIONS[d].form ? setOpen(open?.key === k && open.d === d ? null : { key: k, d }) : void act(setStatus(c.kind, c.content_id, DECISIONS[d].to))}>{DECISIONS[d].label}</Button>)}
            {(c.status === "hidden" || c.status === "removed") && !c.purged && <Button className="min-h-11" size="sm" variant="ghost" disabled={busy} onClick={() => void act(panel("admin_set_contested", { p_kind: c.kind, p_id: c.content_id, p_contested: !c.contested }))}>{c.contested ? "Clore la contestation" : "Contestation reçue"}</Button>}
          </div>
          {open?.key === k && <DecisionForm key={open.d} submit={`${DECISIONS[open.d].label} ce contenu`} note={NOTE[open.d]!} busy={busy} onCancel={() => setOpen(null)} onSubmit={(r, m) => void act(setStatus(c.kind, c.content_id, DECISIONS[open.d].to, r, m))} />}
        </li>); })}{list && !list.length && <li className="text-sm text-ink-500">Aucun contenu.</li>}</ul>
      {list?.length === 100 && <p className="mt-3 text-sm text-ink-500">Les 100 plus récents sont affichés : précisez la recherche pour voir les autres.</p>}
    </section>
  );
}
