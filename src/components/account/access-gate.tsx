"use client";
import { usePathname } from "next/navigation";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { LOCKED_SITE } from "@/lib/access";
import { AuthForm } from "./auth-form";

/** Pages consultables sans compte même en phase privée : connexion et informations légales (obligatoires). */
const OPEN = ["/connexion", "/mentions-legales", "/confidentialite", "/cookies", "/cgu", "/licences"];

/**
 * Phase de test privée : tout le site est réservé aux comptes (créés sur invitation).
 * Sans session, seule la connexion s'affiche à la place de la page demandée.
 */
export function AccessGate({ children }: { children: React.ReactNode }) {
  const auth = useAuth(), path = (usePathname() ?? "/").replace(/\/$/, "") || "/";
  if (!LOCKED_SITE || !auth.enabled || OPEN.some((p) => path === p || path.startsWith(`${p}/`))) return <>{children}</>;
  if (!auth.ready) return <p className="flex min-h-[50vh] items-center justify-center gap-2 text-sm text-ink-500" data-access-loading><Loader2 className="size-4 animate-spin" />Chargement…</p>;
  if (auth.user) return <>{children}</>;
  return (
    <div data-access-gate>
      <AuthForm gate />
    </div>
  );
}
