"use client";
import { prefersReducedMotion } from "./spring";

/**
 * Retour haptique très court, réservé aux moments significatifs (calage du panneau, dépôt d'une ligne, suppression).
 * Sans effet là où le navigateur ne le permet pas (Safari sur iPhone) ou si l'utilisateur a demandé moins de mouvement.
 */
export function haptic(ms = 8) {
  if (typeof navigator === "undefined" || prefersReducedMotion()) return;
  try { navigator.vibrate?.(ms); } catch { /* non pris en charge */ }
}
