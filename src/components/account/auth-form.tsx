"use client";
import { Field, Req, RequiredLegend } from "@/components/ui/field";
import { useRef, useState } from "react";
import Link from "next/link";
import { Loader2, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CloudCard } from "./cloud-card";
import { useAuth } from "@/lib/auth";
import { LOCKED_SITE, SIGNUP_OPEN, TURNSTILE_SITE_KEY } from "@/lib/access";
import { Turnstile, type TurnstileHandle } from "./turnstile";

type Mode = "signin" | "signup" | "magic" | "reset";
const TITLES: Record<Mode, string> = { signin: "Connexion", signup: "Créer un compte", magic: "Lien de connexion par e-mail", reset: "Mot de passe oublié" };

export function AuthForm({ gate = false }: { gate?: boolean } = {}) {
  const auth = useAuth();
  const [mode, setMode] = useState<Mode>("signin");
  const [email, setEmail] = useState(""); const [pw, setPw] = useState("");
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
  const inp = "h-11 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (lockUntil > Date.now()) return;
    setBusy(true); setMsg(null);
    let err: string | null = null, ok = "";
    const tok = captcha ?? undefined;
    if (mode === "signin") err = await auth.signIn(email.trim(), pw, tok);
    else if (mode === "signup" && !SIGNUP_OPEN) err = "Les inscriptions sont fermées : l'accès se fait sur invitation.";
    else if (mode === "signup") { err = !cgu ? "Acceptez les conditions d'utilisation pour créer un compte." : pw.length < 8 ? "Mot de passe trop court (8 caractères minimum)." : await auth.signUp(email.trim(), pw, tok); ok = "Compte créé. Si la confirmation par e-mail est activée, ouvrez le lien reçu pour finaliser."; }
    else if (mode === "magic") { err = await auth.magicLink(email.trim(), tok); ok = "Lien envoyé : consultez votre boîte mail."; }
    else { err = await auth.resetPassword(email.trim(), tok); ok = "Si un compte existe, un e-mail de réinitialisation a été envoyé."; }
    setBusy(false); if (needCaptcha) turnstile.current?.reset();
    setMsg(err ? { ok: false, text: err } : ok ? { ok: true, text: ok } : null);
    const sentMail = !err && (mode === "magic" || mode === "reset"), n = err ? fails + 1 : 0;
    setFails(n);
    if (n >= 5 || sentMail) { const until = Date.now() + 60_000; setLockUntil(until); const iv = setInterval(() => { tick((x) => x + 1); if (Date.now() >= until) clearInterval(iv); }, 1000); if (n >= 5) setFails(0); }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-14 sm:px-6">
      <h1 className="page-title font-semibold">{auth.user ? "Mon compte" : TITLES[mode]}</h1>
      {auth.enabled && !auth.user && (gate || !SIGNUP_OPEN) && <div className="mt-6 flex items-start gap-3 rounded-xl bg-ink-50 px-4 py-3 text-sm text-ink-700 ring-1 ring-ink-900/8" data-invite-only>
        <Lock className="mt-1 size-4 shrink-0 text-ink-500" strokeWidth={1.5} aria-hidden="true" />
        <p>{gate && <><span className="font-medium text-ink-900">Site en test privé.</span> </>}Accès sur invitation : les comptes sont créés par l&apos;administrateur. Vous avez reçu une invitation ? Ouvrez le lien de l&apos;e-mail pour choisir votre mot de passe.</p>
      </div>}
      {!auth.enabled || auth.user ? <div className="mt-6 rounded-2xl bg-white p-5 ring-1 ring-ink-900/8"><CloudCard /></div> : (
        <form onSubmit={submit} className="mt-6 grid gap-4 rounded-2xl bg-white p-5 ring-1 ring-ink-900/8"><RequiredLegend />
          <Field l="Adresse e-mail" required><input required type="email" autoComplete="email" className={inp} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          {(mode === "signin" || mode === "signup") && <Field l="Mot de passe" required hint={mode === "signup" ? "8 caractères minimum." : undefined}><input required type="password" minLength={mode === "signup" ? 8 : undefined} autoComplete={mode === "signup" ? "new-password" : "current-password"} className={inp} value={pw} onChange={(e) => setPw(e.target.value)} /></Field>}
          {mode === "signup" && <label className="flex items-start gap-3 text-sm" data-cgu>
            <input type="checkbox" required checked={cgu} onChange={(e) => setCgu(e.target.checked)} className="mt-1 size-4 shrink-0 accent-[var(--color-pine-600)]" aria-describedby="cgu-note" />
            <span>J&apos;ai lu et j&apos;accepte les <Link href="/cgu" target="_blank" className="font-medium text-pine-700 underline">conditions d&apos;utilisation</Link>. <Req /></span>
          </label>}
          {mode === "magic" && <p className="text-xs text-ink-500">Réservé aux comptes déjà créés{SIGNUP_OPEN ? " : pour un nouveau compte, utilisez « Créer un compte »" : ""}.</p>}
          {needCaptcha && <div className="grid gap-1"><Turnstile ref={turnstile} siteKey={TURNSTILE_SITE_KEY} onToken={(t) => { setCaptcha(t); if (t) setCaptchaErr(false); }} onError={() => setCaptchaErr(true)} />{captchaErr && <p role="alert" className="text-sm text-danger">Vérification anti-robot indisponible : rechargez la page ou désactivez un bloqueur de contenu.</p>}</div>}
          <Button type="submit" size="lg" disabled={busy || locked || !auth.ready || (mode === "signup" && !cgu) || (needCaptcha && !captcha)}>{busy && <Loader2 className="size-4 animate-spin" />}{mode === "signin" ? "Se connecter" : mode === "signup" ? "Créer mon compte" : "Envoyer"}</Button>
          {locked && <p className="text-xs text-ink-500" data-auth-cooldown>Nouvel essai possible dans {Math.ceil((lockUntil - Date.now()) / 1000)} s.</p>}
          {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-pine-700" : "text-sm text-danger"}>{msg.text}</p>}
          <div className="mt-2 grid border-t border-ink-900/[0.08] pt-4 text-sm" data-auth-links>
            {mode !== "signin" && <button type="button" className="min-h-10 text-left font-medium text-pine-700 underline decoration-pine-700/35 decoration-1 underline-offset-4 transition-colors hover:decoration-pine-700" onClick={() => { setMode("signin"); setMsg(null); }}>J'ai déjà un compte</button>}
            {SIGNUP_OPEN && mode !== "signup" && <button type="button" className="min-h-10 text-left font-medium text-pine-700 underline decoration-pine-700/35 decoration-1 underline-offset-4 transition-colors hover:decoration-pine-700" onClick={() => { setMode("signup"); setMsg(null); }}>Créer un compte</button>}
            {mode !== "magic" && <button type="button" className="min-h-10 text-left font-medium text-pine-700 underline decoration-pine-700/35 decoration-1 underline-offset-4 transition-colors hover:decoration-pine-700" onClick={() => { setMode("magic"); setMsg(null); }}>Recevoir un lien de connexion</button>}
            {mode !== "reset" && <button type="button" className="min-h-10 text-left font-medium text-pine-700 underline decoration-pine-700/35 decoration-1 underline-offset-4 transition-colors hover:decoration-pine-700" onClick={() => { setMode("reset"); setMsg(null); }}>Mot de passe oublié</button>}
          </div>
        </form>
      )}
      {auth.enabled && !auth.user && <p id="cgu-note" className="mt-4 text-xs leading-relaxed text-ink-500">Votre e-mail et votre mot de passe servent uniquement à votre compte et aux e-mails indispensables ; hébergés par Supabase, en France ; compte supprimable à tout moment. <Link href="/confidentialite" className="font-medium text-pine-700 underline decoration-pine-700/35 underline-offset-4 hover:decoration-pine-700">Confidentialité</Link>.</p>}
      {!LOCKED_SITE && <p className="mt-6 text-sm text-ink-500">Sans compte, tout fonctionne en local. <Link href="/compte" className="font-medium text-pine-700 underline decoration-pine-700/35 underline-offset-4 hover:decoration-pine-700">Retour à mon espace</Link></p>}
    </div>
  );
}
