"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { REASONS } from "@/lib/moderation";

export const adminInput = "w-full min-w-0 rounded-lg border border-ink-200 bg-white px-3 text-sm font-normal text-ink-900";
/** Motif + phrase lue par l'auteur : exigés pour masquer, supprimer, rejeter ou vider une présentation. */
export function DecisionForm({ submit, note, busy, omit = [], onSubmit, onCancel }: { submit: string; note: string; busy: boolean; omit?: string[]; onSubmit: (reason: string, message: string) => void; onCancel: () => void }) {
  const [reason, setReason] = useState(""), [message, setMessage] = useState(""), [tried, setTried] = useState(false);
  const short = message.trim().length < 10;
  return (
    <form noValidate className="mt-3 grid max-w-xl gap-3" onSubmit={(e) => { e.preventDefault(); setTried(true); if (reason && !short) onSubmit(reason, message.trim()); }}>
      <Field l="Motif" required error={tried && !reason ? "Choisissez un motif." : null}><select required aria-invalid={tried && !reason} value={reason} onChange={(e) => setReason(e.target.value)} className={`${adminInput} h-11`}><option value="">Choisir…</option>{Object.entries(REASONS).filter(([v]) => !omit.includes(v)).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      <Field l="Explication lue par l'auteur" required hint="Dites précisément ce qui pose problème." error={tried && short ? "Écrivez une phrase d'au moins 10 caractères." : null}><textarea required aria-invalid={tried && short} maxLength={500} rows={3} value={message} onChange={(e) => setMessage(e.target.value)} className={`${adminInput} py-2`} /></Field>
      <p className="text-xs text-ink-500">{note}</p>
      <div className="flex flex-wrap gap-2"><Button type="submit" variant="brand" disabled={busy}>{submit}</Button><Button type="button" variant="ghost" onClick={onCancel}>Annuler</Button></div>
    </form>
  );
}
