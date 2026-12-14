"use client";
import { useEffect, useRef } from "react";

/**
 * Rangée défilante horizontale (onglets, pastilles) : avec la classe « scroll-row », le bord droit est fondu
 * tant qu'il reste du contenu à droite, pour signaler la suite au doigt. Le fondu disparaît en fin de défilement.
 */
export function useScrollFade<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const upd = () => { if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 2) el.dataset.end = ""; else delete el.dataset.end; };
    upd();
    el.addEventListener("scroll", upd, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(upd) : null; ro?.observe(el);
    return () => { el.removeEventListener("scroll", upd); ro?.disconnect(); };
  }, []);
  return ref;
}
