"use client";
import { useState } from "react";
import { Heart } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Favori : le cœur se remplit avec une petite impulsion à l'ajout, rien au retrait. Les deux libellés partagent la même case. */
export function FavButton({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const [pop, setPop] = useState(false);
  return (
    <Button variant="secondary" aria-pressed={on} onClick={() => { setPop(!on); onToggle(); }}>
      <Heart className={`size-4 ${on ? "fill-current text-ember-600" : ""} ${pop ? "fav-pop" : ""}`} onAnimationEnd={() => setPop(false)} />
      <span className="done-label" data-icon=""><span data-on={!on || undefined} aria-hidden={on}>Ajouter aux favoris</span><span data-on={on || undefined} aria-hidden={!on}>Dans vos favoris</span></span>
    </Button>
  );
}
