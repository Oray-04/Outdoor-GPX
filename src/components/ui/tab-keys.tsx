"use client";
import { useEffect } from "react";

/**
 * Navigation clavier commune à toutes les barres d'onglets (role="tablist") :
 * flèches gauche/droite pour passer d'un onglet à l'autre, Début/Fin pour le premier et le dernier.
 * L'onglet atteint est activé, comme sur les systèmes d'exploitation.
 */
export function TabKeys() {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
      const tab = (e.target as HTMLElement | null)?.closest<HTMLElement>('[role="tab"]'), list = tab?.closest('[role="tablist"]');
      if (!tab || !list) return;
      const tabs = [...list.querySelectorAll<HTMLElement>('[role="tab"]')].filter((t) => !t.hasAttribute("disabled") && t.getAttribute("aria-disabled") !== "true");
      const i = tabs.indexOf(tab); if (i < 0) return;
      const next = e.key === "Home" ? tabs[0] : e.key === "End" ? tabs[tabs.length - 1] : tabs[(i + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
      e.preventDefault(); next.focus(); next.click(); next.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k);
  }, []);
  return null;
}
