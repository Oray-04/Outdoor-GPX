// Modération par API directe : vraies requêtes HTTP vers PostgREST, avec des jetons (JWT) signés pour chaque cas.
// Lancé par rls.sh sur la base jetable. Aucun secret réel : la clé de signature est tirée au hasard à chaque lancement.
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";

const [bin, dir, port] = process.argv.slice(2), http = 54380, secret = randomBytes(32).toString("hex");
const sql = (q) => execFileSync("psql", ["-h", dir, "-p", port, "-U", "postgres", "-d", "crete", "-v", "ON_ERROR_STOP=1", "-X", "-A", "-t", "-c", q], { encoding: "utf8" }).trim();
const U = { auteur: "a1000000-0000-0000-0000-00000000000a", lecteur: "b1000000-0000-0000-0000-00000000000b", admin: "c1000000-0000-0000-0000-00000000000c" };
sql(`insert into auth.users (id, email) values ${Object.entries(U).map(([n, id]) => `('${id}', 'http-${n}@test.fr')`).join(",")}`);
sql(`update public.profiles set is_admin = true where id = '${U.admin}'`);
sql(`do $$ begin create role authenticator login noinherit; exception when duplicate_object then null; end $$`);
sql("grant anon, authenticated to authenticator");

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims, key = secret) => { const h = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ exp: Math.floor(Date.now() / 1000) + 600, ...claims })}`; return `${h}.${createHmac("sha256", key).update(h).digest("base64url")}`; };
const T = Object.fromEntries(Object.entries(U).map(([n, sub]) => [n, jwt({ role: "authenticated", sub })]));

const srv = spawn(bin, [], { stdio: "ignore", env: { PATH: process.env.PATH, PGRST_DB_URI: `postgres://authenticator@/crete?host=${dir}&port=${port}`, PGRST_DB_SCHEMAS: "public", PGRST_DB_EXTRA_SEARCH_PATH: "public,extensions", PGRST_DB_ANON_ROLE: "anon", PGRST_JWT_SECRET: secret, PGRST_SERVER_PORT: String(http), PGRST_SERVER_HOST: "127.0.0.1" } });
const api = async (who, method, path, body, token = T[who]) => {
  const r = await fetch(`http://127.0.0.1:${http}/${path}`, { method, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), "content-type": "application/json", prefer: "resolution=merge-duplicates,return=minimal" }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { /* pas du JSON */ }
  return { s: r.status, j };
};
let ko = 0, ok = 0;
const chk = (l, c, info) => { if (c) ok++; else ko++; console.log(`${c ? "PASS" : "FAIL"} http : ${l}${c ? "" : ` ${JSON.stringify(info)}`}`); };
const row = (id, name = "Parcours") => ({ id, owner_id: U.auteur, name, sport: "trail", distance_m: 10, geom: "SRID=4326;LINESTRING Z (6 45 0, 6.1 45.1 10)" });
const pub = (id, name) => api("auteur", "POST", "public_routes?on_conflict=id", [row(id, name)]);
const seen = async (who, id) => [(await api(who, "GET", `public_routes?id=eq.${id}`)).j?.length, (await api(who, "POST", "rpc/public_routes_by_ids", { ids: [id] })).j?.length, (await api(who, "POST", "rpc/public_routes_in_bbox", { west: 5, south: 44, east: 7, north: 46 })).j?.filter((r) => r.id === id).length, (await api(who, "POST", "rpc/public_route_geojson", { route_id: id })).j?.length].join("/");
const set = (who, id, status, token) => api(who, "POST", "rpc/admin_set_content_status", { p_kind: "route", p_id: id, p_status: status, p_reason: "autre", p_message: "Phrase d'explication." }, token);

try {
  for (let i = 0; ; i++) { try { if ((await fetch(`http://127.0.0.1:${http}/`)).status !== 503) break; } catch { /* démarrage */ } if (i > 50) throw new Error("PostgREST ne démarre pas"); await new Promise((r) => setTimeout(r, 100)); }
  let r = await pub("http-1"); chk("l'auteur publie (envoi identique à celui du site)", r.s === 201 || r.s === 200, r);
  r = await pub("http-1", "Modifié"); chk("l'auteur modifie", r.s < 300, r);
  let v = await seen(null, "http-1"); chk("le visiteur voit le parcours publié", v === "1/1/1/1", v);
  r = await api("auteur", "PATCH", "public_routes?id=eq.http-1", { status: "published" }); chk("l'auteur ne modifie pas le statut", r.s === 403, r);
  r = await api("auteur", "POST", "public_routes?on_conflict=id", [{ ...row("http-1"), status: "published" }]); chk("l'auteur ne glisse pas le statut dans un envoi", r.s === 403, r);
  for (const w of ["auteur", "lecteur"]) { r = await set(w, "http-1", "hidden"); chk(`${w} : masquer est refusé`, r.s === 403, r); }
  r = await set(null, "http-1", "hidden"); chk("visiteur : masquer est refusé", r.s === 401, r);
  r = await set(null, "http-1", "hidden", jwt({ role: "authenticated", sub: U.admin }, "x".repeat(40))); chk("jeton admin falsifié : refusé", r.s === 401, r);
  r = await set("auteur", "http-1", "hidden", jwt({ role: "authenticated", sub: U.auteur, is_admin: true, app_metadata: { role: "admin" } })); chk("se dire admin dans son jeton ne suffit pas", r.s === 403, r);
  r = await api("auteur", "PATCH", `profiles?id=eq.${U.auteur}`, { is_admin: true }); chk("l'auteur ne se donne pas le rôle admin", r.s === 403, r);
  r = await api("auteur", "GET", "content_moderation"); chk("la table des décisions n'est pas exposée", r.s === 404, r);
  r = await api("auteur", "POST", "rpc/set_config", { setting_name: "crete.moderation", new_value: "1", is_local: false }); chk("le réglage interne n'est pas accessible", r.s === 404, r);
  r = await api("auteur", "POST", "rpc/purge_moderated", {}); chk("la purge n'est pas exposée", r.s === 404, r);

  r = await set("admin", "http-1", "hidden"); chk("l'admin masque", r.s < 300, r);
  v = await seen(null, "http-1"); chk("masqué : invisible du visiteur, adresse directe comprise", v === "0/0/0/0", v);
  v = await seen("lecteur", "http-1"); chk("masqué : invisible d'un autre compte", v === "0/0/0/0", v);
  v = await seen("auteur", "http-1"); chk("masqué : visible de son auteur, hors listes publiques", v === "1/0/0/1", v);
  r = await pub("http-1", "Retour"); v = await seen(null, "http-1"); chk("renvoyer ne republie pas", r.s < 300 && v === "0/0/0/0", { r, v });
  await api("auteur", "DELETE", "public_routes?id=eq.http-1"); v = await seen("auteur", "http-1"); chk("(l'auteur a bien supprimé)", v === "0/0/0/0", v);
  r = await pub("http-1", "Recréé"); v = await seen(null, "http-1"); chk("supprimer puis recréer ne republie pas", r.s < 300 && v === "0/0/0/0", { r, v });
  r = await api("auteur", "POST", "rpc/my_moderation", {}); chk("l'auteur lit motif et phrase, sans le nom du modérateur", r.j?.length === 1 && r.j[0].message === "Phrase d'explication." && !JSON.stringify(r.j).includes(U.admin), r);
  r = await set("admin", "http-1", "pending"); v = await seen(null, "http-1"); chk("en attente : invisible du visiteur", r.s < 300 && v === "0/0/0/0", { r, v });
  r = await set("admin", "http-1", "published"); v = await seen(null, "http-1"); chk("approuvé : visible du visiteur", r.s < 300 && v === "1/1/1/1", { r, v });
  r = await set("admin", "http-1", "removed"); v = [await seen(null, "http-1"), await seen("auteur", "http-1")].join(" "); chk("retiré : invisible du visiteur et de l'auteur", r.s < 300 && v === "0/0/0/0 0/0/0/0", { r, v });
  r = await pub("http-1", "Encore"); chk("retiré : republication refusée (403, message lisible)", r.s === 403 && /^MODERATION/.test(r.j?.message), r);
  r = await api("auteur", "POST", "public_routes?on_conflict=id", [row("http-2"), row("http-1")]); v = await seen(null, "http-2"); chk("un contenu retiré fait refuser tout le lot (le site renvoie alors un par un)", r.s === 403 && v === "0/0/0/0", { r, v });
} finally { srv.kill(); }
console.log(`HTTP : ${ok} réussies, ${ko} échec(s)`);
process.exit(ko ? 1 : 0);
