// Fonction Edge « login » : connexion par identifiant ou e-mail. Logique dans handler.ts (testée par tests/login-function.test.ts).
// Déployée avec verify_jwt = false : elle sert AVANT la connexion ; elle n'accepte que les sites listés dans ORIGINS.
import { makeLoginHandler } from "./handler.ts";

const key = (json: string | undefined, legacy: string | undefined) => {
  try { const k = json ? JSON.parse(json).default : undefined; if (k) return k as string; } catch { /* format inattendu */ }
  return legacy ?? "";
};

Deno.serve(makeLoginHandler({
  url: Deno.env.get("SUPABASE_URL")!,
  publishable: key(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS"), Deno.env.get("SUPABASE_ANON_KEY")),
  secret: key(Deno.env.get("SUPABASE_SECRET_KEYS"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")),
  origins: ["https://oray-04.github.io", "http://localhost:3000"],
  fetch,
}));
