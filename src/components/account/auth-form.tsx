"use client";
import { Field, Req, RequiredLegend } from "@/components/ui/field";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, Circle, Loader2, Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { CloudCard } from "./cloud-card";
import { useAuth } from "@/lib/auth";
import { LOCKED_SITE, SIGNUP_OPEN, TURNSTILE_SITE_KEY } from "@/lib/access";
import { confirmState, emailError, nameError, passwordOk, passwordRules, usernameError } from "@/lib/identity";
import { Turnstile, type TurnstileHandle } from "./turnstile";

type Mode = "signin" | "signup" | "magic" | "reset";
const TITLES: Record<Mode, string> = { signin: "Connexion", signup: "Créer un compte", magic: "Lien de connexion par e-mail", reset: "Mot de passe oublié" };
const INTROS: Partial<Record<Mode, string>> = {
  signin: "Connectez-vous avec votre identifiant ou votre adresse e-mail.",
  signup: "Quelques informations pour créer votre espace. Votre prénom sert à vous saluer ; il n'est pas publié.",
  magic: "Recevez un lien de connexion à usage unique.",
  reset: "Indiquez l'adresse e-mail de votre compte : vous recevrez un lien pour choisir un nouveau mot de passe.",
};
export const inp = "h-11 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm transition-colors aria-[invalid=true]:border-danger focus:border-pine-600";
const linkCls = "font-medium text-pine-700 underline decoration-pine-700/35 decoration-1 underline-offset-4 transition-colors hover:decoration-pine-700";

type Avail = "idle" | "checking" | "free" | "taken" | "unknown";

/** Liste des exigences du mot de passe, cochées en direct. */
export function PasswordChecklist({ pw, username, email }: { pw: string; username?: string; email?: string }) {
  return (
    <ul className="grid gap-1 text-xs font-normal sm:grid-cols-2" aria-label="Exigences du mot de passe" data-pw-rules>
      {passwordRules(pw, { username, email }).map((r) => (
        <li key={r.id} className={`flex items-center gap-1.5 ${r.ok ? "text-pine-700" : "text-ink-500"}`} data-ok={r.ok}>
          {r.ok ? <Check className="size-3.5 shrink-0" strokeWidth={2.25} aria-hidden="true" /> : <Circle className="size-3 shrink-0" strokeWidth={1.75} aria-hidden="true" />}
          <span>{r.label}<span className="sr-only">{r.ok ? " : respecté" : " : à respecter"}</span></span>
        </li>))}
    </ul>
  );
}

export function AuthForm({ gate = false }: { gate?: boolean } = {}) {
  const auth = useAuth();
  const [mode, setMode] = useState<Mode>("signin");
  const [ident, setIdent] = useState(""); const [email, setEmail] = useState(""); const [pw, setPw] = useState(""); const [pw2, setPw2] = useState("");
  const [first, setFirst] = useState(""); const [last, setLast] = useState(""); const [user, setUser] = useState("");
  const [touched, setTouched] = useState<Record<string, boolean>>({}); const [tried, setTried] = useState(false);
  const [avail, setAvail] = useState<Avail>("idle");
  const [busy, setBusy] = useState(false);
  const [cgu, setCgu] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // vérification anti-robot (si configurée) : un jeton par envoi
  const [captcha, setCaptcha] = useState<string | null>(null), [captchaErr, setCaptchaErr] = useState(false);
  const turnstile = useRef<TurnstileHandle>(null);
  const needCaptcha = !!TURNSTILE_SITE_KEY;
  // soumissions répétées : après 5 échecs, formulaire bloqué 60 s ; e-mails (lien, réinitialisation) : un envoi par minute
  const [fails, setFails] = useState(0), [lockUntil, setLockUntil] = useState(0), [, tick] = useState(0);
  const locked = lockUntil > Date.now();
  const touch = (k: string) => () => setTouched((t) => ({ ...t, [k]: true }));
  const show = (k: string) => tried || touched[k];

  // disponibilité de l'identifiant, vérifiée pendant la saisie (après une courte pause)
  const userErr = usernameError(user);
  useEffect(() => {
    if (mode !== "signup" || !user || userErr) { setAvail("idle"); return; }
    setAvail("checking");
    let live = true;
    const t = setTimeout(async () => { const ok = await auth.usernameAvailable(user); if (live) setAvail(ok === null ? "unknown" : ok ? "free" : "taken"); }, 400);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seule la saisie relance la vérification
  }, [user, mode, userErr]);

  const errs: Record<string, string | null> = mode === "signup" ? {
    first: nameError(first, { label: "prénom", max: 60, required: true }),
    last: nameError(last, { label: "nom", max: 80, required: true }),
    user: userErr ?? (avail === "taken" ? "Cet identifiant est déjà utilisé. Essayez-en un autre." : null),
    email: emailError(email),
    pw: !pw ? "Choisissez un mot de passe." : passwordOk(pw, { username: user, email }) ? null : "Le mot de passe ne respecte pas toutes les exigences.",
    pw2: !pw2 ? "Confirmez le mot de passe." : pw2 !== pw ? "Les deux mots de passe ne correspondent pas." : null,
    cgu: cgu ? null : "Acceptez les conditions d'utilisation pour créer un compte.",
  } : mode === "signin" ? {
    ident: ident.trim() ? null : "Indiquez votre identifiant ou votre adresse e-mail.",
    pw: pw ? null : "Indiquez votre mot de passe.",
  } : { email: emailError(email) };
  const firstErr = Object.entries(errs).find(([, v]) => v)?.[0];
  const conf = confirmState(pw, pw2, !!touched.pw2 || tried);

  function switchMode(m: Mode) { setMode(m); setMsg(null); setTried(false); setTouched({}); setPw(""); setPw2(""); }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (lockUntil > Date.now()) return;
    setTried(true);
    if (firstErr) { document.querySelector<HTMLElement>(`[data-field="${firstErr}"]`)?.focus(); return; }
    if (mode === "signup" && avail === "checking") return;
    setBusy(true); setMsg(null);
    let err: string | null = null, ok = "";
    const tok = captcha ?? undefined;
    if (mode === "signin") err = await auth.signIn(ident, pw, tok);
    else if (mode === "signup" && !SIGNUP_OPEN) err = "Les inscriptions sont fermées : l'accès se fait sur invitation.";
    else if (mode === "signup") {
      err = await auth.signUp({ firstName: first, lastName: last, username: user, email, password: pw }, tok);
      ok = `Compte créé, ${first.trim()} ! Si un e-mail de confirmation vous est envoyé, ouvrez le lien qu'il contient pour finaliser. Vous pourrez ensuite vous connecter avec « ${user.trim().toLowerCase()} » ou votre adresse e-mail.`;
      if (!err) { setPw(""); setPw2(""); }
    }
    else if (mode === "magic") { err = await auth.magicLink(email.trim(), tok); ok = "Lien envoyé : consultez votre boîte mail."; }
    else { err = await auth.resetPassword(email.trim(), tok); ok = "Si un compte existe avec cette adresse, un e-mail de réinitialisation vient d'être envoyé."; }
    setBusy(false); if (needCaptcha) turnstile.current?.reset();
    setMsg(err ? { ok: false, text: err } : ok ? { ok: true, text: ok } : null);
    const sentMail = !err && (mode === "magic" || mode === "reset"), n = err ? fails + 1 : 0;
    setFails(n);
    if (n >= 5 || sentMail) { const until = Date.now() + 60_000; setLockUntil(until); const iv = setInterval(() => { tick((x) => x + 1); if (Date.now() >= until) clearInterval(iv); }, 1000); if (n >= 5) setFails(0); }
  }

  const E = (k: string) => (show(k) ? errs[k] ?? null : null);

  return (
    <div className={`mx-auto px-4 py-14 sm:px-6 ${mode === "signup" && !auth.user ? "max-w-xl" : "max-w-md"}`}>
      <h1 className="page-title font-semibold">{auth.user ? "Mon compte" : TITLES[mode]}</h1>
      {!auth.user && auth.enabled && INTROS[mode] && <p className="mt-2 text-sm text-ink-600">{INTROS[mode]}</p>}
      {auth.enabled && !auth.user && (gate || !SIGNUP_OPEN) && mode !== "signup" && <div className="mt-6 flex items-start gap-3 rounded-xl bg-ink-50 px-4 py-3 text-sm text-ink-700 ring-1 ring-ink-900/8" data-invite-only>
        <Lock className="mt-1 size-4 shrink-0 text-ink-500" strokeWidth={1.5} aria-hidden="true" />
        <p>{gate && <><span className="font-medium text-ink-900">Site en test privé.</span> </>}{SIGNUP_OPEN ? "Connectez-vous ou créez un compte pour accéder au site." : <>Accès sur invitation : les comptes sont créés par l&apos;administrateur. Vous avez reçu une invitation ? Ouvrez le lien de l&apos;e-mail pour choisir votre mot de passe.</>}</p>
      </div>}
      {!auth.enabled || auth.user ? <div className="mt-6 rounded-2xl bg-white p-5 ring-1 ring-ink-900/8"><CloudCard /></div> : (
        <form onSubmit={submit} noValidate className="mt-6 grid gap-5 rounded-2xl bg-white p-5 ring-1 ring-ink-900/8 sm:p-6" data-auth-mode={mode}>
          <RequiredLegend />

          {mode === "signin" && <>
            <Field l="Adresse e-mail ou identifiant" required error={E("ident")}>
              <input data-field="ident" name="identifier" type="text" inputMode="email" autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false}
                className={inp} value={ident} onChange={(e) => setIdent(e.target.value)} onBlur={touch("ident")} aria-invalid={!!E("ident")} placeholder="prenom.nom ou vous@exemple.fr" />
            </Field>
            <div className="grid gap-1">
              <Field l="Mot de passe" required error={E("pw")}>
                <PasswordInput data-field="pw" name="password" autoComplete="current-password" className={inp} value={pw} onChange={(e) => setPw(e.target.value)} onBlur={touch("pw")} invalid={!!E("pw")} />
              </Field>
              <button type="button" className={`justify-self-end text-xs ${linkCls}`} onClick={() => switchMode("reset")}>Mot de passe oublié ?</button>
            </div>
          </>}

          {mode === "signup" && <>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field l="Prénom" required error={E("first")}>
                <input data-field="first" name="given-name" autoComplete="given-name" maxLength={60} className={inp} value={first} onChange={(e) => setFirst(e.target.value)} onBlur={touch("first")} aria-invalid={!!E("first")} />
              </Field>
              <Field l="Nom" required error={E("last")}>
                <input data-field="last" name="family-name" autoComplete="family-name" maxLength={80} className={inp} value={last} onChange={(e) => setLast(e.target.value)} onBlur={touch("last")} aria-invalid={!!E("last")} />
              </Field>
            </div>
            <div className="grid gap-1.5">
              <Field l="Identifiant" required error={E("user") ?? (avail === "taken" && user ? "Cet identifiant est déjà utilisé. Essayez-en un autre." : null)} hint="3 à 30 caractères : lettres sans accents, chiffres, point, tiret. Il vous servira à vous connecter.">
                <input data-field="user" name="username" autoComplete="username" autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={30}
                  className={inp} value={user} onChange={(e) => setUser(e.target.value.replace(/\s/g, ""))} onBlur={touch("user")} aria-invalid={!!E("user") || avail === "taken"} placeholder="ex. camille.durand" />
              </Field>
              <p className="min-h-4 text-xs" aria-live="polite" data-username-status={avail}>
                {avail === "checking" && <span className="inline-flex items-center gap-1 text-ink-500"><Loader2 className="size-3 animate-spin" aria-hidden="true" />Vérification…</span>}
                {avail === "free" && <span className="inline-flex items-center gap-1 text-pine-700"><Check className="size-3.5" strokeWidth={2.25} aria-hidden="true" />Identifiant disponible</span>}
                {avail === "unknown" && <span className="text-ink-500">Disponibilité vérifiée à l&apos;envoi.</span>}
              </p>
            </div>
            <Field l="Adresse e-mail" required error={E("email")} hint="Pour confirmer le compte et récupérer votre mot de passe. Jamais affichée sur le site.">
              <input data-field="email" name="email" type="email" autoComplete="email" className={inp} value={email} onChange={(e) => setEmail(e.target.value)} onBlur={touch("email")} aria-invalid={!!E("email")} />
            </Field>
            <div className="grid gap-2">
              <Field l="Mot de passe" required error={E("pw")}>
                <PasswordInput data-field="pw" name="new-password" autoComplete="new-password" maxLength={72} className={inp} value={pw} onChange={(e) => setPw(e.target.value)} onBlur={touch("pw")} invalid={!!E("pw")} />
              </Field>
              <PasswordChecklist pw={pw} username={user} email={email} />
            </div>
            <div className="grid gap-1">
              <Field l="Confirmation du mot de passe" required error={show("pw2") && !pw2 ? "Confirmez le mot de passe." : null}>
                <PasswordInput data-field="pw2" name="confirm-password" autoComplete="new-password" maxLength={72} className={inp} value={pw2} onChange={(e) => setPw2(e.target.value)} onBlur={touch("pw2")} invalid={conf === "mismatch"} />
              </Field>
              <p className="min-h-4 text-xs" aria-live="polite" data-confirm={conf ?? "vide"}>
                {conf === "ok" && <span className="inline-flex items-center gap-1 text-pine-700"><Check className="size-3.5" strokeWidth={2.25} aria-hidden="true" />Les mots de passe correspondent</span>}
                {conf === "mismatch" && <span role="alert" className="inline-flex items-center gap-1 text-danger"><X className="size-3.5" strokeWidth={2.25} aria-hidden="true" />Les deux mots de passe ne correspondent pas.</span>}
              </p>
            </div>
            <label className="flex items-start gap-3 text-sm" data-cgu>
              <input data-field="cgu" type="checkbox" checked={cgu} onChange={(e) => setCgu(e.target.checked)} className="mt-1 size-4 shrink-0 accent-[var(--color-pine-600)]" aria-describedby="cgu-note" aria-invalid={!!E("cgu")} />
              <span>J&apos;ai lu et j&apos;accepte les <Link href="/cgu" target="_blank" className={linkCls}>conditions d&apos;utilisation</Link>. <Req /></span>
            </label>
            {E("cgu") && <p role="alert" className="-mt-3 text-xs text-danger">{E("cgu")}</p>}
          </>}

          {(mode === "magic" || mode === "reset") && <Field l="Adresse e-mail" required error={E("email")}>
            <input data-field="email" name="email" type="email" autoComplete="email" className={inp} value={email} onChange={(e) => setEmail(e.target.value)} onBlur={touch("email")} aria-invalid={!!E("email")} />
          </Field>}
          {mode === "magic" && <p className="text-xs text-ink-500">Réservé aux comptes déjà créés{SIGNUP_OPEN ? " : pour un nouveau compte, utilisez « Créer un compte »" : ""}.</p>}

          {needCaptcha && <div className="grid gap-1"><Turnstile ref={turnstile} siteKey={TURNSTILE_SITE_KEY} onToken={(t) => { setCaptcha(t); if (t) setCaptchaErr(false); }} onError={() => setCaptchaErr(true)} />{captchaErr && <p role="alert" className="text-sm text-danger">Vérification anti-robot indisponible : rechargez la page ou désactivez un bloqueur de contenu.</p>}</div>}
          <Button type="submit" size="lg" disabled={busy || locked || !auth.ready || (needCaptcha && !captcha)}>{busy && <Loader2 className="size-4 animate-spin" />}{mode === "signin" ? "Se connecter" : mode === "signup" ? "Créer mon compte" : "Envoyer"}</Button>
          {locked && <p className="text-xs text-ink-500" data-auth-cooldown>Nouvel essai possible dans {Math.ceil((lockUntil - Date.now()) / 1000)} s.</p>}
          {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "rounded-lg bg-pine-50 px-3 py-2 text-sm text-pine-800" : "rounded-lg bg-danger/5 px-3 py-2 text-sm text-danger"} data-auth-msg={msg.ok ? "ok" : "err"}>{msg.text}</p>}
          <div className="grid border-t border-ink-900/[0.08] pt-4 text-sm" data-auth-links>
            {mode !== "signin" && <button type="button" className={`min-h-10 text-left ${linkCls}`} onClick={() => switchMode("signin")}>J&apos;ai déjà un compte</button>}
            {SIGNUP_OPEN && mode !== "signup" && <button type="button" className={`min-h-10 text-left ${linkCls}`} onClick={() => switchMode("signup")}>Créer un compte</button>}
            {mode !== "magic" && mode !== "signup" && <button type="button" className={`min-h-10 text-left ${linkCls}`} onClick={() => switchMode("magic")}>Recevoir un lien de connexion</button>}
            {mode !== "reset" && mode !== "signin" && <button type="button" className={`min-h-10 text-left ${linkCls}`} onClick={() => switchMode("reset")}>Mot de passe oublié</button>}
          </div>
        </form>
      )}
      {auth.enabled && !auth.user && <p id="cgu-note" className="mt-4 text-xs leading-relaxed text-ink-500">Votre e-mail et votre mot de passe servent uniquement à votre compte et aux e-mails indispensables ; hébergés par Supabase, en France ; compte supprimable à tout moment. <Link href="/confidentialite" className={linkCls}>Confidentialité</Link>.</p>}
      {!LOCKED_SITE && <p className="mt-6 text-sm text-ink-500">Sans compte, tout fonctionne en local. <Link href="/compte" className={linkCls}>Retour à mon espace</Link></p>}
    </div>
  );
}
