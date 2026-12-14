-- Identité des comptes : prénom, nom et identifiant unique.
-- Permet la connexion par identifiant OU par adresse e-mail (même compte, même mot de passe).
-- Les comptes existants sont conservés tels quels : les nouvelles colonnes sont facultatives,
-- la connexion par e-mail reste inchangée. Les mots de passe restent gérés par Supabase Auth (jamais stockés ici).
-- Retour arrière : voir le bloc en fin de fichier.

-- 1) Colonnes (facultatives), contrôles côté serveur ─────────────────────────
alter table public.profiles
  add column first_name text,
  add column last_name  text,
  add column username   text;

alter table public.profiles
  add constraint profiles_first_name_check check (first_name is null or (char_length(first_name) between 1 and 60 and first_name !~ '[[:cntrl:]<>]')),
  add constraint profiles_last_name_check  check (last_name  is null or (char_length(last_name)  between 1 and 80 and last_name  !~ '[[:cntrl:]<>]')),
  -- 3 à 30 caractères : minuscules, chiffres, point, tiret, tiret bas ; commence et finit par une lettre ou un chiffre ; jamais de « @ »
  add constraint profiles_username_format  check (username is null or (username ~ '^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$'
    and username not in ('admin', 'administrateur', 'administrator', 'root', 'support', 'contact', 'crete', 'moderateur', 'moderator', 'system', 'invite'))),
  add constraint profiles_username_key unique (username);

-- Normalisation serveur : espaces retirés, identifiant en minuscules, champ vide = NULL.
create function private.profiles_normalize() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.first_name := nullif(btrim(new.first_name), '');
  new.last_name  := nullif(btrim(new.last_name), '');
  new.username   := nullif(lower(btrim(new.username)), '');
  return new;
end $$;
create trigger profiles_normalize before insert or update of first_name, last_name, username on public.profiles
  for each row execute function private.profiles_normalize();

-- Chacun peut modifier ses propres prénom, nom et identifiant (règle profiles_update_own : sa seule fiche).
-- Ces colonnes ne sont PAS lisibles publiquement : chacun lit les siennes via my_profile().
grant update (first_name, last_name, username) on public.profiles to authenticated;

-- 2) Inscription : le profil reçoit prénom, nom et identifiant saisis dans le formulaire ──
-- Valeur invalide ou identifiant déjà pris → l'inscription entière est refusée (rien n'est créé).
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare m jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
begin
  insert into public.profiles (id, display_name, first_name, last_name, username)
  values (new.id, '', m->>'first_name', m->>'last_name', m->>'username')
  on conflict (id) do nothing;
  return new;
end $$;

-- 3) Lecture de sa propre identité ──────────────────────────────────────────
create function private.my_profile() returns table (first_name text, last_name text, username text)
language sql stable security definer set search_path = '' as $$
  select p.first_name, p.last_name, p.username from public.profiles p where p.id = auth.uid()
$$;
create function public.my_profile() returns table (first_name text, last_name text, username text)
language sql stable security invoker set search_path = '' as $$ select * from private.my_profile() $$;

-- 4) Disponibilité d'un identifiant (formulaire d'inscription, vérification en direct) ──
create function private.username_available(candidate text) returns boolean
language sql stable security definer set search_path = '' as $$
  select lower(btrim(candidate)) ~ '^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$'
    and lower(btrim(candidate)) not in ('admin', 'administrateur', 'administrator', 'root', 'support', 'contact', 'crete', 'moderateur', 'moderator', 'system', 'invite')
    and not exists (select 1 from public.profiles p where p.username = lower(btrim(candidate)) and p.id is distinct from auth.uid())
$$;
create function public.username_available(candidate text) returns boolean
language sql stable security invoker set search_path = '' as $$ select private.username_available(candidate) $$;

-- 5) Connexion par identifiant : retrouve l'e-mail du compte, côté serveur uniquement ──
-- Appelée seulement par la fonction Edge « login » (clé secrète) : l'e-mail n'est jamais renvoyé au navigateur.
-- Au plus 10 essais par identifiant et par quart d'heure (protection contre les essais en série).
create table private.login_throttle (username text not null, at timestamptz not null default now());
create index login_throttle_username_at on private.login_throttle (username, at);
alter table private.login_throttle enable row level security;
revoke all on private.login_throttle from public, anon, authenticated;

create function private.login_email(identifier text) returns text
language plpgsql security definer set search_path = '' as $$
declare u text := lower(btrim(identifier)); n int; e text;
begin
  if u is null or u !~ '^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$' then return null; end if;
  delete from private.login_throttle where at < now() - interval '15 minutes';
  select count(*) into n from private.login_throttle where username = u;
  insert into private.login_throttle (username) values (u);
  if n >= 10 then raise exception 'Trop de tentatives' using errcode = 'PT429'; end if;
  select a.email into e from auth.users a join public.profiles p on p.id = a.id where p.username = u;
  return e;
end $$;
create function public.login_email(identifier text) returns text
language sql security invoker set search_path = '' as $$ select private.login_email(identifier) $$;

-- 6) Droits d'exécution au plus juste ───────────────────────────────────────
revoke all on function private.profiles_normalize(), private.my_profile(), private.username_available(text), private.login_email(text) from public, anon, authenticated;
revoke all on function public.my_profile(), public.username_available(text), public.login_email(text) from public, anon, authenticated;
grant execute on function private.my_profile(), public.my_profile() to authenticated;
grant execute on function private.username_available(text), public.username_available(text) to anon, authenticated;
grant usage on schema private to service_role;
grant execute on function private.login_email(text), public.login_email(text) to service_role;

-- Retour arrière (dans cet ordre) :
--   drop function public.login_email(text), private.login_email(text), public.username_available(text), private.username_available(text),
--     public.my_profile(), private.my_profile();
--   drop table private.login_throttle;
--   drop trigger profiles_normalize on public.profiles; drop function private.profiles_normalize();
--   puis recréer private.handle_new_user() tel que dans 20261211020000_security_private_schema.sql ;
--   alter table public.profiles drop column first_name, drop column last_name, drop column username;
--   (les prénoms, noms et identifiants saisis entre-temps sont alors perdus ; les comptes et mots de passe ne sont pas touchés)
