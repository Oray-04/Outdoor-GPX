-- Liens d'inscription des événements publiés : https uniquement (http et tout autre schéma refusés).
-- Avant : '' ou '^https?://' (http accepté). Le site n'envoie déjà plus que des liens https (src/lib/events.ts, httpsUrl).
-- Vérifié en lecture le 15/12/2026 : 0 lien non https en production, la contrainte est donc validée directement.
-- Retour arrière : voir en fin de fichier.

alter table public.public_events drop constraint public_events_registration_url_check;
alter table public.public_events add constraint public_events_url_https check (
  registration_url = ''
  or (registration_url ~ '^https://[^/?#@[:space:]]+\.[^/?#@[:space:]]+([/?#][^[:space:]]*)?$')
);

-- Retour arrière :
--   alter table public.public_events drop constraint public_events_url_https;
--   alter table public.public_events add constraint public_events_registration_url_check
--     check (registration_url = '' or registration_url ~* '^https?://');
