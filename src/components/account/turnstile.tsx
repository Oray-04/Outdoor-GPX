"use client";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

/** Vérification anti-robot Cloudflare Turnstile (gratuite). Le jeton est à usage unique : appeler reset() après chaque envoi. */
type TurnstileApi = { render: (el: HTMLElement, o: Record<string, unknown>) => string; reset: (id?: string) => void; remove: (id: string) => void };
declare global { interface Window { turnstile?: TurnstileApi } }
const SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<TurnstileApi> | null = null;
function load(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise((ok, ko) => {
    const s = document.createElement("script"); s.src = SRC; s.async = true; s.defer = true;
    s.onload = () => (window.turnstile ? ok(window.turnstile) : ko(new Error("turnstile"))); s.onerror = () => { loading = null; ko(new Error("turnstile")); };
    document.head.append(s);
  });
  return loading;
}

export interface TurnstileHandle { reset: () => void }
export const Turnstile = forwardRef<TurnstileHandle, { siteKey: string; onToken: (t: string | null) => void; onError?: () => void }>(function Turnstile({ siteKey, onToken, onError }, ref) {
  const el = useRef<HTMLDivElement>(null), id = useRef<string | null>(null), cb = useRef({ onToken, onError });
  cb.current = { onToken, onError };
  useImperativeHandle(ref, () => ({ reset: () => { cb.current.onToken(null); if (id.current) window.turnstile?.reset(id.current); } }), []);
  useEffect(() => {
    let off = false;
    load().then((t) => {
      if (off || !el.current) return;
      id.current = t.render(el.current, {
        sitekey: siteKey, language: "fr", theme: "light", appearance: "interaction-only",
        callback: (tok: string) => cb.current.onToken(tok), "expired-callback": () => cb.current.onToken(null), "error-callback": () => { cb.current.onToken(null); cb.current.onError?.(); },
      });
    }).catch(() => cb.current.onError?.());
    return () => { off = true; if (id.current) window.turnstile?.remove(id.current); id.current = null; };
  }, [siteKey]);
  return <div ref={el} className="min-h-0" data-turnstile />;
});
