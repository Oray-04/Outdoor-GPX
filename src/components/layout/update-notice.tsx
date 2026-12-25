"use client";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";

const CURRENT = process.env.NEXT_PUBLIC_REV_SHA ?? "", BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
/** Au plus une vérification par tranche de 10 min, seulement quand la page est regardée. */
const EVERY_MS = 10 * 60_000;

/**
 * Prévient un onglet resté ouvert qu'une nouvelle version du site est en ligne.
 * Rien n'est rechargé d'office : un tracé en cours de dessin ne doit jamais être perdu.
 */
export function UpdateNotice() {
  const [next, setNext] = useState<string | null>(null), [ignored, setIgnored] = useState<string | null>(null);
  const embedded = usePathname().startsWith("/integrer");
  useEffect(() => {
    if (!CURRENT || embedded) return;
    let last = Date.now();
    const check = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < EVERY_MS) return;
      last = Date.now();
      try {
        const r = await fetch(`${BASE}/version.json`, { cache: "no-store" }); if (!r.ok) return;
        const { sha } = (await r.json()) as { sha?: unknown };
        if (typeof sha === "string" && sha) setNext(sha === CURRENT ? null : sha);
      } catch { /* hors ligne : on réessaiera */ }
    };
    const iv = setInterval(check, EVERY_MS + 1000);
    document.addEventListener("visibilitychange", check); window.addEventListener("focus", check);
    return () => { clearInterval(iv); document.removeEventListener("visibilitychange", check); window.removeEventListener("focus", check); };
  }, [embedded]);
  const show = !!next && next !== ignored && !embedded;
  return (
    <div role="status" aria-live="polite">
      {show && <div data-update-notice className="fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[110] mx-auto flex max-w-md items-center gap-1 rounded-2xl bg-white py-2 pl-4 pr-2 text-sm font-medium text-ink-900 shadow-lift ring-1 ring-ink-900/8 md:bottom-6">
        <span className="min-w-0 flex-1">Nouvelle version disponible</span>
        <Button variant="ghost" className="shrink-0 px-3!" onClick={() => setIgnored(next)}>Plus tard</Button>
        <Button variant="brand" className="shrink-0 px-4!" onClick={() => location.reload()}>Recharger</Button>
      </div>}
    </div>
  );
}
