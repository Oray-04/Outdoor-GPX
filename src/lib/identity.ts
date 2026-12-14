/**
 * Règles d'identité des comptes : identifiant, prénom, nom, mot de passe.
 * Les mêmes règles sont appliquées par la base (migration 20261214000000_account_identity.sql) :
 * le navigateur ne fait qu'aider à les respecter avant l'envoi.
 */

export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/;
export const RESERVED_USERNAMES = ["admin", "administrateur", "administrator", "root", "support", "contact", "crete", "moderateur", "moderator", "system", "invite"];

export const normalizeUsername = (u: string) => u.trim().toLowerCase();

/** Message d'erreur pour un identifiant, ou null s'il est valide (la disponibilité est vérifiée à part). */
export function usernameError(raw: string): string | null {
  const u = normalizeUsername(raw);
  if (!u) return "Choisissez un identifiant.";
  if (u.includes("@")) return "L'identifiant ne peut pas contenir « @ ».";
  if (u.length < 3) return "3 caractères minimum.";
  if (u.length > 30) return "30 caractères maximum.";
  if (/[^a-z0-9._-]/.test(u)) return "Lettres sans accents, chiffres, point, tiret et tiret bas uniquement.";
  if (!USERNAME_RE.test(u)) return "Doit commencer et finir par une lettre ou un chiffre.";
  if (RESERVED_USERNAMES.includes(u)) return "Cet identifiant est réservé.";
  return null;
}

/** Prénom (obligatoire) ou nom : 1 à 60 / 80 caractères, sans balises. */
export function nameError(raw: string, { label, max, required }: { label: string; max: number; required: boolean }): string | null {
  const v = raw.trim();
  if (!v) return required ? `Indiquez votre ${label}.` : null;
  if (v.length > max) return `${max} caractères maximum.`;
  if (/[<>\u0000-\u001f]/.test(v)) return "Caractères non autorisés.";
  return null;
}

export interface PasswordRule { id: string; label: string; ok: boolean }

/** Exigences du mot de passe, affichées en direct. Doivent correspondre au réglage Supabase (voir docs/securite.md). */
export function passwordRules(pw: string, ctx: { username?: string; email?: string } = {}): PasswordRule[] {
  const low = pw.toLowerCase(), u = normalizeUsername(ctx.username ?? ""), mail = (ctx.email ?? "").trim().toLowerCase();
  const local = mail.split("@")[0];
  return [
    { id: "len", label: "8 caractères minimum", ok: pw.length >= 8 },
    { id: "lower", label: "Une lettre minuscule", ok: /[a-z]/.test(pw) },
    { id: "upper", label: "Une lettre majuscule", ok: /[A-Z]/.test(pw) },
    { id: "digit", label: "Un chiffre", ok: /\d/.test(pw) },
    { id: "personal", label: "Différent de votre identifiant et de votre e-mail", ok: !!pw && !(u.length >= 3 && low.includes(u)) && !(local.length >= 3 && low.includes(local)) },
  ];
}
export const passwordOk = (pw: string, ctx?: { username?: string; email?: string }) => pw.length <= 72 && passwordRules(pw, ctx).every((r) => r.ok);

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const emailError = (raw: string) => !raw.trim() ? "Indiquez votre adresse e-mail." : EMAIL_RE.test(raw.trim()) ? null : "Adresse e-mail invalide.";

/** Le champ de connexion contient-il un e-mail (sinon : un identifiant) ? */
export const isEmailIdentifier = (v: string) => v.includes("@");

/** Nom à afficher pour l'utilisateur connecté : prénom, sinon nom de profil local ; jamais l'adresse e-mail. */
export function displayNameOf(firstName: string | null | undefined, localName?: string | null): string | null {
  const f = firstName?.trim(); if (f) return f;
  const l = localName?.trim(); if (l && !l.includes("@")) return l;
  return null;
}

/** Message sous la confirmation : correspondance en direct, sans attendre l'envoi. */
export function confirmState(pw: string, pw2: string, touched: boolean): "ok" | "mismatch" | null {
  if (!pw2) return null;
  if (pw === pw2) return "ok";
  return touched || pw2.length >= pw.length ? "mismatch" : null;
}
