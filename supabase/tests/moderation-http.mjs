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

  // Lot 2 : signalements
  const rep = (who, id, reason = "erreur") => api(who, "POST", "rpc/report_content", { p_kind: "route", p_id: id, p_reason: reason, p_message: "Test" });
  await Promise.all([3, 4, 5, 6, 7, 8, 9].map((i) => pub(`http-${i}`)));
  r = await rep("lecteur", "http-3"); chk("un compte signale", r.s < 300, r);
  r = await rep("lecteur", "http-3"); chk("deux fois : refusé (409)", r.s === 409, r);
  r = await rep(null, "http-3"); chk("visiteur : signaler est refusé", r.s === 401, r);
  r = await rep("auteur", "http-3"); chk("son propre contenu : refusé", r.s === 400, r);
  r = await rep("lecteur", "http-1"); chk("contenu retiré : non signalable", r.s >= 400, r);
  r = await Promise.all([4, 5, 6, 7, 8, 9].map((i) => rep("lecteur", `http-${i}`))); chk("6 envois simultanés : le quota de 5 par heure tient", r.filter((x) => x.s < 300).length === 4 && r.filter((x) => x.s === 429).length === 2, r.map((x) => x.s));
  const cols = "id,kind,content_id,state";
  r = await api("lecteur", "GET", `content_reports?select=${cols}`); chk("il lit ses signalements", r.j?.length === 5, r); const rid = r.j?.[0]?.id;
  r = await api("auteur", "GET", `content_reports?select=${cols}`); chk("un autre compte n'en lit aucun", r.s === 200 && r.j.length === 0, r);
  r = await api(null, "GET", `content_reports?select=${cols}`); chk("un visiteur n'y accède pas", r.s === 401, r);
  r = await api("lecteur", "PATCH", `content_reports?id=eq.${rid}`, { state: "traite" }); chk("il ne change pas l'état du sien", r.s === 403, r);
  r = await api("lecteur", "PATCH", `content_reports?id=eq.${rid}`, { reason: "autre" }); chk("il ne change pas le motif du sien", r.s === 403, r);
  r = await api("lecteur", "DELETE", `content_reports?id=eq.${rid}`); chk("il n'efface pas le sien", r.s === 403, r);
  for (const [f, b] of [["admin_reports", {}], ["admin_report_count", {}], ["admin_set_report_state", { p_id: rid, p_state: "traite" }]]) { r = await api("lecteur", "POST", `rpc/${f}`, b); chk(`${f} : refusé à un compte ordinaire`, r.s === 403, r); }
  r = await api("admin", "POST", "rpc/admin_set_report_state", { p_id: rid, p_state: "traite" }); chk("l'admin traite un signalement", r.s < 300, r);
  r = await api("admin", "POST", "rpc/admin_reports", {}); chk("l'admin lit la file", r.j?.some((x) => x.id === rid && x.state === "traite"), r.s);

  // Lot 3 : panel, journal, double authentification
  const rpc = (who, f, b = {}, token) => api(who, "POST", `rpc/${f}`, b, token), aal = (who, level, key) => jwt({ role: "authenticated", sub: U[who], aal: level }, key);
  const calls = [["admin_contents", {}], ["admin_members", { p_query: "http" }], ["admin_log", {}], ["admin_mfa_required", {}], ["admin_clear_bio", { p_user: U.auteur, p_reason: "autre", p_message: "Phrase d'explication." }], ["admin_set_contested", { p_kind: "route", p_id: "http-1", p_contested: true }]];
  for (const [f, b] of calls) { const a = await rpc("lecteur", f, b), v0 = await rpc(null, f, b); chk(`${f} : refusé au compte ordinaire et au visiteur`, a.s === 403 && v0.s === 401, [a, v0]); }
  for (const t of ["moderation_log", "profile_moderation"]) { r = await api("admin", "GET", t); chk(`${t} : table non exposée, même à l'admin`, r.s === 404, r); }
  for (const f of ["log_moderation", "purge_moderation_log"]) { r = await rpc("admin", f); chk(`${f} : fonction interne non exposée`, r.s === 404, r); }
  r = await rpc("admin", "admin_contents", { p_status: "removed" }); chk("l'admin filtre les contenus retirés", r.j?.length > 0 && r.j.every((x) => x.status === "removed"), r);
  r = await rpc("admin", "admin_log"); const last = r.j?.[0]?.id; chk("l'admin lit le journal, chaque action y figure", r.j?.some((x) => x.action === "retirer" && x.content_id === "http-1") && r.j.some((x) => x.action === "signalement_traite"), r);
  r = await api("auteur", "PATCH", `profiles?id=eq.${U.auteur}`, { bio: "Texte déplacé" }); chk("(l'auteur remplit sa présentation)", r.s < 300, r);
  r = await rpc("admin", "admin_clear_bio", { p_user: U.auteur, p_reason: "autre", p_message: "Phrase d'explication." }); chk("l'admin vide une présentation", r.s < 300, r);
  await api("auteur", "PATCH", `profiles?id=eq.${U.auteur}`, { bio: "Texte déplacé" }); r = await api(null, "GET", `profiles?id=eq.${U.auteur}&select=bio`); chk("renvoyer le même texte ne le remet pas", r.j?.[0]?.bio === "", r);
  r = await rpc("auteur", "my_profile_notice"); chk("l'auteur lit pourquoi, sans le nom du modérateur", r.j?.length === 1 && !JSON.stringify(r.j).includes(U.admin), r);
  sql("update public.app_limits set value = 1 where key = 'moderation_require_mfa'");
  r = await rpc("admin", "admin_contents", {}, aal("admin", "aal1")); chk("2FA exigée : jeton sans code refusé", r.s === 403 && /double authentification/.test(r.j?.message), r);
  r = await set("admin", "http-3", "hidden", aal("admin", "aal1")); v = await seen(null, "http-3"); chk("2FA exigée : l'action sans code n'a aucun effet", r.s === 403 && v === "1/1/1/1", { r, v });
  r = await rpc("admin", "admin_contents", {}, aal("admin", "aal2")); chk("2FA exigée : jeton avec code accepté", r.s === 200, r);
  r = await rpc("admin", "admin_contents", {}, aal("admin", "aal2", "x".repeat(40))); chk("2FA exigée : jeton « avec code » falsifié refusé", r.s === 401, r);
  r = await rpc("lecteur", "admin_contents", {}, aal("lecteur", "aal2")); chk("2FA : un code ne donne pas le rôle admin", r.s === 403, r);
  sql("update public.app_limits set value = 0 where key = 'moderation_require_mfa'");
  r = await rpc("admin", "admin_log", {}, aal("admin", "aal1")); chk("2FA non exigée : l'admin modère sans code ; les refus n'ont rien écrit au journal", r.s === 200 && r.j.filter((x) => x.id > last).length === 1, r.j?.slice(0, 4));

  // Lot 4 : liens d'inscription et premiers événements
  sql("update public.app_limits set value = 1 where key = 'events_review'");
  const evt = (id, registration_url) => api("auteur", "POST", "public_events?on_conflict=id", [{ id, owner_id: U.auteur, name: "Trail", date: "2027-06-01", registration_url }]);
  const seesEvent = async (who, id) => (await api(who, "GET", `public_events?id=eq.${id}&select=id,status`)).j;
  for (const u of ["http://exemple.fr", "https://127.0.0.1/x", "https://2130706433", "https://banque.fr@pirate.fr", "https://bit.ly/x"]) { r = await evt("http-ev-ko", u); chk(`lien refusé en base : ${u}`, r.s >= 400, r); }
  r = await evt("http-ev", "https://inscription.fr"); let a4 = await seesEvent("auteur", "http-ev"), v4 = await seesEvent(null, "http-ev"); chk("premier événement : en attente, vu de son auteur, invisible du visiteur", r.s < 300 && a4[0]?.status === "pending" && v4.length === 0, { r, a4, v4 });
  r = await api("auteur", "PATCH", "public_events?id=eq.http-ev", { status: "published" }); chk("l'auteur ne s'approuve pas lui-même", r.s === 403, r);
  r = await rpc("auteur", "admin_set_content_status", { p_kind: "event", p_id: "http-ev", p_status: "published" }); chk("ni par la fonction d'administration", r.s === 403, r);
  r = await rpc("admin", "admin_pending_count"); chk("l'admin voit un contenu à valider", r.j === 1, r);
  r = await rpc("admin", "admin_set_content_status", { p_kind: "event", p_id: "http-ev", p_status: "published" }); v4 = await seesEvent(null, "http-ev"); chk("approuvé : visible du visiteur", r.s < 300 && v4.length === 1, { r, v4 });
  r = await evt("http-ev", "https://pirate.fr"); v4 = await seesEvent(null, "http-ev"); chk("site du lien changé après approbation : invisible du visiteur", r.s < 300 && v4.length === 0, { r, v4 });
  // Lot 5 : suspension. Le jeton de l'auteur date d'AVANT la suspension : c'est la « session déjà ouverte ».
  sql("update public.app_limits set value = 0 where key = 'events_review'");
  const sanction = (who, id, p_action) => rpc(who, "admin_sanction", { p_user: id, p_action, p_reason: "autre", p_message: "Phrase d'explication." });
  const doc = () => api("auteur", "POST", "documents?on_conflict=owner_id,kind,id", [{ owner_id: U.auteur, kind: "favorites", id: "h5", data: {}, updated_at: new Date().toISOString(), deleted: false }]);
  r = await doc(); chk("(préparation) synchronisation privée", r.s < 300, r);
  r = await pub("http-5"); chk("(préparation) publication", r.s < 300, r);
  await api("lecteur", "POST", "public_routes?on_conflict=id", [{ ...row("http-lecteur"), owner_id: U.lecteur }]);
  for (const w of ["auteur", "lecteur", null]) { r = await sanction(w, U.lecteur, "suspendre"); chk(`${w ?? "visiteur"} : ne suspend personne`, r.s === 401 || r.s === 403, r); }
  r = await sanction("admin", U.auteur, "suspendre"); chk("l'admin suspend", r.s < 300, r);
  const susp = (x) => x.s === 403 && /^COMPTE SUSPENDU/.test(x.j?.message ?? "");
  const tries = { "synchronisation privée": doc, "suppression privée": () => api("auteur", "DELETE", "documents?id=eq.h5"), "nouvelle publication": () => pub("http-6"), "modification": () => api("auteur", "PATCH", "public_routes?id=eq.http-5", { name: "X" }),
    "retrait": () => api("auteur", "DELETE", "public_routes?id=eq.http-5"), "événement": () => evt("http-ev5", ""), "signalement": () => rpc("auteur", "report_content", { p_kind: "route", p_id: "http-lecteur", p_reason: "autre", p_message: "x" }), "présentation": () => api("auteur", "PATCH", `profiles?id=eq.${U.auteur}`, { bio: "Texte" }) };
  for (const [n, f] of Object.entries(tries)) { r = await f(); chk(`suspendu, session ouverte avant : ${n} refusée`, susp(r), r); }
  r = await sanction("auteur", U.auteur, "reactiver"); chk("le compte suspendu ne se réactive pas", r.s === 403, r);
  r = await api("auteur", "GET", "documents?select=id"); chk("suspendu : lit et exporte ses données", r.s === 200 && r.j.length > 0, r);
  r = await api("auteur", "PATCH", `profiles?id=eq.${U.auteur}`, { first_name: "Corrigé" }); chk("suspendu : corrige son identité", r.s < 300, r);
  r = await rpc("auteur", "my_account_status"); chk("suspendu : lit le motif", r.j?.sanction?.level === "suspended" && r.j.sanction.message === "Phrase d'explication.", r);
  r = await rpc("lecteur", "my_account_status"); chk("un autre compte ne voit que le sien", r.j?.sanction === null, r);
  r = await sanction("admin", U.auteur, "reactiver"); const back = [await doc(), await pub("http-5", "Retour")]; chk("réactivé : tout refonctionne", r.s < 300 && back.every((x) => x.s < 300), { r, back });
} finally { srv.kill(); }
console.log(`HTTP : ${ok} réussies, ${ko} échec(s)`);
process.exit(ko ? 1 : 0);
