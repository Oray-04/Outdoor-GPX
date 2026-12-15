-- Limite de connexion par identifiant : ne compter que les ÉCHECS, et remettre le compteur à zéro après une réussite.
-- Avant : chaque recherche d'identifiant (réussie ou non) comptait ; un tiers pouvait verrouiller 15 min
-- l'identifiant d'un autre utilisateur, même pendant que celui-ci se connectait normalement.
-- À appliquer EN MÊME TEMPS que le redéploiement de la fonction Edge « login » (qui appelle login_result) :
--   la migration seule rendrait la limite inopérante (plus aucun échec enregistré par l'ancienne fonction).
-- Retour arrière : voir en fin de fichier.

-- 1) login_email : vérifie seulement le nombre d'échecs récents, n'enregistre plus rien
create or replace function private.login_email(identifier text) returns text
language plpgsql security definer set search_path = '' as $$
declare u text := lower(btrim(identifier)); n int; e text;
begin
  if u is null or u !~ '^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$' then return null; end if;
  delete from private.login_throttle where at < now() - interval '15 minutes';
  select count(*) into n from private.login_throttle where username = u;
  if n >= 10 then raise exception 'Trop de tentatives' using errcode = 'PT429'; end if;
  select a.email into e from auth.users a join public.profiles p on p.id = a.id where p.username = u;
  return e;
end $$;

-- 2) login_result : appelée par la fonction Edge après la réponse de Supabase Auth
--    échec (mauvais mot de passe ou identifiant inconnu) → +1 ; réussite → compteur remis à zéro
create function private.login_result(identifier text, success boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare u text := lower(btrim(identifier));
begin
  if u is null or u !~ '^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$' then return; end if;
  if success then delete from private.login_throttle where username = u;
  else insert into private.login_throttle (username) values (u);
  end if;
end $$;
create function public.login_result(identifier text, success boolean) returns void
language sql security invoker set search_path = '' as $$ select private.login_result(identifier, success) $$;

-- 3) Droits : clé secrète (fonction Edge) uniquement
revoke all on function private.login_result(text, boolean), public.login_result(text, boolean) from public, anon, authenticated;
grant execute on function private.login_result(text, boolean), public.login_result(text, boolean) to service_role;

-- Retour arrière :
--   drop function public.login_result(text, boolean), private.login_result(text, boolean);
--   puis recréer private.login_email() tel que dans 20261214000000_account_identity.sql (qui enregistre chaque essai).
