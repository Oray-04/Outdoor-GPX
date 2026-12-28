"use client";
import { useEffect, useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DoneLabel, useFlash } from "@/components/ui/done-button";
import { Field } from "@/components/ui/field";
import { useAuth } from "@/lib/auth";
import { nameError, normalizeUsername, usernameError } from "@/lib/identity";

const inp = "h-10 w-full rounded-lg border border-ink-200 bg-white px-3 text-sm aria-[invalid=true]:border-danger";

/**
 * Paramètres personnels : prénom, nom, identifiant (modifiables) et adresse e-mail (consultable).
 * Les anciens comptes, créés sans identifiant, peuvent en choisir un ici pour se connecter avec.
 */
export function IdentityForm() {
  const auth = useAuth();
  const id = auth.identity;
  const [first, setFirst] = useState(""), [last, setLast] = useState(""), [user, setUser] = useState("");
  const [ok, fire] = useFlash(), [busy, setBusy] = useState(false), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [avail, setAvail] = useState<"idle" | "checking" | "free" | "taken">("idle");
  useEffect(() => { setFirst(id?.firstName ?? ""); setLast(id?.lastName ?? ""); setUser(id?.username ?? ""); }, [id?.firstName, id?.lastName, id?.username]);

  const changedUser = normalizeUsername(user) !== (id?.username ?? "");
  const userErr = user ? usernameError(user) : null;
  useEffect(() => {
    if (!user || !changedUser || userErr) { setAvail("idle"); return; }
    setAvail("checking"); let live = true;
    const t = setTimeout(async () => { const ok = await auth.usernameAvailable(user); if (live) setAvail(ok === false ? "taken" : ok ? "free" : "idle"); }, 400);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seule la saisie relance la vérification
  }, [user, changedUser, userErr]);

  const errs = {
    first: nameError(first, { label: "prénom", max: 60, required: false }),
    last: nameError(last, { label: "nom", max: 80, required: false }),
    user: userErr ?? (avail === "taken" ? "Cet identifiant est déjà utilisé." : null),
  };
  const dirty = first.trim() !== (id?.firstName ?? "") || last.trim() !== (id?.lastName ?? "") || changedUser;

  async function save(e: React.FormEvent) {
    e.preventDefault(); setMsg(null);
    if (errs.first || errs.last || errs.user || avail === "checking") return;
    setBusy(true);
    const err = await auth.updateIdentity({ firstName: first, lastName: last, username: user || null });
    setBusy(false);
    if (!err) fire();
    setMsg(err ? { ok: false, text: err } : { ok: true, text: "Informations enregistrées." });
  }

  return (
    <form onSubmit={save} noValidate className="grid gap-4 rounded-xl bg-ink-50 p-4" data-identity-form>
      <p className="font-medium">Informations personnelles</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field l="Prénom" error={errs.first}><input name="given-name" autoComplete="given-name" maxLength={60} className={inp} value={first} onChange={(e) => setFirst(e.target.value)} aria-invalid={!!errs.first} /></Field>
        <Field l="Nom" error={errs.last}><input name="family-name" autoComplete="family-name" maxLength={80} className={inp} value={last} onChange={(e) => setLast(e.target.value)} aria-invalid={!!errs.last} /></Field>
      </div>
        <Field l="Identifiant de connexion" error={errs.user} hint={id?.username ? "Vous pouvez vous connecter avec cet identifiant ou votre e-mail." : "Facultatif : choisissez-en un pour vous connecter sans saisir votre e-mail."}>
          <input name="username" autoComplete="username" autoCapitalize="off" spellCheck={false} maxLength={30} className={inp} value={user} onChange={(e) => setUser(e.target.value.replace(/\s/g, ""))} aria-invalid={!!errs.user} />
        </Field>
        <p className="-mt-3 min-h-4 text-xs" aria-live="polite">{avail === "checking" && <span className="text-ink-500">Vérification de l&apos;identifiant…</span>}{avail === "free" && <span className="inline-flex items-center gap-1 text-pine-700"><Check className="size-3.5" aria-hidden="true" />Identifiant disponible</span>}</p>
        <div className="grid gap-1 text-sm font-medium"><span>Adresse e-mail</span><p className="flex h-10 items-center truncate rounded-lg bg-white/60 px-3 font-normal text-ink-700 ring-1 ring-ink-900/8" data-account-email>{auth.user?.email}</p><span className="text-xs font-normal text-ink-500">Utilisée pour la connexion et la récupération du mot de passe ; jamais affichée sur le site.</span></div>
      <div className="flex flex-wrap items-center gap-3"><Button type="submit" size="sm" disabled={busy || !dirty} className={ok ? "opacity-100!" : undefined}><DoneLabel done="Enregistré" tight busy={busy} ok={ok}>Enregistrer</DoneLabel></Button>
        {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "text-sm text-pine-700" : "text-sm text-danger"}>{msg.text}</p>}</div>
    </form>
  );
}
