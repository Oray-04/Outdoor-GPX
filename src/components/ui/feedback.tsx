"use client";
import { haptic } from "@/lib/haptic";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import clsx from "clsx";
import { Undo2 } from "lucide-react";
import { PRESENCE_MS } from "@/lib/presence";
import { prefersReducedMotion, project, rubberband, velocityOf } from "@/lib/spring";

/**
 * Retours d'action partagés par tout le site :
 * - `undoable` : l'action est faite tout de suite, un bandeau propose « Annuler » quelques secondes ;
 * - `ask` : confirmation dans le style du site, réservée aux actions irréversibles ou à fort impact.
 */
type Toast = { id: number; text: string; undo?: () => void };
type Ask = { id: number; message: string; confirm: string; danger: boolean; resolve: (ok: boolean) => void };
let toast: Toast | null = null, question: Ask | null = null, seq = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

export function undoable(text: string, undo: () => void) { haptic(12); toast = { id: ++seq, text, undo }; emit(); }
export function notify(text: string) { toast = { id: ++seq, text }; emit(); }
/** Retire le bandeau « Annuler » : l'écran auquel il se rapporte n'est plus là. */
export function dropToast() { if (toast) { toast = null; emit(); } }
export function ask(message: string, opts: { confirm?: string; danger?: boolean } = {}): Promise<boolean> {
  question?.resolve(false);
  return new Promise((resolve) => { question = { id: ++seq, message, confirm: opts.confirm ?? "Confirmer", danger: opts.danger ?? true, resolve }; emit(); });
}

const UNDO_MS = 6000;

function ToastView() {
  const t = useSyncExternalStore(subscribe, () => toast, () => null);
  const [shown, setShown] = useState<Toast | null>(null), [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), paused = useRef(false);
  const hide = () => { setOn(false); setTimeout(() => { setShown(null); if (toast && toast === t) toast = null; }, prefersReducedMotion() ? 0 : PRESENCE_MS); };
  const arm = () => { clearTimeout(timer.current); timer.current = setTimeout(() => { if (!paused.current) hide(); }, UNDO_MS); };
  useEffect(() => {
    if (!t) { clearTimeout(timer.current); setOn(false); setShown(null); return; }
    setShown(t); const r = requestAnimationFrame(() => requestAnimationFrame(() => setOn(true))); arm();
    return () => { cancelAnimationFrame(r); clearTimeout(timer.current); };
  }, [t]); // eslint-disable-line react-hooks/exhaustive-deps
  // le compte à rebours s'arrête tant que le bandeau est survolé, touché ou atteint au clavier ; on l'écarte en le glissant vers le bas
  const box = useRef<HTMLDivElement>(null);
  const pause = () => { paused.current = true; clearTimeout(timer.current); };
  const resume = () => { paused.current = false; arm(); };
  const swipe = (e: React.PointerEvent) => {
    const el = box.current; if (!el || e.button !== 0) return; pause();
    const y0 = e.clientY, id = e.pointerId, hist: { t: number; v: number }[] = []; let on = false;
    const move = (ev: PointerEvent) => { if (ev.pointerId !== id) return; const dy = ev.clientY - y0; if (!on) { if (Math.abs(dy) < 8) return; on = true; el.style.transition = "none"; }
      el.style.transform = `translate3d(0, ${dy > 0 ? dy : -rubberband(-dy, 80)}px, 0)`; hist.push({ t: ev.timeStamp, v: ev.clientY }); if (hist.length > 8) hist.shift(); };
    const up = (ev: PointerEvent) => { if (ev.pointerId !== id) return; end(); el.style.transition = ""; el.style.transform = "";
      if (on && ev.clientY - y0 + project(velocityOf(hist), 0.99) > 40) { clearTimeout(timer.current); hide(); } else if (!el.matches(":hover, :focus-within")) resume(); };
    const end = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
  };
  if (!shown) return null;
  return (
    <div ref={box} role="status" aria-live="polite" onMouseEnter={pause} onMouseLeave={resume} onFocus={pause} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) resume(); }} onPointerDown={swipe}
      className={clsx("fixed inset-x-4 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[120] mx-auto flex max-w-md items-center gap-3 touch-none rounded-xl bg-ink-900 py-2 pl-4 pr-2 text-sm text-white shadow-lift transition-[opacity,translate] duration-[280ms] ease-[cubic-bezier(0.32,0.72,0,1)] md:bottom-6",
        on ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0")}>
      <span className="min-w-0 flex-1">{shown.text}</span>
      {shown.undo && <button type="button" onClick={() => { shown.undo?.(); clearTimeout(timer.current); hide(); }} className="press inline-flex h-10 shrink-0 items-center gap-2 rounded-lg px-3 font-medium text-white underline decoration-white/40 underline-offset-4 transition-colors hover:bg-white/10 active:bg-white/20"><Undo2 className="size-4" />Annuler</button>}
    </div>
  );
}

const HOLD_MS = 800;
/**
 * Suppression définitive : à la souris ou au doigt, maintenir le bouton jusqu'au bout du remplissage (relâcher annule).
 * Au clavier ou avec un lecteur d'écran, une activation suffit : la question est déjà posée et « Annuler » a le focus.
 */
function HoldButton({ label, onDone, onEarly }: { label: string; onDone: () => void; onEarly: () => void }) {
  const [holding, setHolding] = useState(false), t = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  const stop = () => { if (!t.current) return; clearTimeout(t.current); t.current = undefined; setHolding(false); onEarly(); };
  return (
    <button type="button" data-hold={holding ? "en-cours" : ""} aria-describedby="ask-aide"
      onPointerDown={(e) => { if (e.button || !e.isPrimary || t.current) return; setHolding(true); t.current = setTimeout(() => { t.current = undefined; onDone(); }, HOLD_MS); }}
      onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop} onContextMenu={(e) => e.preventDefault()} onClick={(e) => { if (e.detail === 0) onDone(); }}
      className="relative h-10 touch-none select-none overflow-hidden rounded-lg bg-danger px-4 text-sm font-medium text-white transition-colors hover:bg-[#a52e25]"><span className="hold-fill" aria-hidden="true" /><span className="relative">{label}</span></button>
  );
}

function AskView() {
  const q = useSyncExternalStore(subscribe, () => question, () => null);
  const [cur, setCur] = useState<Ask | null>(null), [on, setOn] = useState(false);
  const [early, setEarly] = useState(false);
  const cancelBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!q) return;
    setCur(q); setEarly(false); const r = requestAnimationFrame(() => requestAnimationFrame(() => { setOn(true); cancelBtn.current?.focus(); }));
    return () => cancelAnimationFrame(r);
  }, [q]);
  const answer = (ok: boolean) => {
    if (!cur) return; cur.resolve(ok); if (question === cur) question = null; setOn(false);
    setTimeout(() => setCur(null), prefersReducedMotion() ? 0 : PRESENCE_MS);
  };
  useEffect(() => {
    if (!cur) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); answer(false); } };
    window.addEventListener("keydown", k, true); return () => window.removeEventListener("keydown", k, true);
  }); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cur) return null;
  const hold = cur.danger && /^(Supprimer|Effacer)$/.test(cur.confirm);
  return (
    <div className="fixed inset-0 z-[130] grid place-items-center p-4" role="alertdialog" aria-modal="true" aria-labelledby="ask-texte">
      <div className={clsx("absolute inset-0 bg-ink-950/45 transition-opacity duration-200", on ? "opacity-100" : "opacity-0")} onClick={() => answer(false)} aria-hidden="true" />
      <div className={clsx("relative w-full max-w-sm rounded-2xl bg-white p-5 shadow-lift transition-[opacity,translate] duration-200 ease-out", on ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0")}>
        <p id="ask-texte" className="whitespace-pre-line text-[0.9375rem] leading-relaxed text-ink-900">{cur.message}</p>
        {hold && <p id="ask-aide" role="status" className="mt-2 text-sm text-ink-600">{early ? "Relâché trop tôt : maintenez" : "Maintenez"} «&nbsp;{cur.confirm}&nbsp;» pour confirmer.</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button ref={cancelBtn} type="button" onClick={() => answer(false)} className="press h-10 rounded-lg border border-ink-900/15 px-4 text-sm font-medium text-ink-900 transition-colors hover:bg-ink-50 active:bg-ink-100">Annuler</button>
          {hold ? <HoldButton label={cur.confirm} onDone={() => answer(true)} onEarly={() => setEarly(true)} /> : <button type="button" onClick={() => answer(true)} className={clsx("press h-10 rounded-lg px-4 text-sm font-medium text-white transition-colors", cur.danger ? "bg-danger hover:bg-[#a52e25] active:bg-[#8a261f]" : "bg-pine-700 hover:bg-pine-800 active:bg-pine-900")}>{cur.confirm}</button>}
        </div>
      </div>
    </div>
  );
}

export function FeedbackHost() { return <><ToastView /><AskView /></>; }
