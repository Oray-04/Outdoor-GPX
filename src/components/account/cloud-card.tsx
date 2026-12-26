"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { CloudOff, RefreshCw, LogOut, Check, AlertTriangle, Loader2, Trash2, KeyRound } from "lucide-react";
import { PASSWORD_FLAG, TURNSTILE_SITE_KEY } from "@/lib/access";
import { Turnstile, type TurnstileHandle } from "./turnstile";
import { cloud } from "@/lib/cloud";
import { Button } from "@/components/ui/button";
import { fr, useAuth } from "@/lib/auth";
import { clearSyncPause, useSync } from "@/lib/sync";
import { PasswordInput } from "@/components/ui/password-input";
import { confirmState, passwordOk } from "@/lib/identity";
import { IdentityForm } from "./identity-form";
import { PasswordChecklist } from "./auth-form";

const DOC = "https://github.com/Oray-04/Outdoor-GPX/blob/claude/etape-1-interface/docs/supabase.md";

export function CloudCard() {
  const auth = useAuth();
  const sync = useSync();
  if (!auth.enabled) return (
    <div className="flex items-start gap-3 rounded-xl bg-ink-50 p-4 text-sm text-ink-700">
      <CloudOff className="mt-1 size-4 shrink-0" />
      <div><p className="font-medium">Mode local : comptes non activés</p><p className="mt-1">Données sur cet appareil uniquement. Pour les retrouver partout et publier, connectez une base Supabase : <a className="font-medium text-pine-700 underline" href={DOC} target="_blank" rel="noopener noreferrer">guide pas à pas</a>.</p></div>
    </div>
  );
  if (!auth.ready) return <p className="flex items-center gap-2 text-sm text-ink-500"><Loader2 className="size-4 animate-spin" />Chargement…</p>;
  if (!auth.user) return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-ink-50 p-4 text-sm"><p>Connectez-vous pour synchroniser vos données entre appareils et publier des parcours.</p><Link href="/connexion" className="inline-flex h-9 items-center rounded-xl bg-pine-600 px-4 font-medium text-white hover:bg-pine-700">Se connecter</Link></div>
  );
  return (
    <div className="grid gap-3 text-sm">
      <p data-connected-as>Connecté{auth.name ? <> en tant que <b>{auth.name}</b></> : ""}{auth.isAdmin && " · administrateur"}</p>
      <IdentityForm />
      <PasswordForm />
      <p className="flex flex-wrap items-center gap-2" aria-live="polite">
        {sync.status === "syncing" && <><Loader2 className="size-4 animate-spin" />Synchronisation…</>}
        {sync.status === "ok" && <><Check className="size-4 text-pine-600" />Synchronisé{sync.lastSync ? ` à ${new Date(sync.lastSync).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}` : ""} ({sync.pulled} reçu(s), {sync.pushed} envoyé(s))</>}
        {sync.status === "error" && <span className="inline-flex items-start gap-2 text-danger"><AlertTriangle className="mt-1 size-4 shrink-0" />Échec : {sync.error}</span>}
        {sync.status === "idle" && "En attente de synchronisation…"}
      </p>
      <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" onClick={() => { clearSyncPause(); void sync.syncNow(); }} disabled={sync.status === "syncing"}><RefreshCw className="size-4" />Synchroniser maintenant</Button><Button size="sm" variant="ghost" onClick={() => auth.signOut()}><LogOut className="size-4" />Se déconnecter</Button></div>
      <DeleteAccount />
      <p className="text-xs text-ink-500">Synchronisés : parcours, activités, collections, événements, favoris, profil, calques. Photos : sur cet appareil uniquement. Un parcours « Public » est visible de tous.</p>
    </div>
  );
}

/** Suppression du compte par l'utilisateur (droit à l'effacement) : compte, données synchronisées et contenus publiés. */
function DeleteAccount() {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const [word, setWord] = useState(""); const [wipe, setWipe] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [done, setDone] = useState(false);
  // réauthentification exigée par la base (moins de 10 min) : mot de passe ressaisi ici, ou lien de connexion par e-mail
  const [pw, setPw] = useState(""); const [mailSent, setMailSent] = useState(false);
  const [captcha, setCaptcha] = useState<string | null>(null); const turnstile = useRef<TurnstileHandle>(null);
  const run = async () => {
    const c = cloud(); if (!c || word.trim().toUpperCase() !== "SUPPRIMER") return;
    setBusy(true); setErr(null);
    if (pw) {
      const { error: e } = await c.auth.signInWithPassword({ email: auth.user?.email ?? "", password: pw, options: { captchaToken: captcha ?? undefined } });
      turnstile.current?.reset();
      if (e) { setBusy(false); setErr(/invalid login/i.test(e.message) ? "Mot de passe incorrect : le compte n'a pas été supprimé." : fr(e.message)); return; }
    }
    const { error } = await c.rpc("delete_my_account");
    if (error) { setBusy(false); setErr(/réauthentification/i.test(error.message) ? "Pour confirmer, saisissez votre mot de passe actuel (ou utilisez le lien envoyé par e-mail, puis revenez ici dans les 10 minutes)." : `Suppression impossible : ${error.message}. Réessayez ou écrivez-nous (page Mentions légales).`); return; }
    setPw("");
    await auth.signOut();
    if (wipe) {
      try { for (const k of Object.keys(localStorage)) if (k.startsWith("crete:") || k.startsWith("sb-")) localStorage.removeItem(k); sessionStorage.clear(); } catch { /* stockage indisponible */ }
      try { for (const k of await caches.keys()) await caches.delete(k); } catch { /* pas de cache */ }
    }
    setBusy(false); setDone(true);
  };
  if (done) return <p role="status" className="rounded-lg bg-pine-50 p-3 text-pine-800" data-account-deleted>Votre compte et toutes ses données en ligne ont été supprimés.{wipe ? " Les données de cet appareil ont aussi été effacées." : " Les données de cet appareil sont conservées : vous pouvez les effacer dans les réglages du navigateur."}</p>;
  return (
    <div className="rounded-xl border border-danger/30 p-3" data-delete-account>
      {!open ? <button type="button" className="text-sm font-medium text-danger underline" onClick={() => setOpen(true)}>Supprimer mon compte</button> : (
        <div className="grid gap-2">
          <p className="font-medium text-danger">Supprimer définitivement mon compte</p>
          <p className="text-xs text-ink-600">Le compte, toutes vos données synchronisées et vos contenus publiés (parcours, événements, collections) sont effacés de la base. Action irréversible : exportez vos données avant si besoin (page Administration, « Exporter tout »).</p>
          <label className="grid gap-1 text-xs font-medium">Tapez SUPPRIMER pour confirmer<input value={word} onChange={(e) => setWord(e.target.value)} className="h-9 rounded-lg border border-ink-200 px-2 text-sm" autoComplete="off" /></label>
          <label className="grid gap-1 text-xs font-medium">Mot de passe actuel<PasswordInput autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} className="h-10 w-full rounded-lg border border-ink-200 bg-white px-2 text-sm" data-reauth-password /></label>
          <p className="text-xs text-ink-500">Par sécurité, la suppression exige une connexion récente.{" "}
            {mailSent ? <span className="text-pine-700">Lien envoyé : ouvrez-le, puis revenez ici dans les 10 minutes (le mot de passe n&apos;est alors plus demandé).</span>
              : <button type="button" className="font-medium text-pine-700 underline" onClick={async () => { const e = await auth.magicLink(auth.user?.email ?? "", captcha ?? undefined); turnstile.current?.reset(); if (e) setErr(e); else setMailSent(true); }} data-action="lien-reauth">Pas de mot de passe ? Recevoir un lien de confirmation par e-mail</button>}</p>
          {TURNSTILE_SITE_KEY && <Turnstile ref={turnstile} siteKey={TURNSTILE_SITE_KEY} onToken={setCaptcha} />}
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={wipe} onChange={(e) => setWipe(e.target.checked)} className="size-4 accent-[var(--color-danger)]" />Effacer aussi toutes les données de cet appareil</label>
          {err && <p role="alert" className="text-xs text-danger">{err}</p>}
          <div className="flex flex-wrap gap-2"><Button size="sm" variant="secondary" className="!bg-danger !text-white disabled:!opacity-50" disabled={busy || word.trim().toUpperCase() !== "SUPPRIMER"} onClick={run} data-action="supprimer-compte">{busy ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}Supprimer mon compte</Button><Button size="sm" variant="ghost" onClick={() => { setOpen(false); setWord(""); setErr(null); }}>Annuler</Button></div>
        </div>)}
    </div>
  );
}

/** Choisir ou changer son mot de passe (indispensable après une invitation ou un « mot de passe oublié »). */
function PasswordForm() {
  const auth = useAuth();
  const [needed] = useState(() => typeof window !== "undefined" && !!sessionStorage.getItem(PASSWORD_FLAG));
  const [open, setOpen] = useState(needed), [pw, setPw] = useState(""), [pw2, setPw2] = useState(""), [busy, setBusy] = useState(false), [tried, setTried] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const inp = "h-10 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm aria-[invalid=true]:border-danger";
  const ctx = { username: auth.identity?.username ?? "", email: auth.user?.email ?? "" };
  const conf = confirmState(pw, pw2, tried);
  async function save(e: React.FormEvent) {
    e.preventDefault(); setMsg(null); setTried(true);
    if (!passwordOk(pw, ctx)) return setMsg({ ok: false, text: "Le mot de passe ne respecte pas toutes les exigences." });
    if (pw !== pw2) return setMsg({ ok: false, text: "Les deux mots de passe ne correspondent pas." });
    setBusy(true); const { error } = await cloud()!.auth.updateUser({ password: pw }); setBusy(false);
    if (error) return setMsg({ ok: false, text: fr(error.message) });
    sessionStorage.removeItem(PASSWORD_FLAG); setPw(""); setPw2(""); setTried(false); setMsg({ ok: true, text: `Mot de passe enregistré : connectez-vous avec ${auth.identity?.username ? "votre identifiant ou " : ""}votre e-mail et ce mot de passe.` });
  }
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="inline-flex w-fit items-center gap-2 font-medium text-pine-700 underline" data-action="mot-de-passe"><KeyRound className="size-4" />Changer mon mot de passe</button>;
  return (
    <form id="mot-de-passe" onSubmit={save} noValidate className="grid scroll-mt-24 gap-3 rounded-xl bg-ink-50 p-4" data-password-form>
      <p className="font-medium">{needed ? "Bienvenue ! Choisissez votre mot de passe" : "Changer mon mot de passe"}</p>
      <label className="grid gap-1 text-sm font-medium">Nouveau mot de passe<PasswordInput autoComplete="new-password" maxLength={72} value={pw} onChange={(e) => setPw(e.target.value)} className={inp} invalid={tried && !passwordOk(pw, ctx)} /></label>
      <PasswordChecklist pw={pw} username={ctx.username} email={ctx.email} />
      <label className="grid gap-1 text-sm font-medium">Confirmation du mot de passe<PasswordInput autoComplete="new-password" maxLength={72} value={pw2} onChange={(e) => setPw2(e.target.value)} className={inp} invalid={conf === "mismatch"} /></label>
      <p className="min-h-4 text-xs" aria-live="polite">{conf === "ok" && <span className="text-pine-700">Les mots de passe correspondent.</span>}{conf === "mismatch" && <span className="text-danger">Les deux mots de passe ne correspondent pas.</span>}</p>
      <div className="flex gap-2"><Button type="submit" size="sm" disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />}Enregistrer</Button>{!needed && <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Annuler</Button>}</div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-pine-700" : "text-danger"}>{msg.text}</p>}
    </form>
  );
}
