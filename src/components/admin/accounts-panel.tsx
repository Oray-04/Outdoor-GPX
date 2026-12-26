"use client";
import { REASONS } from "@/lib/moderation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { panel, type AdminMember } from "@/lib/panel";
import { adminInput, DecisionForm } from "./decision-form";
import { PublicationsPanel } from "./publications-panel";

type What = "bio" | "contents" | Sanction;
type Sanction = "avertir" | "suspendre" | "bannir";
const SANCTIONS: Record<Sanction, { label: string; submit: string; note: string }> = {
  avertir: { label: "Avertir", submit: "Envoyer l'avertissement", note: "Le compte n'est pas bloqué. La personne lit l'avertissement dans « Mon espace »." },
  suspendre: { label: "Suspendre", submit: "Suspendre ce compte", note: "Plus aucun enregistrement ni publication, même sur un appareil déjà connecté. Lecture, export et suppression du compte restent possibles. Ses contenus déjà publiés restent visibles : masquez-les un par un si besoin." },
  bannir: { label: "Bannir", submit: "Bannir ce compte", note: "Comme une suspension, et l'adresse e-mail est refusée à l'inscription pendant 12 mois (seulement une fois le contrôle des inscriptions activé dans Supabase). Ses contenus déjà publiés restent visibles : masquez-les un par un si besoin." },
};
const day = (s: string) => new Date(s).toLocaleDateString("fr-FR");
/** Recherche d'un compte. L'adresse e-mail sert à chercher, elle n'est jamais affichée. */
export function AccountsPanel({ onChange }: { onChange: () => void }) {
  const [query, setQuery] = useState(""), [list, setList] = useState<AdminMember[] | null>(null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ id: string; what: What } | null>(null);
  const search = async () => { setBusy(true); const r = await panel<AdminMember[]>("admin_members", { p_query: query }); setBusy(false); setErr(r.error); setList(r.data); };
  const clear = async (id: string, reason: string, message: string) => {
    setBusy(true); const { error } = await panel("admin_clear_bio", { p_user: id, p_reason: reason, p_message: message }); setBusy(false);
    if (error) setErr(error); else { setOpen(null); await search(); }
  };
  const sanction = async (id: string, action: Sanction | "reactiver", reason: string | null = null, message = "") => {
    setBusy(true); const { error } = await panel("admin_sanction", { p_user: id, p_action: action, p_reason: reason, p_message: message }); setBusy(false);
    if (error) setErr(error); else { setOpen(null); await search(); }
  };
  const toggle = (id: string, what: What) => setOpen(open?.id === id && open.what === what ? null : { id, what });
  return (
    <section className="min-w-0"><h2 className="text-lg font-medium">Rechercher un compte</h2>
      <form role="search" className="mt-3 flex max-w-xl flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); setOpen(null); void search(); }}>
        <label className="grid min-w-0 flex-1 basis-56 gap-1 text-sm font-medium">Identifiant, adresse e-mail exacte ou repère du compte<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" className={`${adminInput} h-11`} /></label>
        <Button type="submit" variant="brand" disabled={busy || query.trim().length < 3}>Rechercher</Button>
      </form>
      <p className="mt-2 text-xs text-ink-500">3 caractères au moins. Les adresses e-mail et les noms ne sont pas affichés.</p>
      {err && <p role="alert" className="mt-3 text-sm text-danger">{err}</p>}
      <ul className="mt-3 grid gap-2">{list?.map((m) => (
        <li key={m.id} data-member={m.id} className="min-w-0 rounded-xl bg-white p-3 ring-1 ring-ink-900/8">
          <div className="flex flex-wrap items-baseline justify-between gap-2"><p className="min-w-0 font-medium [overflow-wrap:anywhere]">{m.username ?? `Compte ${m.id.slice(0, 8)}`}</p>{m.is_admin && <Badge tone="pine">Administrateur</Badge>}{m.sanction && <Badge tone="ember">{m.sanction === "banned" ? "Banni" : "Suspendu"}</Badge>}</div>
          <p className="mt-1 text-xs text-ink-500">Repère {m.id.slice(0, 8)} · inscrit le {new Date(m.created_at).toLocaleDateString("fr-FR")}</p>
          <p className="mt-1 text-sm text-ink-700">{m.published} contenu(s) publié(s) · {m.moderated} masqué(s) ou supprimé(s) · {m.reports_received} signalement(s) reçu(s) · {m.reports_rejected} envoyé(s) puis rejeté(s)</p>
          {m.sanction && <p className="mt-2 text-sm text-ink-700 [overflow-wrap:anywhere]">{m.sanction === "banned" ? "Banni" : "Suspendu"} le {day(m.sanctioned_at!)} : {REASONS[m.sanction_reason!] ?? REASONS.autre}. {m.sanction_message}</p>}
          {!!m.warnings?.length && <details className="mt-1 text-sm text-ink-700"><summary className="min-h-11 cursor-pointer content-center">{m.warnings.length} avertissement(s)</summary><ul className="grid gap-1">{m.warnings.map((w) => <li key={w.at} className="[overflow-wrap:anywhere]">{day(w.at)} : {REASONS[w.reason] ?? REASONS.autre}. {w.message}</li>)}</ul></details>}
          {m.bio && <p className="mt-2 whitespace-pre-line text-sm text-ink-700 [overflow-wrap:anywhere]">Présentation : {m.bio}</p>}
          <div className="mt-2 flex flex-wrap gap-2"><Button className="min-h-11" size="sm" variant="secondary" aria-expanded={open?.id === m.id && open.what === "contents"} onClick={() => toggle(m.id, "contents")}>Voir ses contenus</Button>
            {m.bio && <Button className="min-h-11" size="sm" variant="ghost" aria-expanded={open?.id === m.id && open.what === "bio"} onClick={() => toggle(m.id, "bio")}>Vider la présentation</Button>}
            {!m.is_admin && (Object.keys(SANCTIONS) as Sanction[]).filter((a) => a === "avertir" || (a === "suspendre" ? !m.sanction : m.sanction !== "banned")).map((a) => <Button key={a} className="min-h-11" size="sm" variant="ghost" aria-expanded={open?.id === m.id && open.what === a} onClick={() => toggle(m.id, a)}>{SANCTIONS[a].label}</Button>)}
            {m.sanction && <Button className="min-h-11" size="sm" variant="secondary" disabled={busy} onClick={() => void sanction(m.id, "reactiver")}>Réactiver</Button>}</div>
          {open?.id === m.id && (open.what === "bio"
            ? <DecisionForm submit="Vider la présentation" note="Le compte garde son nom et ses contenus. Le même texte ne pourra pas être remis." omit={["trace_inapproprie"]} busy={busy} onCancel={() => setOpen(null)} onSubmit={(r, t) => void clear(m.id, r, t)} />
            : open.what !== "contents" ? <DecisionForm key={open.what} submit={SANCTIONS[open.what].submit} note={SANCTIONS[open.what].note} busy={busy} onCancel={() => setOpen(null)} onSubmit={(r, t) => void sanction(m.id, open.what as Sanction, r, t)} />
            : <PublicationsPanel owner={m.id} onChange={onChange} />)}
        </li>))}{list && !list.length && <li className="text-sm text-ink-500">Aucun compte trouvé.</li>}</ul>
    </section>
  );
}
