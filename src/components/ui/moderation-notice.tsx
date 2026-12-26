"use client";
import { REASONS, STATUS_LABEL, useModeration, type ContentKind } from "@/lib/moderation";
import { ContactEmail } from "@/components/legal/legal-page";

const NOUN: Record<ContentKind, string> = { route: "Ce parcours", event: "Cet événement", collection: "Cette collection" };
const day = (s: string) => new Date(s).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

/** Prévient l'auteur (et lui seul) que son contenu n'est pas visible du public, avec le motif et la voie de contestation. */
export function ModerationNotice({ kind, id, className = "" }: { kind: ContentKind; id: string; className?: string }) {
  const m = useModeration(kind, id);
  if (!m) return null;
  return (
    <section role="status" data-moderation={m.status} className={`rounded-2xl bg-white p-5 text-sm text-ink-700 ring-1 ring-ink-900/8 ${className}`}>
      <h2 className="text-lg font-medium text-ink-900">{STATUS_LABEL[m.status]}</h2>
      <p className="mt-1">{NOUN[kind]} n&apos;est pas visible du public{m.status === "pending" ? " pour le moment : nous devons d'abord vérifier la publication." : "."}</p>
      {m.reason && <p className="mt-2"><span className="text-ink-500">Motif : </span>{REASONS[m.reason] ?? REASONS.autre}</p>}
      {m.message && <p className="mt-1 whitespace-pre-line [overflow-wrap:anywhere]"><span className="text-ink-500">Explication : </span>{m.message}</p>}
      {m.status !== "pending" && <>
        <p className="mt-2">{m.contested ? "Votre contestation est en cours d'examen : la suppression de la version publiée est suspendue." : <>{m.purge_at && Date.parse(m.purge_at) > Date.now() ? `La version publiée sera supprimée définitivement le ${day(m.purge_at)}. ` : ""}Pour contester, écrivez à <ContactEmail />.</>}</p>
        <p className="mt-1 text-ink-500">Votre copie personnelle reste dans votre espace.</p></>}
    </section>
  );
}
