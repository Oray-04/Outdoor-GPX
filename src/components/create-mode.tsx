"use client";
import Link from "next/link";
import clsx from "clsx";
import { PenLine, Sparkles } from "lucide-react";

/** « Créer un parcours » : choix entre le tracé à la main (éditeur) et la génération automatique d'une boucle. */
export function CreateModeSwitch({ mode }: { mode: "tracer" | "generer" }) {
  const opt = (m: "tracer" | "generer", href: string, label: string, I: typeof PenLine) => (
    <Link href={href} aria-current={mode === m ? "page" : undefined} replace
      className={clsx("inline-flex h-9 flex-1 items-center justify-center gap-2 rounded-lg text-xs font-medium transition-colors", mode === m ? "bg-white text-ink-950 shadow-card" : "text-ink-600 hover:text-ink-950")}>
      <I className="size-4" />{label}
    </Link>
  );
  return (
    <nav aria-label="Méthode de création" data-seg className="flex gap-1 rounded-xl bg-ink-900/[0.06] p-1" data-create-mode>
      {opt("tracer", "/creer/", "Tracer à la main", PenLine)}
      {opt("generer", "/creer/?mode=generer", "Générer un parcours", Sparkles)}
    </nav>
  );
}
