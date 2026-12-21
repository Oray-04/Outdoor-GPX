import type { SVGProps } from "react";

/**
 * Tracé libre : un segment droit entre deux boules, dessiné comme l'icône « Route » (tracé sinueux) du mode
 * « Suivre les chemins » : même grille 24 px, même épaisseur, mêmes boules aux mêmes positions.
 */
export function StraightSegment({ className, ...p }: SVGProps<SVGSVGElement>) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...p}>
      <circle cx="6" cy="19" r="3" />
      <path d="M7.95 16.72 16.05 7.28" />
      <circle cx="18" cy="5" r="3" />
    </svg>
  );
}
