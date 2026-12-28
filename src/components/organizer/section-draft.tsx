"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, CircleDot, Loader2, Save as SaveIcon } from "lucide-react";
import clsx from "clsx";
import { Button } from "@/components/ui/button";
import { DoneLabel, useFlash } from "@/components/ui/done-button";
import { ask, dropToast } from "@/components/ui/feedback";
import { useAuth } from "@/lib/auth";
import type { EventModel } from "@/lib/events";
import { commitEvent, eventsRepo, routesRepo } from "@/lib/repo";
import { conflicts, editEvent, editPois, merge, realign, rebase, viewEvent, viewRoutes, type Draft, type Section } from "@/lib/section-draft";
import { readStore, writeStore } from "@/lib/store";
import { useSync } from "@/lib/sync";
import type { Poi, SavedRoute } from "@/lib/types";
import { BASE, manageHref } from "@/lib/url";

/**
 * Enregistrement manuel, commun au budget, au planning et à la logistique : état du brouillon, barre « Enregistrer »
 * et avertissement avant de quitter. Chaque rubrique garde ses propres données (voir `lib/section-draft`).
 */
export type SaveFn = (fn: (e: EventModel) => EventModel) => void;
type Status = "clean" | "dirty" | "saving" | "error";
type Stamped = { _u?: number; updatedAt?: number; createdAt?: number };
const tsOf = (x: object) => (x as Stamped)._u ?? (x as Stamped).updatedAt ?? (x as Stamped).createdAt ?? 1;
/** Copie de secours sur l'appareil, prise seulement si la page se ferme avec des modifications en attente. */
interface Rescue { at: number; draft: Draft }
const rescueKey = (section: string, id: string) => `brouillon:${section}:${id}`;
const dropRescue = (key: string) => { try { localStorage.removeItem(`crete:${key}`); } catch { /* stockage indisponible */ } };

export interface SectionDraft {
  section: Section; ev: EventModel; routes: SavedRoute[]; status: Status; error: string | null; savedAt: number | null; cloud: boolean; rescue: Rescue | null;
  save: SaveFn; commit: () => Promise<boolean>; discard: () => void; isDirty: () => boolean; restore: () => Promise<void>; forget: () => void;
  /** Lecture fraîche (modifications en attente comprises), pour les actions asynchrones */
  event: () => EventModel; allRoutes: () => SavedRoute[]; setPois: (routeId: string, pois: Poi[]) => void; realign: () => void;
}

export function useSectionDraft(saved: EventModel, section: Section): SectionDraft {
  const { user } = useAuth(); const { saveDocs } = useSync();
  const savedRoutes = routesRepo.useAll();
  const id = saved.id, fields = section.fields, key = rescueKey(section.id, id);
  const ref = useRef<Draft | null>(null); const [draft, show] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false), busy = useRef(false);
  const [error, setError] = useState<string | null>(null), [savedAt, setSavedAt] = useState<number | null>(null);
  const [rescue, setRescue] = useState<Rescue | null>(null), wrote = useRef(false);
  const last = useRef(saved); last.current = saved;
  const now = useCallback(() => eventsRepo.get(id) ?? last.current, [id]);
  const put = useCallback((d: Draft | null) => { ref.current = d; show(d); if (!d) { setError(null); if (wrote.current) { wrote.current = false; dropRescue(key); } } }, [key]);

  const save = useCallback<SaveFn>((fn) => put(editEvent(now(), ref.current, fields, fn)), [now, put, fields]);
  const setPois = useCallback((routeId: string, pois: Poi[]) => put(editPois(now(), routesRepo.getAll(), ref.current, fields, routeId, pois)), [now, put, fields]);
  const align = useCallback(() => { if (!ref.current) return; const d = realign(now(), routesRepo.getAll(), ref.current, fields); if (JSON.stringify(d) !== JSON.stringify(ref.current)) put(d); }, [now, put, fields]);
  const discard = useCallback(() => { put(null); dropRescue(key); dropToast(); }, [put, key]);

  const commit = useCallback(async () => {
    if (busy.current) return false;
    settle(); setTyping(false);
    if (!ref.current) return true;
    busy.current = true; setSaving(true); setError(null);
    let sent: Draft | null = null, out: { ev: EventModel; routes: SavedRoute[]; ts: number } | null = null;
    try {
      const ok = await saveDocs(
        () => { const e = now(), ids = Object.keys(ref.current?.pois ?? {}); return [{ kind: "events", id, ts: tsOf(e) }, ...routesRepo.getAll().filter((r) => ids.includes(r.id)).map((r) => ({ kind: "routes", id: r.id, ts: tsOf(r) }))]; },
        async () => {
          const cur = eventsRepo.get(id); if (!cur) throw new Error("Cet événement a été supprimé.");
          if (conflicts(cur, ref.current!, fields)) {
            if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
            if (!(await ask(`Une autre version de cette rubrique (${section.label}) a été enregistrée entre-temps, depuis un autre onglet ou un autre appareil.\n\nEnregistrer votre version la remplacera.`, { confirm: "Enregistrer ma version", danger: true }))) return null;
          }
          sent = ref.current; if (!sent) return null;
          const m = merge(eventsRepo.get(id) ?? cur, routesRepo.getAll(), sent), ts = Math.max(Date.now(), tsOf(cur) + 1, ...m.routes.map((r) => tsOf(r) + 1));
          out = { ev: { ...m.ev, _u: ts } as EventModel, routes: m.routes.map((r) => ({ ...r, updatedAt: ts, _u: ts }) as SavedRoute), ts };
          return [{ kind: "events", id, data: out.ev, ts, deleted: false }, ...out.routes.map((r) => ({ kind: "routes", id: r.id, data: r, ts, deleted: false }))];
        },
        () => { const r = commitEvent(out!.ev, out!.routes, out!.ts); if (!r.ok) throw new Error(r.error ?? "Stockage de l'appareil indisponible."); },
      );
      if (!ok) { setError("Enregistrement annulé."); return false; }
      dropRescue(key); setSavedAt(Date.now());
      // une modification faite pendant l'envoi reste en attente
      put(ref.current === sent || !ref.current ? null : rebase(now(), routesRepo.getAll(), ref.current, fields));
      return !ref.current;
    } catch (e) {
      const m = (e as Error).message || ""; setError(!navigator.onLine || /fetch|network|load failed/i.test(m) ? "Pas de connexion au serveur." : m || "Erreur inconnue."); return false;
    } finally { busy.current = false; setSaving(false); }
  }, [saveDocs, now, put, fields, id, key, section.label]);

  // saisie en cours dans un champ validé à la sortie : le bouton s'active tout de suite
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const on = (e: Event) => { if ((e.target as Element | null)?.matches?.("[data-validation-sortie]")) setTyping(e.type === "input"); };
    document.addEventListener("input", on); document.addEventListener("focusout", on);
    return () => { document.removeEventListener("input", on); document.removeEventListener("focusout", on); };
  }, []);

  // page fermée, rechargée ou mise en veille avec des modifications en attente : copie de secours, proposée au retour
  useEffect(() => {
    const r = readStore<Rescue | null>(key, null); if (r?.draft?.mine) setRescue(r);
    const keep = () => { if (ref.current && writeStore(key, { at: Date.now(), draft: ref.current } satisfies Rescue).ok) wrote.current = true; };
    const hidden = () => { if (document.visibilityState === "hidden") keep(); };
    window.addEventListener("pagehide", keep); document.addEventListener("visibilitychange", hidden);
    return () => { window.removeEventListener("pagehide", keep); document.removeEventListener("visibilitychange", hidden); keep(); };
  }, [key]);
  const forget = useCallback(() => { setRescue(null); dropRescue(key); }, [key]);
  const restore = useCallback(async () => {
    if (!rescue) return;
    if (ref.current && !(await ask("Reprendre les modifications retrouvées ?\n\nElles remplaceront celles que vous venez de faire et qui ne sont pas enregistrées.", { confirm: "Reprendre", danger: true }))) return;
    const cur = now(), d = rescue.draft, mine = { ...d.mine };
    // même repère d'heure que la version affichée : la page ne prend pas la reprise pour une modification extérieure
    if (mine.budget && cur.budget) mine.budget = { ...mine.budget, updatedAt: cur.budget.updatedAt };
    if (mine.planning && cur.planning) mine.planning = { ...mine.planning, updatedAt: cur.planning.updatedAt };
    put({ ...d, mine }); wrote.current = true; setRescue(null);
  }, [rescue, now, put]);

  const ev = useMemo(() => viewEvent(saved, draft), [saved, draft]), routes = useMemo(() => viewRoutes(savedRoutes, draft), [savedRoutes, draft]);
  return {
    section, ev, routes, error, savedAt, rescue, cloud: !!user, status: saving ? "saving" : draft ? (error ? "error" : "dirty") : typing ? "dirty" : "clean",
    save, commit, discard, restore, forget, setPois, realign: align,
    isDirty: useCallback(() => !!ref.current, []), event: useCallback(() => viewEvent(now(), ref.current), [now]), allRoutes: useCallback(() => viewRoutes(routesRepo.getAll(), ref.current), []),
  };
}

/** Accès au brouillon pour les écrans de la logistique, qui touchent aussi aux parcours. */
const DraftCtx = createContext<SectionDraft | null>(null);
export const DraftProvider = DraftCtx.Provider;
export function useDraft(): SectionDraft { const d = useContext(DraftCtx); if (!d) throw new Error("useDraft doit être utilisé dans <DraftProvider>"); return d; }

/** Certains champs (nom d'un poste, consignes) ne sont pris en compte qu'en les quittant : on les valide avant d'enregistrer ou de quitter. */
function settle() { const a = document.activeElement as HTMLElement | null; if (a?.matches?.("input, textarea, select")) a.blur(); }

const hour = (t: number) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

function StatusText({ d }: { d: SectionDraft }) {
  const where = d.cloud ? "" : " sur cet appareil";
  const [Icon, tone, text] = d.status === "saving" ? [Loader2, "text-ink-700", "Enregistrement en cours…"] as const
    : d.status === "error" ? [CircleAlert, "text-danger", `${d.error} Vos modifications sont conservées ici.`] as const
    : d.status === "dirty" ? [CircleDot, "text-ink-900 [&>svg]:text-warn", "Modifications non enregistrées"] as const
    : [Check, "text-pine-700", d.savedAt ? `Modifications enregistrées${where} · ${hour(d.savedAt)}` : `Tout est enregistré${where}`] as const;
  return <p role="status" aria-live="polite" className={clsx("flex min-w-0 flex-1 items-center gap-2 text-sm font-medium", tone)}><Icon className={clsx("size-4 shrink-0", d.status === "saving" && "animate-spin")} aria-hidden="true" /><span className="min-w-0">{text}</span></p>;
}
/** Bouton identique dans les trois rubriques (et dans la carte en grand). */
export function SaveButton({ d }: { d: SectionDraft }) {
  const [flash, fire] = useFlash(), seen = useRef(d.savedAt), ok = flash && d.status === "clean";
  useEffect(() => { if (d.savedAt && d.savedAt !== seen.current) fire(); seen.current = d.savedAt; }, [d.savedAt, fire]);
  return (
    <Button variant="brand" size="sm" className={clsx("h-11! shrink-0", ok && "opacity-100!")} disabled={d.status === "clean" || d.status === "saving"} onClick={() => void d.commit()} data-action="enregistrer">
      <DoneLabel icon={<SaveIcon className="size-4" />} done="Enregistré" busy={d.status === "saving"} ok={ok}>{d.status === "error" ? "Réessayer" : "Enregistrer"}</DoneLabel>
    </Button>
  );
}
/** Barre collée sous l'en-tête du site, avec l'avertissement de sortie. */
export function SaveBar({ d }: { d: SectionDraft }) {
  return (<>
    <div data-save-bar={d.status} className="sticky top-16 z-30 mt-3 flex min-h-15 items-center gap-3 rounded-xl bg-white py-2 pl-4 pr-2 shadow-card ring-1 ring-ink-900/8"><StatusText d={d} /><SaveButton d={d} /></div>
    {d.rescue && <div role="status" data-rescue className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-warn/10 px-4 py-2 text-sm">
      <p className="min-w-[min(100%,16rem)] flex-1">Des modifications non enregistrées ont été retrouvées ({new Date(d.rescue.at).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}).</p>
      <Button variant="secondary" size="sm" className="h-11!" onClick={() => void d.restore()}>Reprendre</Button><Button variant="ghost" size="sm" className="h-11!" onClick={d.forget}>Supprimer</Button></div>}
    <ExitGuard d={d} />
  </>);
}

const MARK = "creteGarde";
/**
 * Sortie avec des modifications en attente : liens du site, retour arrière du navigateur, fermeture ou rechargement.
 * Retour arrière : une étape d'historique est ajoutée dès la première saisie ; la reculer déclenche la question sans quitter la page.
 */
function ExitGuard({ d }: { d: SectionDraft }) {
  const router = useRouter();
  const [leave, setLeave] = useState<{ go: () => void } | null>(null);
  const armed = useRef(false), leaving = useRef(false), cur = useRef(d); cur.current = d;
  const arm = useCallback(() => {
    if (armed.current || leaving.current) return; armed.current = true;
    if (!history.state?.[MARK]) history.pushState({ ...history.state, [MARK]: true }, "", location.href);
  }, []);
  useEffect(() => { if (d.status !== "clean") arm(); }, [d.status, arm]);
  useEffect(() => {
    const here = location.pathname + location.search; armed.current = !!history.state?.[MARK]; leaving.current = false;
    let t: ReturnType<typeof setTimeout> | undefined;
    // un champ en cours de saisie n'est validé qu'en le quittant
    const dirty = () => { settle(); return cur.current.isDirty(); };
    const back = () => {
      leaving.current = true; history.back();
      t = setTimeout(() => { leaving.current = false; router.push(manageHref(cur.current.ev.id)); }, 1500); // rien avant cette page : retour à l'événement
    };
    const onPop = (e: PopStateEvent) => {
      if (leaving.current || !armed.current || e.state?.[MARK] || location.pathname + location.search !== here) return;
      e.stopImmediatePropagation(); armed.current = false;
      if (dirty()) setLeave({ go: back }); else back();
    };
    const onClick = (e: MouseEvent) => {
      if (leaving.current || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download") || !/^https?:$/.test(a.protocol) || (a.origin === location.origin && a.pathname + a.search === here)) return;
      if (!dirty()) return;
      e.preventDefault(); e.stopPropagation(); const { href, origin, pathname, search, hash } = a;
      setLeave({ go: () => {
        leaving.current = true;
        if (origin !== location.origin || !pathname.startsWith(`${BASE}/`)) { location.assign(href); return; }
        const to = (pathname.slice(BASE.length) || "/") + search + hash;
        if (history.state?.[MARK]) router.replace(to); else router.push(to);
      } });
    };
    const onUnload = (e: BeforeUnloadEvent) => { if (!leaving.current && dirty()) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("popstate", onPop, true); document.addEventListener("click", onClick, true); window.addEventListener("beforeunload", onUnload); document.addEventListener("input", arm);
    return () => { clearTimeout(t); window.removeEventListener("popstate", onPop, true); document.removeEventListener("click", onClick, true); window.removeEventListener("beforeunload", onUnload); document.removeEventListener("input", arm); };
  }, [router, arm]);
  if (!leave) return null;
  return createPortal(<ExitDialog d={d} onStay={() => { setLeave(null); arm(); }} onLeave={() => { setLeave(null); leave.go(); }} />, document.body);
}

function ExitDialog({ d, onStay, onLeave }: { d: SectionDraft; onStay: () => void; onLeave: () => void }) {
  const box = useRef<HTMLDivElement>(null), saving = d.status === "saving";
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null; if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    box.current?.querySelector<HTMLElement>("button")?.focus(); return () => before?.focus?.();
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); if (!saving) onStay(); return; }
      if (e.key !== "Tab") return; const b = [...(box.current?.querySelectorAll<HTMLElement>("button:not(:disabled)") ?? [])]; if (!b.length) return;
      const i = b.indexOf(document.activeElement as HTMLElement); e.preventDefault(); b[(i + (e.shiftKey ? -1 : 1) + b.length) % b.length].focus();
    };
    window.addEventListener("keydown", k, true); return () => window.removeEventListener("keydown", k, true);
  });
  return (
    <div className="fixed inset-0 z-[125] grid place-items-center p-4" role="alertdialog" aria-modal="true" aria-labelledby="sortie-texte" data-exit-dialog>
      <div className="absolute inset-0 bg-ink-950/45" aria-hidden="true" onClick={() => { if (!saving) onStay(); }} />
      <div ref={box} className="relative w-full max-w-sm rounded-2xl bg-white p-5 shadow-lift">
        <p id="sortie-texte" className="text-[0.9375rem] leading-relaxed text-ink-900">Attention, vous avez des modifications non enregistrées. Que souhaitez-vous faire ?</p>
        {d.status === "error" && <p role="alert" className="mt-3 flex items-start gap-2 text-sm font-medium text-danger"><CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />{d.error} Vos modifications sont conservées : vous pouvez réessayer.</p>}
        <div className="mt-5 grid gap-2">
          <Button variant="brand" disabled={saving} onClick={async () => { if (await d.commit()) onLeave(); }} data-exit="enregistrer">{saving ? <><Loader2 className="size-4 animate-spin" />Enregistrement en cours…</> : "Enregistrer et quitter"}</Button>
          <Button variant="secondary" disabled={saving} className="text-danger!" onClick={() => { d.discard(); onLeave(); }} data-exit="quitter">Quitter sans enregistrer</Button>
          <Button variant="ghost" disabled={saving} onClick={onStay} data-exit="continuer">Continuer l&apos;édition</Button>
        </div>
      </div>
    </div>
  );
}
