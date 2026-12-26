-- Modération, lot 5 : avertissement, suspension, bannissement et réactivation d'un compte.
--   * compte suspendu ou banni : toute écriture refusée par la base (données privées, publications, signalements), même avec
--     une session ouverte avant la suspension. Restent possibles : lecture, export, rectification de l'identité, suppression du compte ;
--   * bannissement, ou suppression d'un compte sanctionné : adresse e-mail refusée à l'inscription pendant 12 mois. Seule une
--     empreinte HMAC est gardée, jamais l'adresse. N'agit que si le hook d'inscription est activé dans Supabase.
-- Clé HMAC : tirée au sort ici même et rangée dans le coffre de Supabase (Vault). Elle n'est ni affichée, ni dans le code.
-- À appliquer après event_links. Retour arrière : fin de fichier.

insert into public.app_limits (key, value, note) values
  ('signup_ban_months', 12, 'adresse d''un compte sanctionné refusée à l''inscription pendant n mois')
on conflict (key) do nothing;

-- 1) Sanctions et avertissements ─────────────────────────────────────────────
create table private.account_sanctions (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  level       text not null check (level in ('suspended', 'banned')),
  reason      text not null check (reason in ('lien_frauduleux', 'contenu_inapproprie', 'trace_inapproprie', 'donnees_personnelles', 'droits_tiers', 'information_trompeuse', 'autre')),
  message     text not null check (char_length(btrim(message)) between 10 and 500),
  fingerprint text,        -- empreinte de l'adresse au moment du bannissement, pour pouvoir le lever
  decided_at  timestamptz not null default now()
);
create table private.account_warnings (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  reason     text not null check (reason in ('lien_frauduleux', 'contenu_inapproprie', 'trace_inapproprie', 'donnees_personnelles', 'droits_tiers', 'information_trompeuse', 'autre')),
  message    text not null check (char_length(btrim(message)) between 10 and 500),
  created_at timestamptz not null default now()
);
create index account_warnings_user on private.account_warnings (user_id);
create table private.banned_emails (
  fingerprint text primary key,
  expires_at  timestamptz not null
);
alter table private.account_sanctions enable row level security;
alter table private.account_warnings enable row level security;
alter table private.banned_emails enable row level security;
revoke all on private.account_sanctions, private.account_warnings, private.banned_emails from public, anon, authenticated;

alter table private.moderation_log drop constraint moderation_log_action_check;
alter table private.moderation_log add constraint moderation_log_action_check check (action in ('approuver', 'rejeter', 'masquer', 'retirer', 'retablir', 'mettre_en_attente',
  'contestation_ouverte', 'contestation_close', 'suppression_definitive', 'signalement_traite', 'signalement_rejete', 'signalement_rouvert', 'presentation_videe',
  'avertir', 'suspendre', 'bannir', 'reactiver'));

-- 2) Toute écriture refusée ───────────────────────────────────────────────────
create function private.is_suspended() returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from private.account_sanctions s where s.user_id = auth.uid()) $$;

-- Règles RESTRICTIVES : elles s'ajoutent en ET, aucune autre règle ne peut les contourner.
do $$ declare t text; begin
  foreach t in array array['documents', 'public_routes', 'public_events', 'public_collections', 'content_reports'] loop
    execute format('create policy %I on public.%I as restrictive for insert to authenticated with check (not (select private.is_suspended()))', t || '_active_insert', t);
    execute format('create policy %I on public.%I as restrictive for update to authenticated using (not (select private.is_suspended())) with check (not (select private.is_suspended()))', t || '_active_update', t);
    execute format('create policy %I on public.%I as restrictive for delete to authenticated using (not (select private.is_suspended()))', t || '_active_delete', t);
  end loop;
end $$;

-- Même refus, avec un message lisible, avant toute autre vérification. Fonction « invoker » : elle ne vise que les requêtes de
-- l'utilisateur, pas la suppression en cascade de ses données quand il supprime son compte (faite par le propriétaire des tables).
create function private.refuse_suspended() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user = 'authenticated' and private.is_suspended() then
    raise sqlstate 'PT403' using message = 'COMPTE SUSPENDU : vous pouvez consulter et exporter vos données, mais plus rien enregistrer ni publier. Le motif est affiché dans « Mon espace ».';
  end if;
  return null;
end $$;
create trigger documents_active before insert or update or delete on public.documents for each statement execute function private.refuse_suspended();
create trigger public_routes_active before insert or update or delete on public.public_routes for each statement execute function private.refuse_suspended();
create trigger public_events_active before insert or update or delete on public.public_events for each statement execute function private.refuse_suspended();
create trigger public_collections_active before insert or update or delete on public.public_collections for each statement execute function private.refuse_suspended();
-- présentation et nom affiché : textes publics. Prénom, nom et identifiant restent modifiables (rectification).
create trigger profiles_active before update of bio, display_name on public.profiles for each statement execute function private.refuse_suspended();

-- Signalement : passe par une fonction « definer » ; contrôle sur la ligne elle-même, quel que soit le chemin
create function private.refuse_suspended_report() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.account_sanctions s where s.user_id = new.reporter_id) then
    raise sqlstate 'PT403' using message = 'COMPTE SUSPENDU : vous ne pouvez plus envoyer de signalement. Le motif est affiché dans « Mon espace ».';
  end if;
  return new;
end $$;
create trigger content_reports_active before insert on public.content_reports for each row execute function private.refuse_suspended_report();

-- 3) Empreinte des adresses ───────────────────────────────────────────────────
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'moderation_email_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'moderation_email_key', 'Empreinte des adresses e-mail bannies (modération)');
  end if;
end $$;
create function private.email_fingerprint(mail text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare k text := (select decrypted_secret from vault.decrypted_secrets where name = 'moderation_email_key');
begin
  if k is null then raise exception 'Clé « moderation_email_key » absente du coffre (Vault)' using errcode = '55000'; end if;
  return encode(extensions.hmac(private.normalize_email(mail), k, 'sha256'), 'hex');
end $$;
create function private.ban_fingerprint(f text) returns void
language sql security definer set search_path = '' as $$
  insert into private.banned_emails (fingerprint, expires_at) values (f, now() + make_interval(months => private.app_limit('signup_ban_months')::int))
    on conflict (fingerprint) do update set expires_at = excluded.expires_at
$$;
-- Lever à la main l'interdiction d'une adresse dont le compte n'existe plus (éditeur SQL) : select private.unblock_email('...')
create function private.unblock_email(mail text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin delete from private.banned_emails where fingerprint = private.email_fingerprint(mail); return found; end $$;

-- Un compte sanctionné qui se supprime ne revient pas aussitôt avec la même adresse
create function private.on_sanctioned_user_deleted() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.email is not null and exists (select 1 from private.account_sanctions s where s.user_id = old.id) then
    begin perform private.ban_fingerprint(private.email_fingerprint(old.email));
    exception when others then raise warning 'empreinte non enregistrée : %', sqlerrm;  -- le droit à l'effacement passe avant
    end;
  end if;
  return old;
end $$;
create trigger on_sanctioned_user_deleted before delete on auth.users for each row execute function private.on_sanctioned_user_deleted();

-- Hook d'inscription : règles existantes inchangées, puis contrôle de l'empreinte (même message neutre que les autres refus)
alter function private.before_user_created(jsonb) rename to before_user_created_rules;
create function private.before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare res jsonb := private.before_user_created_rules(event); mail text := coalesce(event #>> '{user,email}', '');
begin
  if res = '{}'::jsonb and mail <> '' and exists (select 1 from private.banned_emails b where b.fingerprint = private.email_fingerprint(mail) and b.expires_at > now()) then
    return private.refuse_signup('banni', 403, 'Inscription impossible avec ces informations. Écrivez-nous si vous pensez à une erreur.');
  end if;
  return res;
end $$;

-- 4) Action de l'administrateur ───────────────────────────────────────────────
create function private.admin_sanction(p_user uuid, p_action text, p_reason text, p_message text) returns void
language plpgsql security definer set search_path = '' as $$
declare msg text := btrim(coalesce(p_message, '')); mail text; cur private.account_sanctions; f text;
begin
  perform private.require_moderator();
  if p_action is null or p_action not in ('avertir', 'suspendre', 'bannir', 'reactiver') then raise exception 'Action inconnue' using errcode = '22023'; end if;
  if p_action <> 'reactiver' and (p_reason is null or p_reason not in ('lien_frauduleux', 'contenu_inapproprie', 'trace_inapproprie', 'donnees_personnelles', 'droits_tiers', 'information_trompeuse', 'autre') or char_length(msg) not between 10 and 500) then
    raise exception 'Un motif et une phrase d''explication (10 à 500 caractères) sont obligatoires' using errcode = '22023';
  end if;
  select u.email into mail from auth.users u where u.id = p_user for update;
  if not found then raise exception 'Compte introuvable' using errcode = 'P0002'; end if;
  if p_action <> 'reactiver' and exists (select 1 from public.profiles p where p.id = p_user and p.is_admin) then
    raise exception 'Un compte administrateur ne peut pas être sanctionné' using errcode = '22023';
  end if;
  select * into cur from private.account_sanctions s where s.user_id = p_user;

  if p_action = 'avertir' then
    insert into private.account_warnings (user_id, reason, message) values (p_user, p_reason, msg);
  elsif p_action = 'reactiver' then
    if cur.user_id is null then raise exception 'Ce compte n''est pas suspendu' using errcode = '22023'; end if;
    delete from private.banned_emails where fingerprint = cur.fingerprint;
    delete from private.account_sanctions where user_id = p_user;
  else
    if p_action = 'suspendre' and cur.level = 'banned' then raise exception 'Ce compte est déjà banni : réactivez-le d''abord' using errcode = '22023'; end if;
    if p_action = 'bannir' and mail is not null then f := private.email_fingerprint(mail); perform private.ban_fingerprint(f); end if;
    insert into private.account_sanctions (user_id, level, reason, message, fingerprint) values (p_user, case p_action when 'bannir' then 'banned' else 'suspended' end, p_reason, msg, f)
      on conflict (user_id) do update set level = excluded.level, reason = excluded.reason, message = excluded.message, fingerprint = coalesce(excluded.fingerprint, private.account_sanctions.fingerprint), decided_at = now();
    delete from private.trusted_publishers where user_id = p_user;  -- après réactivation, son prochain événement repasse par la validation
  end if;
  perform private.log_moderation(p_action, 'account', null, p_user, case when p_action <> 'reactiver' then p_reason end, msg);
end $$;

-- Ce que lit la personne concernée : la décision et ses avertissements (jamais qui a décidé)
create function private.my_account_status() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'sanction', (select jsonb_build_object('level', s.level, 'reason', s.reason, 'message', s.message, 'at', s.decided_at) from private.account_sanctions s where s.user_id = auth.uid()),
    'warnings', (select coalesce(jsonb_agg(jsonb_build_object('reason', w.reason, 'message', w.message, 'at', w.created_at) order by w.created_at desc), '[]'::jsonb) from private.account_warnings w where w.user_id = auth.uid()))
$$;

-- 5) Recherche d'un compte : même fonction qu'au lot 3, avec sanction et avertissements ──
drop function public.admin_members(text); drop function private.admin_members(text);
create function private.admin_members(p_query text)
returns table (id uuid, username text, display_name text, bio text, created_at timestamptz, is_admin boolean, published bigint, moderated bigint, reports_received bigint, reports_rejected bigint, sanction text, sanction_reason text, sanction_message text, sanctioned_at timestamptz, warnings jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(btrim(coalesce(p_query, '')));
begin
  perform private.require_moderator();
  if char_length(q) < 3 then raise exception 'Saisissez au moins 3 caractères' using errcode = '22023'; end if;
  return query
    select p.id, p.username, p.display_name, p.bio, p.created_at, p.is_admin,
      (select count(*) from public.public_routes x where x.owner_id = p.id and x.status = 'published') + (select count(*) from public.public_events x where x.owner_id = p.id and x.status = 'published') + (select count(*) from public.public_collections x where x.owner_id = p.id and x.status = 'published'),
      (select count(*) from private.content_moderation m where m.owner_id = p.id and m.status in ('hidden', 'removed')),
      (select count(*) from public.content_reports r where (r.kind = 'route' and exists (select 1 from public.public_routes x where x.id = r.content_id and x.owner_id = p.id))
         or (r.kind = 'event' and exists (select 1 from public.public_events x where x.id = r.content_id and x.owner_id = p.id))
         or (r.kind = 'collection' and exists (select 1 from public.public_collections x where x.id = r.content_id and x.owner_id = p.id))),
      (select count(*) from public.content_reports r where r.reporter_id = p.id and r.state = 'rejete'),
      s.level, s.reason, s.message, s.decided_at,
      (select coalesce(jsonb_agg(jsonb_build_object('reason', w.reason, 'message', w.message, 'at', w.created_at) order by w.created_at desc), '[]'::jsonb) from private.account_warnings w where w.user_id = p.id)
    from public.profiles p join auth.users u on u.id = p.id left join private.account_sanctions s on s.user_id = p.id
    where position(q in coalesce(p.username, '')) > 0 or position(q in lower(p.display_name)) > 0 or lower(u.email) = q
       or (char_length(q) >= 8 and left(p.id::text, char_length(q)) = q)
    order by p.created_at desc limit 20;
end $$;

-- 6) Conservation : avertissements 12 mois, empreintes jusqu'à leur échéance ───
create function private.purge_sanctions() returns integer
language plpgsql security definer set search_path = '' as $$
declare a int; b int;
begin
  delete from private.account_warnings where created_at < now() - make_interval(months => private.app_limit('moderation_keep_months')::int);
  get diagnostics a = row_count;
  delete from private.banned_emails where expires_at <= now();
  get diagnostics b = row_count;
  return a + b;
end $$;

create function public.admin_members(p_query text)
returns table (id uuid, username text, display_name text, bio text, created_at timestamptz, is_admin boolean, published bigint, moderated bigint, reports_received bigint, reports_rejected bigint, sanction text, sanction_reason text, sanction_message text, sanctioned_at timestamptz, warnings jsonb)
language sql stable security invoker set search_path = '' as $$ select * from private.admin_members(p_query) $$;
create function public.admin_sanction(p_user uuid, p_action text, p_reason text default null, p_message text default '') returns void
language sql security invoker set search_path = '' as $$ select private.admin_sanction(p_user, p_action, p_reason, p_message) $$;
create function public.my_account_status() returns jsonb language sql stable security invoker set search_path = '' as $$ select private.my_account_status() $$;

revoke all on function private.is_suspended(), private.refuse_suspended(), private.refuse_suspended_report(), private.email_fingerprint(text), private.ban_fingerprint(text), private.unblock_email(text),
  private.on_sanctioned_user_deleted(), private.before_user_created(jsonb), private.before_user_created_rules(jsonb), private.admin_sanction(uuid, text, text, text), private.my_account_status(), private.admin_members(text),
  private.purge_sanctions(), public.admin_members(text), public.admin_sanction(uuid, text, text, text), public.my_account_status() from public, anon, authenticated;
revoke all on function private.before_user_created_rules(jsonb) from supabase_auth_admin;
grant execute on function private.before_user_created(jsonb) to supabase_auth_admin;
grant execute on function private.is_suspended(), private.my_account_status(), public.my_account_status() to authenticated;
-- refusent en interne tout autre compte que l'administrateur (42501)
grant execute on function private.admin_members(text), public.admin_members(text), private.admin_sanction(uuid, text, text, text), public.admin_sanction(uuid, text, text, text) to authenticated;

-- Retour arrière (lève toutes les sanctions) :
--   drop trigger on_sanctioned_user_deleted on auth.users ; drop triggers documents_active, public_routes_active, public_events_active, public_collections_active, profiles_active, content_reports_active ;
--   drop des 15 policies « <table>_active_insert/_update/_delete » ;
--   drop function public.admin_sanction(uuid, text, text, text), public.my_account_status(), private.admin_sanction(uuid, text, text, text), private.my_account_status(), private.purge_sanctions(),
--     private.is_suspended(), private.refuse_suspended(), private.refuse_suspended_report(), private.on_sanctioned_user_deleted(), private.unblock_email(text), private.ban_fingerprint(text) ;
--   drop function private.before_user_created(jsonb) ; alter function private.before_user_created_rules(jsonb) rename to before_user_created ; grant execute on function private.before_user_created(jsonb) to supabase_auth_admin ;
--   drop function private.email_fingerprint(text) ; drop table private.account_sanctions, private.account_warnings, private.banned_emails ;
--   recréer admin_members (20261229000000) ; delete from vault.secrets where name = 'moderation_email_key' ; delete from public.app_limits where key = 'signup_ban_months'.
