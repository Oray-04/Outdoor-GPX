"use client";
import { useEffect, useState } from "react";
import { ContactEmail } from "@/components/legal/legal-page";
import { useAuth } from "@/lib/auth";
import { REASONS } from "@/lib/moderation";
import { panel } from "@/lib/panel";

/** Prévient la personne que sa présentation publique a été vidée : date, motif, explication, contact. */
export function ProfileNotice() {
  const { user } = useAuth(), uid = user?.id;
  const [n, setN] = useState<{ uid: string; reason: string; message: string; decided_at: string } | null>(null);
  useEffect(() => { let dead = false; if (uid) void panel<{ reason: string; message: string; decided_at: string }[]>("my_profile_notice").then((r) => { if (!dead) setN(Array.isArray(r.data) && r.data[0] ? { uid, ...r.data[0] } : null); }); return () => { dead = true; }; }, [uid]);
  if (!n || n.uid !== uid) return null;
  return <div role="status" data-profile-notice className="mb-4 rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm text-ink-900"><p className="font-medium">Votre présentation publique a été vidée le {new Date(n.decided_at).toLocaleDateString("fr-FR")}</p><p className="mt-1 [overflow-wrap:anywhere]">{REASONS[n.reason] ?? "Motif"} : {n.message}</p><p className="mt-1">Vous n&apos;êtes pas d&apos;accord ? Écrivez à <ContactEmail />.</p></div>;
}
