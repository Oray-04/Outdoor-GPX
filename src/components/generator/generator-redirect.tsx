"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

/** Redirige l'ancienne page « Générer une boucle » vers « Créer un parcours », mode génération (favoris, liens partagés). */
export function GeneratorRedirect() {
  const router = useRouter();
  useEffect(() => { router.replace("/creer/?mode=generer"); }, [router]);
  return <p className="mx-auto max-w-md px-4 py-16 text-center text-sm text-ink-600">La génération de parcours se trouve désormais dans <Link href="/creer/?mode=generer" className="font-medium text-pine-700 underline">Créer un parcours</Link>.</p>;
}
