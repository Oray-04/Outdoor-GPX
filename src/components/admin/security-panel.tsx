"use client";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field } from "@/components/ui/field";
import { ask, notify } from "@/components/ui/feedback";
import { cloud } from "@/lib/cloud";
import { mfaError, panel } from "@/lib/panel";
import { adminInput } from "./decision-form";

interface Device { id: string; name: string; at: string }
interface State { devices: Device[]; confirmed: boolean; required: boolean | null }
const card = "min-w-0 rounded-2xl bg-white p-5 ring-1 ring-ink-900/8";

function CodeForm({ label, busy, onCode }: { label: string; busy: boolean; onCode: (code: string) => void }) {
  const [code, setCode] = useState("");
  return (
    <form className="mt-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); if (code.length === 6) { onCode(code); setCode(""); } }}>
      <label className="grid gap-1 text-sm font-medium">Code à 6 chiffres<input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} className={`${adminInput} h-11 max-w-40 tabular-nums`} /></label>
      <Button type="submit" variant="brand" disabled={busy || code.length !== 6}>{label}</Button>
    </form>
  );
}

/** Double authentification du compte administrateur (application de codes, fournie par Supabase Auth). Facultative tant que la base ne l'exige pas. */
export function SecurityPanel() {
  const [st, setSt] = useState<State | null>(null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [name, setName] = useState(""), [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null), [device, setDevice] = useState("");
  const load = useCallback(async () => {
    const mfa = cloud()!.auth.mfa, [f, l, r] = await Promise.all([mfa.listFactors(), mfa.getAuthenticatorAssuranceLevel(), panel<boolean>("admin_mfa_required")]);
    if (f.error) { setErr(mfaError(f.error.message)); return; }
    setSt({ devices: f.data.totp.map((x) => ({ id: x.id, name: x.friendly_name || "Appareil", at: x.created_at })), confirmed: l.data?.currentLevel === "aal2", required: r.data });
  }, []);
  useEffect(() => { load().catch(() => setErr("Service injoignable : vérifiez votre connexion internet.")); }, [load]);
  /** Lance une étape, affiche l'erreur éventuelle, puis relit l'état réel. */
  const step = async (fn: () => Promise<{ error: { message: string } | null }>, ok?: string) => {
    setBusy(true); setErr(null);
    try { const { error } = await fn(); if (error) setErr(mfaError(error.message)); else { if (ok) notify(ok); await load(); } return !error; }
    catch { setErr("Service injoignable : vérifiez votre connexion internet."); return false; } finally { setBusy(false); }
  };
  const start = () => step(async () => {
    const mfa = cloud()!.auth.mfa, all = await mfa.listFactors(); if (all.error) return all;
    for (const f of all.data.all) if (f.factor_type === "totp" && f.status === "unverified") await mfa.unenroll({ factorId: f.id }); // essai abandonné
    const r = await mfa.enroll({ factorType: "totp", friendlyName: name.trim() || (st?.devices.length ? "Appareil de secours" : "Téléphone"), issuer: "Crête" });
    if (r.data) setEnroll({ id: r.data.id, qr: r.data.totp.qr_code, secret: r.data.totp.secret });
    return r;
  });
  const verify = async (factorId: string, code: string, ok: string) => { if (await step(() => cloud()!.auth.mfa.challengeAndVerify({ factorId, code }), ok)) { setEnroll(null); setName(""); } };
  const cancel = async () => { const id = enroll!.id; setEnroll(null); await step(() => cloud()!.auth.mfa.unenroll({ factorId: id })); };
  const remove = async (d: Device) => {
    if (!(await ask(`Retirer « ${d.name} » ? Ses codes ne fonctionneront plus.`, { confirm: "Retirer", danger: true }))) return;
    await step(async () => { const r = await cloud()!.auth.mfa.unenroll({ factorId: d.id }); if (!r.error) await cloud()!.auth.refreshSession(); return r; }, "Appareil retiré.");
  };
  const n = st?.devices.length ?? 0;
  return (
    <section className="grid min-w-0 max-w-2xl gap-4"><div><h2 className="text-lg font-medium">Double authentification</h2>
      <p className="mt-1 text-sm text-ink-600">Un code à 6 chiffres, donné par une application sur votre téléphone, s&apos;ajoute au mot de passe.</p></div>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
      {!st ? !err && <p className="text-sm text-ink-500">Chargement…</p> : <>
        <div className={card}>
          <ul className="grid gap-2 text-sm">
            <li className="flex flex-wrap justify-between gap-2"><span>Sur votre compte</span><Badge tone={n ? "pine" : "neutral"}>{n ? "Activée" : "Non activée"}</Badge></li>
            <li className="flex flex-wrap justify-between gap-2"><span>Code saisi pendant cette connexion</span><Badge tone={st.confirmed ? "pine" : "neutral"}>{st.confirmed ? "Oui" : "Non"}</Badge></li>
            <li className="flex flex-wrap justify-between gap-2"><span>Exigée pour modérer</span><Badge tone={st.required ? "ember" : "neutral"}>{st.required == null ? "Inconnu" : st.required ? "Oui" : "Non, facultative"}</Badge></li>
          </ul>
        </div>
        {n > 0 && !st.confirmed && <div className={card}><h3 className="font-medium">Saisir votre code</h3><p className="mt-1 text-sm text-ink-600">Ouvrez l&apos;application de codes et recopiez le code affiché pour Crête.</p>
          {n > 1 && <label className="mt-3 grid max-w-xs gap-1 text-sm font-medium">Appareil<select value={device || st.devices[0].id} onChange={(e) => setDevice(e.target.value)} className={`${adminInput} h-11`}>{st.devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
          <CodeForm label="Valider" busy={busy} onCode={(c) => void verify(st.devices.some((d) => d.id === device) ? device : st.devices[0].id, c, "Code accepté.")} /></div>}
        {n > 0 && <div className={card}><h3 className="font-medium">Appareils enregistrés</h3>
          <ul className="mt-2 grid gap-2">{st.devices.map((d) => <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="min-w-0 [overflow-wrap:anywhere]">{d.name} <span className="text-ink-500">· ajouté le {new Date(d.at).toLocaleDateString("fr-FR")}</span></span>
            <Button className="min-h-11" size="sm" variant="ghost" disabled={busy || !st.confirmed || (n === 1 && st.required !== false)} onClick={() => void remove(d)}>Retirer</Button></li>)}</ul>
          {!st.confirmed ? <p className="mt-2 text-xs text-ink-500">Saisissez votre code pour ajouter ou retirer un appareil.</p> : n === 1 && <p className="mt-2 text-sm text-ink-700">Ajoutez un deuxième appareil : si vous perdez le premier, le second suffit pour entrer.</p>}</div>}
        {(n === 0 || st.confirmed) && <div className={card}><h3 className="font-medium">{n ? "Ajouter un appareil de secours" : "Activer"}</h3>
          {!enroll ? <form className="mt-3 grid gap-3" onSubmit={(e) => { e.preventDefault(); void start(); }}>
            <p className="text-sm text-ink-600">Il faut une application de codes, par exemple Google Authenticator, 2FAS ou Mots de passe sur iPhone. À l&apos;activation, vos autres appareils connectés au site sont déconnectés.</p>
            <Field l="Nom de l'appareil"><input value={name} maxLength={40} placeholder={n ? "Appareil de secours" : "Téléphone"} onChange={(e) => setName(e.target.value)} className={`${adminInput} h-11 max-w-xs`} /></Field>
            <div><Button type="submit" variant="brand" disabled={busy}>{n ? "Ajouter cet appareil" : "Commencer"}</Button></div></form>
          : <div className="mt-3 text-sm"><p>1. Scannez ce code avec l&apos;application.</p>
            {/* eslint-disable-next-line @next/next/no-img-element -- image produite à l'instant par Supabase Auth, jamais enregistrée */}
            <img src={enroll.qr} alt="QR code à scanner avec l'application de codes" width={192} height={192} className="mt-2 rounded-lg bg-white" />
            <details className="mt-2"><summary className="flex min-h-11 cursor-pointer items-center text-pine-700 underline">Impossible de scanner ? Afficher la clé à recopier</summary><code className="block [overflow-wrap:anywhere]">{enroll.secret}</code><p className="mt-1 text-xs text-ink-500">Ne la communiquez à personne : elle permet de créer vos codes.</p></details>
            <p className="mt-3">2. Recopiez le code affiché par l&apos;application.</p>
            <CodeForm label="Vérifier et activer" busy={busy} onCode={(c) => void verify(enroll.id, c, "Double authentification activée.")} />
            <Button className="mt-2" variant="ghost" disabled={busy} onClick={() => void cancel()}>Annuler</Button></div>}</div>}
        <div className={card}><h3 className="font-medium">En cas de téléphone perdu</h3>
          <ol className="mt-2 grid list-decimal gap-2 pl-5 text-sm text-ink-700">
            <li>Utilisez votre appareil de secours, puis retirez ici l&apos;appareil perdu.</li>
            <li>Sans appareil de secours : ouvrez votre projet sur supabase.com et remettez le réglage <code>moderation_require_mfa</code> à 0. Le mot de passe suffit alors de nouveau pour modérer. La marche à suivre complète est dans <code>docs/securite.md</code>.</li>
          </ol><p className="mt-2 text-sm text-ink-700">Cette sortie de secours dépend de votre accès à Supabase : gardez-le séparé de ce téléphone.</p></div>
      </>}
    </section>
  );
}
