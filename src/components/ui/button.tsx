import Link from "next/link";
import clsx from "clsx";
import type { ComponentProps } from "react";

const base =
  "press inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-[background-color,border-color,color] duration-150 ease-out active:duration-0 disabled:opacity-45 disabled:pointer-events-none whitespace-nowrap";
const variants = {
  primary: "bg-ember-600 text-white hover:bg-ember-700 active:bg-ember-800",
  brand: "bg-pine-700 text-white hover:bg-pine-800 active:bg-pine-900",
  secondary: "bg-white text-ink-900 border border-ink-900/15 hover:border-ink-900/30 hover:bg-ink-50 active:border-ink-900/40 active:bg-ink-100",
  ghost: "text-ink-700 hover:bg-ink-900/[0.06] active:bg-ink-900/[0.12]",
  onDark: "bg-white/10 text-white border border-white/20 hover:bg-white/15 hover:border-white/35 active:bg-white/25",
} as const;
const sizes = { sm: "h-10 px-4 text-sm lg:h-9", md: "h-11 px-5 text-[0.9375rem]", lg: "h-13 px-7 text-base" } as const;

/** Classes d'un bouton, pour les éléments qui ne peuvent pas utiliser le composant (ex. bouton d'un formulaire existant). */
export const buttonClass = (variant: keyof typeof variants = "primary", size: keyof typeof sizes = "md", extra?: string) => clsx(base, variants[variant], sizes[size], extra);

type Props = { variant?: keyof typeof variants; size?: keyof typeof sizes; className?: string };

export function Button({ variant = "primary", size = "md", className, ...p }: Props & ComponentProps<"button">) {
  return <button className={clsx(base, variants[variant], sizes[size], className)} {...p} />;
}

export function ButtonLink({ variant = "primary", size = "md", className, ...p }: Props & ComponentProps<typeof Link>) {
  return <Link className={clsx(base, variants[variant], sizes[size], className)} {...p} />;
}
