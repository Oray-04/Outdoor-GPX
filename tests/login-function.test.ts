import { describe, expect, it } from "vitest";
import { makeLoginHandler } from "../supabase/functions/login/handler";

const ORIGIN = "https://oray-04.github.io";
const users: Record<string, { email: string; password: string }> = { "camille.durand": { email: "camille@exemple.fr", password: "Montagne2026" } };

/** Simule PostgREST (login_email) et Supabase Auth (token) ; enregistre les appels. */
function setup(opts: { throttle?: boolean } = {}) {
  const calls: { url: string; body: Record<string, unknown>; headers: Record<string, string> }[] = [];
  const fetchMock = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)), headers = init.headers as Record<string, string>;
    calls.push({ url, body, headers });
    if (url.endsWith("/rest/v1/rpc/login_result")) return new Response(null, { status: 204 });
    if (url.endsWith("/rest/v1/rpc/login_email")) {
      if (opts.throttle) return new Response(JSON.stringify({ code: "PT429", message: "Trop de tentatives" }), { status: 400 });
      return new Response(JSON.stringify(users[String(body.identifier).trim().toLowerCase()]?.email ?? null), { status: 200 });
    }
    if (body.gotrue_meta_security?.captcha_token === "mauvais") return new Response(JSON.stringify({ error_description: "captcha protection: request disallowed" }), { status: 400 });
    const ok = Object.values(users).some((u) => u.email === body.email && u.password === body.password);
    return ok ? new Response(JSON.stringify({ access_token: "a", refresh_token: "r", user: { email: body.email } }), { status: 200 })
      : new Response(JSON.stringify({ error: "invalid_grant", error_description: "Invalid login credentials" }), { status: 400 });
  }) as unknown as typeof fetch;
  const h = makeLoginHandler({ url: "https://p.supabase.co", publishable: "pub", secret: "sec", origins: [ORIGIN], fetch: fetchMock });
  const post = (b: unknown, origin = ORIGIN) => h(new Request("https://p.supabase.co/functions/v1/login", { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(b) }));
  return { calls, post, h };
}

describe("fonction de connexion par identifiant", () => {
  it("connecte avec l'identifiant (casse ignorée) et renvoie la session", async () => {
    const { post, calls } = setup();
    const r = await post({ identifier: "Camille.Durand", password: "Montagne2026" });
    expect(r.status).toBe(200);
    expect((await r.json()).access_token).toBe("a");
    expect(r.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(calls[0].headers.apikey).toBe("sec"); // clé secrète : uniquement pour retrouver l'e-mail
    expect(calls[1].headers.apikey).toBe("pub"); // connexion : clé publique, règles normales de Supabase Auth
    expect(calls[2].url).toContain("login_result"); expect(calls[2].body).toEqual({ identifier: "Camille.Durand", success: true }); // réussite : compteur remis à zéro
  });
  it("limite par identifiant : seuls les échecs comptent", async () => {
    const { post, calls } = setup();
    await post({ identifier: "camille.durand", password: "mauvais" });
    expect(calls.find((c) => c.url.includes("login_result"))?.body).toEqual({ identifier: "camille.durand", success: false });
  });
  it("échec CAPTCHA ou connexion par e-mail : rien n'est compté", async () => {
    const { post, calls } = setup();
    await post({ identifier: "camille@exemple.fr", password: "mauvais" });
    expect(calls.some((c) => c.url.includes("login_result"))).toBe(false);
    const r = await post({ identifier: "camille.durand", password: "mauvais", captchaToken: "mauvais" });
    expect((await r.json()).error).toBe("captcha_failed");
    expect(calls.some((c) => c.url.includes("login_result"))).toBe(false);
  });
  it("connecte aussi avec l'adresse e-mail, sans consulter la base", async () => {
    const { post, calls } = setup();
    const r = await post({ identifier: "camille@exemple.fr", password: "Montagne2026" });
    expect(r.status).toBe(200);
    expect(calls.some((c) => c.url.includes("login_email"))).toBe(false);
  });
  it("même réponse pour un identifiant inconnu et un mauvais mot de passe (pas de fuite)", async () => {
    const { post } = setup();
    const a = await post({ identifier: "inconnu", password: "Montagne2026" });
    const b = await post({ identifier: "camille.durand", password: "mauvais" });
    expect(a.status).toBe(400); expect(b.status).toBe(400);
    expect(await a.json()).toEqual(await b.json());
  });
  it("ne renvoie jamais l'adresse e-mail en cas d'échec", async () => {
    const { post } = setup();
    expect(await (await post({ identifier: "camille.durand", password: "x" })).text()).not.toContain("camille@");
  });
  it("transmet le jeton anti-robot à Supabase Auth", async () => {
    const { post, calls } = setup();
    await post({ identifier: "camille.durand", password: "Montagne2026", captchaToken: "tok" });
    expect(calls[1].body.gotrue_meta_security).toEqual({ captcha_token: "tok" });
  });
  it("ne relaie jamais une adresse IP fournie par le client", async () => {
    const { h, calls } = setup();
    await h(new Request("https://p.supabase.co/functions/v1/login", { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", "x-forwarded-for": "1.2.3.4", "sb-forwarded-for": "1.2.3.4" }, body: JSON.stringify({ identifier: "camille.durand", password: "Montagne2026" }) }));
    for (const c of calls) expect(Object.keys(c.headers).map((k) => k.toLowerCase())).not.toContain("x-forwarded-for");
    for (const c of calls) expect(Object.keys(c.headers).map((k) => k.toLowerCase())).not.toContain("sb-forwarded-for");
  });
  it("trop d'essais sur un identifiant : HTTP 429", async () => {
    const { post } = setup({ throttle: true });
    expect((await post({ identifier: "camille.durand", password: "x" })).status).toBe(429);
  });
  it("refuse les autres sites et les requêtes mal formées", async () => {
    const { post, h } = setup();
    expect((await post({ identifier: "camille.durand", password: "Montagne2026" }, "https://pirate.example")).status).toBe(403);
    expect((await post({ identifier: "", password: "" })).status).toBe(400);
    expect((await post({ identifier: "a".repeat(300), password: "x" })).status).toBe(400);
    expect((await h(new Request("https://p.supabase.co/functions/v1/login", { method: "GET", headers: { origin: ORIGIN } }))).status).toBe(405);
    expect((await h(new Request("https://p.supabase.co/functions/v1/login", { method: "OPTIONS", headers: { origin: ORIGIN } }))).status).toBe(204);
  });
});
