import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

/** Section éditoriale : en-tête sur grille (étiquette + titre à gauche, lien d'action à droite), contenu dessous. */
export function Section({ id, eyebrow, rule = false, title, action, children, tone = "light" }: {
  id?: string; eyebrow?: string; rule?: boolean; title: string; action?: { href: string; label: string }; children: ReactNode; tone?: "light" | "white";
}) {
  return (
    <section id={id} className={tone === "white" ? "bg-white" : ""}>
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
        <div className="mb-10 grid gap-4 lg:mb-12 lg:grid-cols-12 lg:items-end">
          <div className="lg:col-span-8">
            {eyebrow && <p className="eyebrow mb-3 flex items-center gap-3">{rule && <span className="h-px w-8 bg-brass-500" aria-hidden="true" />}{eyebrow}</p>}
            <h2 className="section-title text-ink-900">{title}</h2>
          </div>
          {action && <div className="lg:col-span-4 lg:text-right"><Link href={action.href} className="group inline-flex min-h-10 items-center gap-2 text-sm font-medium text-pine-700 transition-colors hover:text-pine-800">{action.label}<ArrowRight className="size-4" /></Link></div>}
        </div>
        {children}
      </div>
    </section>
  );
}
