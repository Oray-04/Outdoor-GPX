"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ContactEmail } from "@/components/legal/legal-page";
import { useAuth } from "@/lib/auth";
import { REASONS } from "@/lib/moderation";
import { panel } from "@/lib/panel";
import { readStore } from "@/lib/store";
import { SUSPENDED_KEY, useSync } from "@/lib/sync";

interface Decision { reason: string; message: string; at: string }
interface Status { sanction: (Decision & { level: "suspended" | "banned" }) | null; warnings: Decision[] }
const day = (s: string) => new Date(s).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });

/** « Mon espace » : suspension et avertissements, avec le motif, l'explication et la voie de contestation. */
export function AccountNotice() {
  const { user } = useAuth(), uid = user?.id;
  const [s, setS] = useState<(Status & { uid: string }) | null>(null);
  useEffect(() => { let dead = false; if (uid) void panel<Status>("my_account_status").then((r) => { if (!dead) setS(r.data && Array.isArray(r.data.warnings) ? { ...r.data, uid } : null); }); return () => { dead = true; }; }, [uid]);
  if (!s || s.uid !== uid || (!s.sanction && !s.warnings.length)) return null;
  return (
    <section data-account-notice className="mb-6 grid gap-4 rounded-2xl bg-white p-5 text-sm text-ink-700 ring-1 ring-ink-900/8">
      {s.sanction && <div role="status"><h2 className="text-lg font-medium text-ink-900">Votre compte est {s.sanction.level === "banned" ? "suspendu définitivement" : "suspendu"} depuis le {day(s.sanction.at)}</h2>
        <p className="mt-2 [overflow-wrap:anywhere]">Motif : {REASONS[s.sanction.reason] ?? REASONS.autre}. {s.sanction.message}</p>
        <p className="mt-2">Vous ne pouvez plus rien publier, signaler ni synchroniser. Vous pouvez toujours consulter et exporter vos données, corriger votre identité et supprimer votre compte. Ce que vous modifiez reste sur cet appareil.</p></div>}
      {!!s.warnings.length && <div><h2 className="text-lg font-medium text-ink-900">{s.warnings.length > 1 ? "Avertissements" : "Avertissement"}</h2><ul className="mt-2 grid gap-2">{s.warnings.map((w) => <li key={w.at} className="[overflow-wrap:anywhere]">{day(w.at)} : {REASONS[w.reason] ?? REASONS.autre}. {w.message}</li>)}</ul></div>}
      <p>Pour contester, écrivez à <ContactEmail />.</p>
    </section>
  );
}

/** Sur toutes les pages, dès que la base refuse un enregistrement pour ce motif (aucune requête de plus pour les autres comptes). */
export function SuspendedBanner() {
  const { user } = useAuth(), { status } = useSync(); // le statut change à chaque essai : le bandeau est alors réévalué
  if (!user || status === "off" || readStore<string | null>(SUSPENDED_KEY, null) !== user.id) return null;
  return <p role="status" data-suspended className="border-b border-warn/40 bg-warn/10 px-4 py-3 text-center text-sm text-ink-900">Votre compte est suspendu : vos modifications restent sur cet appareil. <Link href="/compte" className="inline-block py-2 font-medium underline">Voir le motif</Link></p>;
}
