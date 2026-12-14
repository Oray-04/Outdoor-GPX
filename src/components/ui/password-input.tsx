"use client";
import { useState, type InputHTMLAttributes } from "react";
import { Eye, EyeOff } from "lucide-react";

/**
 * Champ mot de passe avec son propre bouton œil (afficher / masquer).
 * Chaque instance garde son état : deux champs sur une même page sont indépendants.
 */
export function PasswordInput({ className = "", invalid, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, "type"> & { invalid?: boolean }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <input {...props} type={shown ? "text" : "password"} aria-invalid={invalid || undefined} spellCheck={false} autoCapitalize="off" autoCorrect="off"
        className={`${className} pr-12`} data-password-field />
      <button type="button" onClick={() => setShown((s) => !s)} aria-pressed={shown} aria-label={shown ? "Masquer le mot de passe" : "Afficher le mot de passe"}
        title={shown ? "Masquer" : "Afficher"} data-eye
        className="absolute inset-y-0 right-0 grid w-11 place-items-center rounded-r-lg text-ink-500 transition-colors hover:text-ink-900 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-pine-600">
        {shown ? <EyeOff className="size-[1.1rem]" strokeWidth={1.75} aria-hidden="true" /> : <Eye className="size-[1.1rem]" strokeWidth={1.75} aria-hidden="true" />}
      </button>
    </span>
  );
}
