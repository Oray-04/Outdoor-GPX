/**
 * Règle des liens d'inscription : même règle que la base (migration event_links), qui a le dernier mot.
 * L'adresse n'est jamais ouverte ni testée : seul son texte est contrôlé.
 */
/** Raccourcisseurs d'adresses : ils cachent la vraie destination. À tenir à jour avec private.link_shorteners. */
export const SHORTENERS = [
  "adf.ly", "bit.do", "bit.ly", "bitly.com", "bl.ink", "buff.ly", "clck.ru", "cutt.ly", "dlvr.it", "fb.me",
  "goo.gl", "ift.tt", "is.gd", "kutt.it", "lc.cx", "lnkd.in", "mcaf.ee", "ouo.io", "ow.ly", "qrco.de",
  "rb.gy", "rebrand.ly", "s.id", "short.io", "shorte.st", "shorturl.at", "shorturl.com", "soo.gd", "t.co", "t.ly",
  "tiny.cc", "tiny.one", "tinyurl.com", "trib.al", "u.to", "urlz.fr", "v.gd", "vk.cc", "vu.fr", "x.co",
];
const STRICT = /^https:\/\/([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9](:\d{1,5})?([/?#]\S*)?$/;

/** Adresse normalisée, ou la raison du refus. Champ vide : ni l'une ni l'autre. */
export function checkLink(raw: string | null | undefined): { url: string | null; problem: string | null } {
  const v = (raw ?? "").trim(), no = (problem: string) => ({ url: null, problem });
  if (!v) return { url: null, problem: null };
  if (!/^https:\/\//i.test(v)) return no("Seule une adresse sécurisée, commençant par https://, est acceptée.");
  let u: URL; try { u = new URL(v); } catch { return no("Cette adresse n'est pas valide."); }
  if (u.username || u.password) return no("L'adresse ne doit pas contenir d'identifiant (signe @ avant le nom du site).");
  if (/^\[|^[\d.]+$/.test(u.hostname)) return no("Indiquez le nom du site, pas une adresse numérique (IP).");
  if (SHORTENERS.some((s) => u.hostname === s || u.hostname.endsWith(`.${s}`))) return no("Les adresses raccourcies ne sont pas acceptées : indiquez l'adresse complète du site d'inscription.");
  if (u.href.length > 500) return no("Cette adresse est trop longue (500 caractères au plus).");
  return STRICT.test(u.href) ? { url: u.href, problem: null } : no("Cette adresse n'est pas valide.");
}
/** Site de destination montré à côté du lien (forme technique pour les alphabets non latins : rien ne peut imiter un autre nom). */
export const linkHost = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
