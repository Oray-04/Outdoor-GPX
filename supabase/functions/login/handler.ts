/**
 * Connexion par identifiant (ou e-mail) — logique de la fonction Edge « login », sans dépendance à Deno (testable).
 * 1) identifiant → e-mail du compte, retrouvé côté serveur avec la clé secrète (l'e-mail n'est jamais renvoyé au navigateur) ;
 * 2) connexion auprès de Supabase Auth avec cet e-mail et le mot de passe : mêmes règles, même CAPTCHA, même session.
 * Un identifiant inconnu produit exactement la même réponse qu'un mauvais mot de passe.
 */
export interface LoginDeps {
  url: string;          // SUPABASE_URL
  publishable: string;  // clé publique (apikey de Supabase Auth)
  secret: string;       // clé secrète, pour login_email uniquement
  origins: string[];    // sites autorisés à appeler la fonction
  fetch: typeof fetch;
}

const USERNAME = /^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function makeLoginHandler(d: LoginDeps) {
  return async (req: Request): Promise<Response> => {
    const origin = req.headers.get("origin") ?? "";
    const cors: Record<string, string> = d.origins.includes(origin)
      ? { "access-control-allow-origin": origin, "access-control-allow-headers": "content-type, apikey, x-client-info", "access-control-allow-methods": "POST, OPTIONS", vary: "origin" }
      : {};
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json", "cache-control": "no-store" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
    if (!cors["access-control-allow-origin"]) return json(403, { error: "origin_not_allowed" });

    let body: { identifier?: unknown; password?: unknown; captchaToken?: unknown };
    try { body = await req.json(); } catch { return json(400, { error: "invalid_request" }); }
    const id = typeof body.identifier === "string" ? body.identifier.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";
    const captcha = typeof body.captchaToken === "string" && body.captchaToken.length < 4096 ? body.captchaToken : undefined;
    if (!id || id.length > 254 || !password || password.length > 128) return json(400, { error: "invalid_credentials" });

    let email: string | null = null;
    const byUsername = !id.includes("@") && USERNAME.test(id.toLowerCase());
    if (id.includes("@")) email = EMAIL.test(id) ? id : null;
    else if (byUsername) {
      const r = await d.fetch(`${d.url}/rest/v1/rpc/login_email`, {
        method: "POST",
        headers: { apikey: d.secret, "content-type": "application/json" },
        body: JSON.stringify({ identifier: id }),
      });
      if (r.status === 429 || (!r.ok && /PT429|Trop de tentatives/.test(await r.clone().text()))) return json(429, { error: "rate_limited" });
      if (!r.ok) return json(503, { error: "unavailable" });
      email = (await r.json()) as string | null;
    }
    // identifiant inconnu : même parcours qu'un compte existant (même délai, mêmes limites de Supabase Auth)
    const target = email ?? `inconnu-${crypto.randomUUID()}@invalid.invalid`;
    // Aucun en-tête d'adresse IP n'est relayé : une valeur fournie par le client serait falsifiable, et Supabase Auth
    // ignore de toute façon x-forwarded-for (seul « Sb-Forwarded-For » + clé secrète + option activée est pris en compte).
    // La limite par identifiant (base) et le CAPTCHA protègent cette voie de connexion.
    const t = await d.fetch(`${d.url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: d.publishable, "content-type": "application/json" },
      body: JSON.stringify({ email: target, password, ...(captcha ? { gotrue_meta_security: { captcha_token: captcha } } : {}) }),
    });
    const out = await t.json().catch(() => ({}));
    const msg = String(out.msg ?? out.error_description ?? out.message ?? out.error ?? "");
    const ok = t.ok && !!email, badCredentials = !t.ok && t.status !== 429 && !/rate limit|captcha|email not confirmed/i.test(msg);
    // limite par identifiant : seuls les mauvais identifiants / mots de passe comptent ; une réussite remet à zéro.
    // (échec CAPTCHA ou limite atteinte : non compté, sinon un tiers sans CAPTCHA pourrait verrouiller le compte d'autrui)
    if (byUsername && (ok || badCredentials)) await d.fetch(`${d.url}/rest/v1/rpc/login_result`, {
      method: "POST", headers: { apikey: d.secret, "content-type": "application/json" }, body: JSON.stringify({ identifier: id, success: ok }),
    }).catch(() => undefined);
    if (ok) return json(200, out);
    if (t.status === 429 || /rate limit/i.test(msg)) return json(429, { error: "rate_limited" });
    if (/captcha/i.test(msg)) return json(400, { error: "captcha_failed" });
    if (/email not confirmed/i.test(msg)) return json(400, { error: "email_not_confirmed" });
    return json(400, { error: "invalid_credentials" });
  };
}
