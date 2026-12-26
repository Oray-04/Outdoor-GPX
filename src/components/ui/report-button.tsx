"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { ContactEmail } from "@/components/legal/legal-page";
import { useAuth } from "@/lib/auth";
import type { ContentKind } from "@/lib/moderation";
import { myReport, REPORT_REASONS, sendReport, type ReportState } from "@/lib/reports";

const NOUN: Record<ContentKind, string> = { route: "ce parcours", event: "cet événement", collection: "cette collection" };
const DONE: Record<ReportState, string> = { nouveau: "Vous avez signalé ce contenu. Nous allons l'examiner.", traite: "Votre signalement a été traité. Merci.", rejete: "Votre signalement a été examiné : nous n'avons pas retenu de problème." };
const input = "w-full min-w-0 rounded-lg border border-ink-200 bg-white px-3 text-sm font-normal text-ink-900";

/** « Signaler » sur un contenu publié par un autre membre. Sans compte : l'e-mail de contact. */
export function ReportButton({ kind, id, className = "" }: { kind: ContentKind; id: string; className?: string }) {
  const { user, enabled } = useAuth(), uid = user?.id;
  const [open, setOpen] = useState(false), [done, setDone] = useState<ReportState | null>(null);
  const [reason, setReason] = useState(""), [message, setMessage] = useState("");
  const [tried, setTried] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null);
  // déjà signalé ? demandé seulement à l'ouverture, pour ne pas ajouter une requête à chaque page vue
  useEffect(() => {
    if (!open || !uid) return;
    let dead = false; myReport(kind, id).then((s) => { if (!dead) setDone(s); }).catch(() => {});
    return () => { dead = true; };
  }, [open, uid, kind, id]);
  if (!enabled) return null;
  const submit = async () => {
    setTried(true); if (!reason || busy) return;
    setBusy(true); const e = await sendReport(kind, id, reason, message).catch(() => "Envoi impossible. Vérifiez votre connexion."); setBusy(false);
    if (e) setErr(e); else { setErr(null); setDone("nouveau"); }
  };
  return (
    <div className={className} data-report={kind}>
      <Button className="min-h-11" size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}><Flag className="size-4" />Signaler {NOUN[kind]}</Button>
      {open && <div className="mt-2 max-w-xl rounded-2xl bg-white p-5 text-sm text-ink-700 ring-1 ring-ink-900/8">
        {!user ? <p><Link href="/connexion" className="font-medium text-pine-700 underline">Connectez-vous</Link> pour signaler ce contenu, ou écrivez à <ContactEmail /> en précisant l&apos;adresse de la page et la raison.</p>
          : done ? <p role="status">{DONE[done]}</p>
          : <form noValidate className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
            <Field l="Motif" required error={tried && !reason ? "Choisissez un motif." : null}><select required aria-invalid={tried && !reason} value={reason} onChange={(e) => setReason(e.target.value)} className={`${input} h-11`}><option value="">Choisir…</option>{Object.entries(REPORT_REASONS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
            <Field l="Précisions (facultatif)" hint="N'indiquez pas de données personnelles."><textarea maxLength={500} rows={3} value={message} onChange={(e) => setMessage(e.target.value)} className={`${input} py-2`} /></Field>
            <p className="text-xs text-ink-500">L&apos;auteur ne saura pas qui a signalé son contenu.</p>
            {err && <p role="alert" className="text-danger">{err}</p>}
            <div className="flex flex-wrap gap-2"><Button type="submit" variant="brand" disabled={busy}>{busy ? "Envoi…" : "Envoyer"}</Button><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Annuler</Button></div>
          </form>}
      </div>}
    </div>
  );
}
