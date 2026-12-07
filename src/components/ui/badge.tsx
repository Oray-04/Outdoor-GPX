import clsx from "clsx";
import type { ReactNode } from "react";

/** Mention d'état discrète : du texte coloré, sans pastille. */
const tones = {
  neutral: "text-ink-500",
  pine: "text-pine-700",
  ember: "text-ember-700",
  glacier: "text-glacier-600",
  dark: "text-white/85",
} as const;

export function Badge({ tone = "neutral", children, className }: { tone?: keyof typeof tones; children: ReactNode; className?: string }) {
  return <span className={clsx("inline-flex items-center gap-1 text-xs font-medium", tones[tone], className)}>{children}</span>;
}
