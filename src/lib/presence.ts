"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { prefersReducedMotion } from "./spring";

/** Durée commune des entrées et sorties de panneaux (ms). */
export const PRESENCE_MS = 280;

/**
 * Entrée et sortie animées d'un panneau rendu conditionnellement par son parent :
 * `shown` passe à vrai à l'image suivante (entrée), `close()` joue la sortie par le même chemin puis appelle `onClose`.
 */
export function useAnimatedClose(onClose: () => void) {
  const [shown, setShown] = useState(false);
  const closing = useRef(false), cb = useRef(onClose);
  cb.current = onClose;
  useEffect(() => { const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true))); return () => cancelAnimationFrame(r); }, []);
  const close = useCallback(() => {
    if (closing.current) return; closing.current = true; setShown(false);
    setTimeout(() => cb.current(), prefersReducedMotion() ? 0 : PRESENCE_MS);
  }, []);
  return { shown, close };
}

/** Classes partagées : voile, panneau latéral droit, fenêtre centrale. */
export const scrimCls = (shown: boolean) => `transition-opacity duration-200 ease-out ${shown ? "opacity-100" : "opacity-0"}`;
export const drawerCls = (shown: boolean) => `transition-transform duration-[280ms] ease-[cubic-bezier(0.32,0.72,0,1)] ${shown ? "translate-x-0" : "translate-x-[calc(100%+1rem)]"}`;
export const dialogCls = (shown: boolean) => `transition-[opacity,transform] duration-200 ease-out ${shown ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2"}`;
