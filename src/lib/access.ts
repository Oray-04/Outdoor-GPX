/**
 * Mode d'accès du site (fixé au build) :
 * - NEXT_PUBLIC_SIGNUP_OPEN = "1" : inscription libre ; sinon accès sur invitation (comptes créés par l'administrateur).
 *   À doubler côté Supabase (Authentication > Sign In / Providers > « Allow new users to sign up » désactivé) : c'est là que la fermeture est réellement appliquée.
 * - NEXT_PUBLIC_PRIVATE = "1" : phase de test, le site demande aux moteurs de recherche de ne pas l'indexer.
 */
export const SIGNUP_OPEN = process.env.NEXT_PUBLIC_SIGNUP_OPEN === "1";
export const PRIVATE_SITE = process.env.NEXT_PUBLIC_PRIVATE === "1";
/** NEXT_PUBLIC_LOCK = "1" : tout le site réservé aux comptes (mur de connexion). Indépendant de la non-indexation. */
export const LOCKED_SITE = process.env.NEXT_PUBLIC_LOCK === "1";
/** Lien d'invitation ou de réinitialisation : l'utilisateur doit choisir son mot de passe. */
export const PASSWORD_FLAG = "crete:set-password";
/**
 * Clé de site Cloudflare Turnstile (CAPTCHA gratuit, sans suivi publicitaire). Vide = pas de CAPTCHA.
 * À activer en même temps dans Supabase (Authentication > Attack Protection > CAPTCHA, fournisseur Turnstile, clé secrète).
 */
export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";
