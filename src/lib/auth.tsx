"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";
import { cloud, cloudConfig, cloudEnabled } from "./cloud";
import { BASE } from "./url";
import { PASSWORD_FLAG } from "./access";
import { displayNameOf, isEmailIdentifier, normalizeUsername } from "./identity";

/** Identité du compte (prénom, nom, identifiant) : privée, lue uniquement par son titulaire. */
export interface Identity { firstName: string | null; lastName: string | null; username: string | null }
export interface SignUpData { firstName: string; lastName: string; username: string; email: string; password: string }

interface AuthCtx {
  enabled: boolean;
  ready: boolean;
  user: User | null;
  isAdmin: boolean;
  identity: Identity | null;
  /** Nom à afficher (prénom) ; null si inconnu. Jamais l'adresse e-mail. */
  name: string | null;
  /** identifier : identifiant OU adresse e-mail. captcha : jeton Turnstile, exigé par Supabase quand la protection CAPTCHA est activée */
  signIn: (identifier: string, password: string, captcha?: string) => Promise<string | null>;
  signUp: (data: SignUpData, captcha?: string) => Promise<string | null>;
  /** true / false, ou null si la vérification est impossible (hors ligne…) */
  usernameAvailable: (username: string) => Promise<boolean | null>;
  updateIdentity: (patch: Partial<Identity>) => Promise<string | null>;
  magicLink: (email: string, captcha?: string) => Promise<string | null>;
  resetPassword: (email: string, captcha?: string) => Promise<string | null>;
  signOut: () => Promise<void>;
}
const Ctx = createContext<AuthCtx | null>(null);

const redirect = () => `${location.origin}${BASE}/connexion/`;
/** Messages d'erreur courants en français ; sinon message d'origine. */
export const fr = (m: string) =>
  /invalid login|invalid_credentials/i.test(m) ? "Identifiant, e-mail ou mot de passe incorrect." :
  /already registered|already been registered/i.test(m) ? "Un compte existe déjà avec cet e-mail." :
  /database error saving new user/i.test(m) ? "Inscription impossible : cet identifiant vient peut-être d'être pris. Choisissez-en un autre." :
  /password should be at least|password should contain/i.test(m) ? "Mot de passe trop simple : respectez les exigences indiquées." :
  /email not confirmed|email_not_confirmed/i.test(m) ? "Adresse e-mail non confirmée : ouvrez le lien reçu par e-mail." :
  /rate limit|rate_limited|too many/i.test(m) ? "Trop de tentatives : patientez quelques minutes." :
  /captcha/i.test(m) ? "Vérification anti-robot échouée ou expirée : recommencez la vérification." :
  /weak|pwned|leaked/i.test(m) ? "Mot de passe trop faible ou déjà divulgué : choisissez-en un autre." :
  /failed to fetch|network|fetch failed/i.test(m) ? "Service injoignable : vérifiez votre connexion internet." : m;

/** Erreurs de la base lors d'une modification d'identité. */
const identityError = (e: { code?: string; message: string }) =>
  e.code === "23505" ? "Cet identifiant est déjà utilisé." :
  e.code === "23514" ? "Valeur refusée : vérifiez le format des champs." :
  e.code === "42501" ? "Modification non autorisée." : fr(e.message);

/** Connexion par identifiant : la fonction Edge « login » retrouve l'e-mail côté serveur et renvoie la session. */
async function signInWithUsername(identifier: string, password: string, captcha?: string): Promise<string | null> {
  const r = await fetch(`${cloudConfig.url}/functions/v1/login`, {
    method: "POST", headers: { "content-type": "application/json", apikey: cloudConfig.key },
    body: JSON.stringify({ identifier: normalizeUsername(identifier), password, captchaToken: captcha }),
  });
  const j = await r.json().catch(() => ({} as Record<string, string>));
  if (!r.ok || !j.access_token) return fr(String(j.error ?? (r.status === 404 ? "Connexion par identifiant indisponible pour le moment : utilisez votre adresse e-mail." : "invalid_credentials")));
  const { error } = await cloud()!.auth.setSession({ access_token: j.access_token, refresh_token: j.refresh_token });
  return error ? fr(error.message) : null;
}

const fromMeta = (u: User | null): Identity | null => {
  const m = (u?.user_metadata ?? {}) as Record<string, unknown>, s = (k: string) => (typeof m[k] === "string" && (m[k] as string).trim()) || null;
  return u ? { firstName: s("first_name"), lastName: s("last_name"), username: s("username") } : null;
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [ready, setReady] = useState(!cloudEnabled);
  const [isAdmin, setAdmin] = useState(false);
  const [identity, setIdentity] = useState<Identity | null>(null);

  useEffect(() => {
    // lien d'invitation ou de réinitialisation : à lire avant que le client n'efface l'adresse
    if (typeof location !== "undefined" && /type=(invite|recovery)/.test(location.hash + location.search)) sessionStorage.setItem(PASSWORD_FLAG, "1");
    const c = cloud(); if (!c) return;
    c.auth.getSession().then(({ data }) => { setUser(data.session?.user ?? null); setReady(true); });
    const { data: sub } = c.auth.onAuthStateChange((e, session) => {
      setUser(session?.user ?? null);
      if (e === "PASSWORD_RECOVERY") sessionStorage.setItem(PASSWORD_FLAG, "1");
      // invité ou mot de passe oublié : direction « Mon espace » pour choisir le mot de passe
      if (session?.user && sessionStorage.getItem(PASSWORD_FLAG) && !location.pathname.startsWith(`${BASE}/compte`)) location.assign(`${BASE}/compte/#mot-de-passe`);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  const loadIdentity = useCallback(async (u: User | null) => {
    const c = cloud(); if (!c || !u) { setIdentity(null); return; }
    setIdentity((cur) => cur ?? fromMeta(u)); // affichage immédiat ; la base fait foi ensuite
    const { data, error } = await c.rpc("my_profile");
    const row = Array.isArray(data) ? data[0] : null;
    if (!error && row) setIdentity({ firstName: row.first_name ?? null, lastName: row.last_name ?? null, username: row.username ?? null });
  }, []);

  const uid = user?.id ?? null;
  useEffect(() => {
    const c = cloud(); if (!c || !user) { setAdmin(false); setIdentity(null); return; }
    c.rpc("is_admin").then(({ data }) => setAdmin(data === true)); // statut de l'utilisateur connecté uniquement (la colonne n'est plus lisible publiquement)
    void loadIdentity(user);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recharger seulement quand le compte change, pas à chaque rafraîchissement de jeton
  }, [uid, loadIdentity]);

  const wrap = useCallback(async (fn: () => Promise<{ error: { message: string } | null }>) => {
    try { const { error } = await fn(); return error ? fr(error.message) : null; } catch { return "Service indisponible. Vérifiez votre connexion."; }
  }, []);

  const value = useMemo<AuthCtx>(() => ({
    enabled: cloudEnabled, ready, user, isAdmin, identity,
    name: displayNameOf(identity?.firstName),
    signIn: async (identifier, password, captcha) => {
      const id = identifier.trim();
      if (isEmailIdentifier(id)) return wrap(() => cloud()!.auth.signInWithPassword({ email: id, password, options: { captchaToken: captcha } }));
      try { return await signInWithUsername(id, password, captcha); } catch { return "Service indisponible. Vérifiez votre connexion."; }
    },
    signUp: (d, captcha) => wrap(() => cloud()!.auth.signUp({
      email: d.email.trim(), password: d.password,
      options: { emailRedirectTo: redirect(), captchaToken: captcha, data: { first_name: d.firstName.trim(), last_name: d.lastName.trim() || null, username: normalizeUsername(d.username) } },
    })),
    usernameAvailable: async (u) => {
      try { const { data, error } = await cloud()!.rpc("username_available", { candidate: normalizeUsername(u) }); return error || typeof data !== "boolean" ? null : data; /* null : plafond atteint ou service indisponible → vérification à l'envoi */ } catch { return null; }
    },
    updateIdentity: async (patch) => {
      const c = cloud(); if (!c || !user) return "Connectez-vous d'abord.";
      const row: Record<string, string | null> = {};
      if ("firstName" in patch) row.first_name = patch.firstName?.trim() || null;
      if ("lastName" in patch) row.last_name = patch.lastName?.trim() || null;
      if ("username" in patch) row.username = patch.username ? normalizeUsername(patch.username) : null;
      try {
        const { error } = await c.from("profiles").update(row).eq("id", user.id);
        if (error) return identityError(error);
        await loadIdentity(user); return null;
      } catch { return "Service indisponible. Vérifiez votre connexion."; }
    },
    // lien de connexion : comptes existants uniquement (la création passe par l'inscription, où les CGU sont acceptées)
    magicLink: (email, captcha) => wrap(() => cloud()!.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect(), shouldCreateUser: false, captchaToken: captcha } })),
    resetPassword: (email, captcha) => wrap(() => cloud()!.auth.resetPasswordForEmail(email, { redirectTo: redirect(), captchaToken: captcha })),
    signOut: async () => { await cloud()?.auth.signOut(); },
  }), [ready, user, isAdmin, identity, wrap, loadIdentity]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useAuth doit être utilisé dans <AuthProvider>");
  return c;
}
