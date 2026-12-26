-- Contrôle des inscriptions, avant la création du compte (hook Supabase Auth « Before User Created »).
-- Permet, sans redéployer le site : fermer un canal (e-mail, Google), plafonner les inscriptions par heure,
-- et refuser une adresse, un domaine ou une adresse IP bannis.
-- La migration seule ne change RIEN : le contrôle démarre quand le hook est activé dans Supabase
-- (Authentication > Hooks > Before User Created > Postgres > schéma « private », fonction « before_user_created »).
-- En cas d'erreur interne, l'inscription est refusée (jamais acceptée par défaut). Les connexions ne sont pas concernées.
--
-- Réglages à chaud (SQL Editor) :
--   fermer l'e-mail :      update public.app_limits set value = 0 where key = 'signup_email';
--   ouvrir Google :        update public.app_limits set value = 1 where key = 'signup_google';
--   changer un plafond :   update public.app_limits set value = 50 where key = 'signups_per_hour';
--   bannir une adresse :   select private.block_signup('email', 'x@exemple.fr', 'spam');      -- ou 'domain', 'ip' ; 12 mois, la relancer repart pour 12 mois
--   lever l'interdiction : delete from private.signup_blocklist where value = 'x@exemple.fr';
-- Retour arrière : désactiver D'ABORD le hook dans Supabase, puis voir en fin de fichier.

-- 1) Réglages ─────────────────────────────────────────────────────────────────
insert into public.app_limits (key, value, note) values
  ('signup_email',             1, 'inscription par e-mail : 1 = ouverte, 0 = fermée (en plus du réglage général de Supabase)'),
  ('signup_google',            0, 'inscription avec Google : 1 = ouverte, 0 = fermée (les comptes existants se connectent toujours)'),
  ('signups_per_hour',        30, 'inscriptions acceptées par heure, tous canaux confondus'),
  ('signups_per_ip_hour',      5, 'inscriptions acceptées par heure depuis une même adresse IP (réseau /64 en IPv6)'),
  ('signups_per_domain_hour',  5, 'inscriptions acceptées par heure pour un même domaine d''e-mail (hors grandes messageries)'),
  ('blocklist_keep_months',   12, 'durée d''une interdiction d''adresse, de domaine ou d''IP, en mois')
on conflict (key) do nothing;

-- 2) Tables internes ──────────────────────────────────────────────────────────
-- inscriptions acceptées : sert aux plafonds, puis à l'enquête en cas d'incident ; 30 jours
create table private.signup_log (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  channel text not null,
  domain  text not null default '',
  ip      inet
);
create index signup_log_at on private.signup_log (at);
-- refus : simple compteur par heure et par motif, sans donnée personnelle (une attaque ne peut pas remplir la base)
create table private.signup_refusals (
  hour   timestamptz not null,
  reason text not null,
  n      int not null default 0,
  primary key (hour, reason)
);
create table private.signup_blocklist (
  kind       text not null check (kind in ('email', 'domain', 'ip')),
  value      text not null check (char_length(value) between 1 and 254),
  reason     text not null default '',
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + make_interval(months => coalesce(private.app_limit('blocklist_keep_months'), 12)::int),
  primary key (kind, value)
);
alter table private.signup_log       enable row level security;
alter table private.signup_refusals  enable row level security;
alter table private.signup_blocklist enable row level security;
revoke all on private.signup_log, private.signup_refusals, private.signup_blocklist from public, anon, authenticated;

-- 3) Adresses normalisées ─────────────────────────────────────────────────────
-- « Jean.Dupont+test@googlemail.com » et « jeandupont@gmail.com » sont la même boîte : même forme pour les deux.
create function private.normalize_email(e text) returns text
language sql immutable set search_path = '' as $$
  select case when d in ('gmail.com', 'googlemail.com') then replace(l, '.', '') || '@gmail.com' else l || '@' || d end
  from (select split_part(split_part(lower(btrim(e)), '@', 1), '+', 1) as l, split_part(lower(btrim(e)), '@', 2) as d) x
$$;
-- IPv4 : l'adresse ; IPv6 : le réseau /64 (un abonné en change librement à l'intérieur). Valeur illisible : NULL.
create function private.normalize_ip(raw text) returns inet
language plpgsql immutable set search_path = '' as $$
declare a inet;
begin
  a := nullif(btrim(raw), '')::inet;
  return case when family(a) = 6 then network(set_masklen(a, 64))::inet else host(a)::inet end;
exception when others then return null;
end $$;

-- 4) Bannir une adresse, un domaine ou une IP (SQL Editor uniquement) ──────────
create function private.block_signup(p_kind text, p_value text, p_reason text default '') returns text
language plpgsql set search_path = '' as $$
declare v text := case p_kind when 'email' then private.normalize_email(p_value) when 'ip' then private.normalize_ip(p_value)::text else lower(btrim(p_value)) end;
begin
  if v is null then raise exception 'Valeur invalide : %', p_value using errcode = '22023'; end if;
  insert into private.signup_blocklist (kind, value, reason) values (p_kind, v, p_reason)
    on conflict (kind, value) do update set reason = excluded.reason, expires_at = excluded.expires_at;
  return v;
end $$;
-- Efface les interdictions échues ; lancée chaque jour par private.run_purges() (migration des purges).
create function private.purge_signup_blocklist() returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from private.signup_blocklist where expires_at <= now();
  get diagnostics n = row_count;
  return n;
end $$;

-- 5) Le hook ──────────────────────────────────────────────────────────────────
create function private.refuse_signup(p_reason text, p_code int, p_message text) returns jsonb
language plpgsql set search_path = '' as $$
begin
  insert into private.signup_refusals as r (hour, reason, n) values (date_trunc('hour', now()), p_reason, 1)
    on conflict (hour, reason) do update set n = r.n + 1;
  return jsonb_build_object('error', jsonb_build_object('http_code', p_code, 'message', p_message));
end $$;

create function private.before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  provider text := coalesce(event #>> '{user,app_metadata,provider}', '');
  mail     text := private.normalize_email(coalesce(event #>> '{user,email}', ''));
  dom      text := split_part(mail, '@', 2);
  addr     inet := private.normalize_ip(event #>> '{metadata,ip_address}');
  hour_all int; hour_ip int; hour_dom int;
  busy     text := 'Trop d''inscriptions en ce moment : réessayez dans une heure.';
begin
  -- canal : seuls l'e-mail et Google existent ; tout autre fournisseur est refusé
  if provider not in ('email', 'google') then
    return private.refuse_signup('canal inconnu', 403, 'Ce mode d''inscription n''est pas disponible.');
  end if;
  if coalesce(private.app_limit('signup_' || provider), 0) <> 1 then
    return private.refuse_signup('canal fermé : ' || provider, 403, 'Les inscriptions sont fermées pour le moment.');
  end if;

  -- adresses bannies : message neutre, sans dire pourquoi ; une interdiction échue n'agit plus, même si la purge n'est pas passée
  if exists (select 1 from private.signup_blocklist b where b.expires_at > now() and ((b.kind = 'email' and b.value = mail)
      or (b.kind = 'domain' and (b.value = dom or right(dom, char_length(b.value) + 1) = '.' || b.value))
      or (b.kind = 'ip' and b.value = addr::text))) then
    return private.refuse_signup('banni', 403, 'Inscription impossible avec ces informations. Écrivez-nous si vous pensez à une erreur.');
  end if;

  -- plafonds : une inscription à la fois, sinon plusieurs demandes simultanées passeraient ensemble
  perform pg_advisory_xact_lock(hashtext('crete.signup'));
  select count(*), count(*) filter (where l.ip = addr), count(*) filter (where l.domain = dom)
    into hour_all, hour_ip, hour_dom
    from private.signup_log l where l.at > now() - interval '1 hour';
  if hour_all >= coalesce(private.app_limit('signups_per_hour'), 0) then
    return private.refuse_signup('plafond général', 429, busy);
  end if;
  if addr is not null and hour_ip >= coalesce(private.app_limit('signups_per_ip_hour'), 0) then
    return private.refuse_signup('plafond par IP', 429, busy);
  end if;
  if dom not in ('gmail.com', 'outlook.com', 'outlook.fr', 'hotmail.com', 'hotmail.fr', 'live.fr', 'live.com', 'msn.com', 'yahoo.fr', 'yahoo.com',
      'icloud.com', 'me.com', 'orange.fr', 'wanadoo.fr', 'free.fr', 'sfr.fr', 'laposte.net', 'bbox.fr', 'proton.me', 'protonmail.com', 'gmx.fr')
     and hour_dom >= coalesce(private.app_limit('signups_per_domain_hour'), 0) then
    return private.refuse_signup('plafond par domaine', 429, busy);
  end if;

  insert into private.signup_log (channel, domain, ip) values (provider, left(dom, 253), addr);
  delete from private.signup_log where at < now() - interval '30 days';
  delete from private.signup_refusals where hour < now() - interval '90 days';
  return '{}'::jsonb;
end $$;

-- 6) Droits : seul le service d'authentification de Supabase appelle le hook ──
revoke all on function private.normalize_email(text), private.normalize_ip(text), private.block_signup(text, text, text), private.purge_signup_blocklist(),
  private.refuse_signup(text, int, text), private.before_user_created(jsonb) from public, anon, authenticated;
grant usage on schema private to supabase_auth_admin;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;

-- Retour arrière (APRÈS avoir désactivé le hook dans Supabase, sinon toute inscription échoue) :
--   drop function private.before_user_created(jsonb), private.refuse_signup(text, int, text), private.block_signup(text, text, text), private.purge_signup_blocklist(),
--     private.normalize_ip(text), private.normalize_email(text);
--   drop table private.signup_log, private.signup_refusals, private.signup_blocklist;
--   revoke usage on schema private from supabase_auth_admin;
--   delete from public.app_limits where key in ('signup_email', 'signup_google', 'signups_per_hour', 'signups_per_ip_hour', 'signups_per_domain_hour', 'blocklist_keep_months');
