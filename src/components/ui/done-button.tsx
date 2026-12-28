"use client";
import { useCallback, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Vrai pendant un court instant après `fire()` : sert à montrer la coche de confirmation. */
export function useFlash(ms = 1400): [boolean, () => void] {
  const [on, setOn] = useState(false), t = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  return [on, useCallback(() => { clearTimeout(t.current); setOn(true); t.current = setTimeout(() => setOn(false), ms); }, [ms])];
}

/**
 * Contenu d'un bouton à trois états (repos, envoi, fait), superposés dans la même case : la taille du bouton ne change pas.
 * `tight` : bouton sans icône trop étroit pour « coche + mot », la coche s'affiche seule.
 */
export function DoneLabel({ icon, children, done, busy = false, ok = false, tight = false }: { icon?: ReactNode; children: ReactNode; done: string; busy?: boolean; ok?: boolean; tight?: boolean }) {
  const s = busy ? "busy" : ok ? "ok" : "idle", spin = <Loader2 className="size-4 animate-spin" aria-hidden="true" />;
  const layer = (on: boolean) => ({ "data-on": on || undefined, "aria-hidden": !on, className: "inline-flex items-center gap-2" });
  return (
    <span className="done-label" data-state={s} data-icon={icon ? "" : undefined}>
      <span {...layer(s === "idle" || (busy && !!icon))}>{busy ? icon && spin : icon}{children}</span>
      {!icon && <span {...layer(busy)}>{busy && <>{spin}<span className="sr-only">Enregistrement en cours</span></>}</span>}
      <span {...layer(s === "ok")}><svg viewBox="0 0 24 24" className="done-tick size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path pathLength="1" d="M4 12l5 5L20 6" /></svg><span className={tight ? "sr-only" : undefined}>{done}</span></span>
    </span>
  );
}

/** Bouton qui confirme par une coche brève quand `onAct` répond vrai ; sinon il reste tel quel (le message d'erreur de l'écran suffit). */
export function DoneButton({ icon, children, done, onAct, ms, ...p }: { icon?: ReactNode; children: ReactNode; done: string; onAct: () => boolean | Promise<boolean>; ms?: number } & Omit<ComponentProps<typeof Button>, "children" | "onClick">) {
  const [ok, fire] = useFlash(ms);
  return <Button {...p} onClick={async () => { if (await onAct()) fire(); }}><DoneLabel icon={icon} done={done} ok={ok}>{children}</DoneLabel></Button>;
}

/** Copie : la coche reste un peu plus longtemps, le temps de lire « Copié ». */
export const CopyButton = (p: Omit<ComponentProps<typeof DoneButton>, "done" | "ms">) => <DoneButton done="Copié" ms={1800} {...p} />;
