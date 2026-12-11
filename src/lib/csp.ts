/**
 * Politique de sécurité des contenus, posée par balise <meta> (l'hébergement statique ne permet pas d'en-têtes HTTP).
 * Services externes autorisés : liste détaillée et justifiée dans `third-parties.ts` (à tenir alignée).
 * `frame-ancestors` n'est pas applicable via <meta> : l'anti-intégration (clickjacking) dépend de l'hébergeur.
 */
// Cloudflare Turnstile (anti-robot de la connexion) : autorisé seulement si une clé de site est configurée.
const TS = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ? " https://challenges.cloudflare.com" : "";
export const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${TS}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://data.geopf.fr https://tile.openstreetmap.org https://tile.opentopomap.org https://api.thunderforest.com https://tile.thunderforest.com https://s3.amazonaws.com",
  "font-src 'self' data:",
  `connect-src 'self' blob: https://s3.amazonaws.com https://data.geopf.fr https://tile.openstreetmap.org https://tile.opentopomap.org https://api.thunderforest.com https://tile.thunderforest.com https://nominatim.openstreetmap.org https://overpass-api.de https://overpass.private.coffee https://overpass.kumi.systems https://valhalla1.openstreetmap.de https://api.open-meteo.com https://geo.api.gouv.fr https://apicarto.ign.fr https://hiking.waymarkedtrails.org https://*.supabase.co wss://*.supabase.co${TS}`,
  "worker-src 'self' blob:",
  "child-src 'self' blob:",
  `frame-src 'self'${TS}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "upgrade-insecure-requests",
].join("; ");
