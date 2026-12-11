-- Durcissement après l'audit de sécurité (phase 2).
-- Toutes les fonctions SECURITY DEFINER quittent le schéma « public » (exposé par l'API)
-- pour un schéma « private » non exposé. Leur search_path devient '' et tous les noms sont qualifiés.
-- Les règles d'accès (policies) reçoivent un rôle explicite (to anon / to authenticated).
-- Les contrôles de taille ajoutés en NOT VALID sont validés sur les lignes existantes.
--
-- Ordre :
--   1) schéma private fermé par défaut ;
--   2) déplacement des fonctions (ALTER … SET SCHEMA garde le même identifiant interne :
--      déclencheurs et policies continuent de fonctionner sans interruption) ;
--   3) réécriture des corps avec search_path = '' ;
--   4) droits d'exécution au plus juste ;
--   5) points d'entrée minces dans public pour les 4 appels faits par le site ;
--   6) policies recréées avec rôle explicite ;
--   7) validation des contrôles de taille.
-- Toute la migration s'exécute dans une seule transaction : en cas d'erreur, rien n'est modifié.

-- 1) Schéma privé ─────────────────────────────────────────────────────────────
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to anon, authenticated;  -- nécessaire pour appeler les fonctions autorisées ci-dessous, pas pour lister ou créer
alter default privileges in schema private revoke execute on functions from public, anon, authenticated;

-- 2) Déplacement ──────────────────────────────────────────────────────────────
alter function public.can_read_public()       set schema private;
alter function public.is_admin()              set schema private;
alter function public.admin_usage()           set schema private;
alter function public.admin_unblock_all()     set schema private;
alter function public.delete_my_account()     set schema private;
alter function public.app_limit(text)         set schema private;
alter function public.db_usage_pct()          set schema private;
alter function public.limit_error(text)       set schema private;
alter function public.guard_write(int, boolean) set schema private;
alter function public.documents_guard()       set schema private;
alter function public.public_guard()          set schema private;
alter function public.handle_new_user()       set schema private;
alter function public.clamp_updated_at()      set schema private;

-- 3) Corps réécrits, search_path vide, noms qualifiés ─────────────────────────
create or replace function private.can_read_public() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null or coalesce((select value from public.app_limits where key = 'public_read'), 0) = 1
$$;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
$$;

create or replace function private.app_limit(k text) returns bigint
language sql stable security definer set search_path = '' as $$
  select value from public.app_limits where key = k
$$;

create or replace function private.limit_error(msg text) returns void
language plpgsql set search_path = '' as $$
begin raise sqlstate 'PT429' using message = 'LIMITE : ' || msg; end $$;

create or replace function private.clamp_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.updated_at is null or new.updated_at > now() then new.updated_at := now(); end if;
  return new;
end $$;

create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name) values (new.id, '') on conflict (id) do nothing;
  return new;
end $$;

create or replace function private.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Non authentifié' using errcode = '28000'; end if;
  delete from auth.users where id = uid;
end $$;

create or replace function private.admin_unblock_all() returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if not private.is_admin() then raise exception 'Réservé à l''administrateur' using errcode = '42501'; end if;
  delete from public.rate_blocks; get diagnostics n = row_count; return n;
end $$;

create or replace function private.db_usage_pct() returns numeric
language plpgsql security definer set search_path = '' as $$
declare g public.guard_state;
begin
  select * into g from public.guard_state where id = 1;
  if g.checked_at < now() - interval '10 minutes' then
    update public.guard_state set db_bytes = pg_database_size(current_database()), checked_at = now() where id = 1 returning * into g;
  end if;
  return round(100.0 * g.db_bytes / (private.app_limit('db_mb_quota') * 1048576), 1);
end $$;

create or replace function private.admin_usage() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare out jsonb;
begin
  if not private.is_admin() then raise exception 'Réservé à l''administrateur' using errcode = '42501'; end if;
  select jsonb_build_object(
    'checked_at', now(),
    'users', (select count(*) from auth.users),
    'active_7d', (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    'active_30d', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
    'db_bytes', pg_database_size(current_database()),
    'db_quota_bytes', private.app_limit('db_mb_quota') * 1048576,
    'documents', (select count(*) from public.documents where not deleted),
    'documents_bytes', (select coalesce(sum(pg_column_size(data)), 0) from public.documents),
    'public_routes', (select count(*) from public.public_routes),
    'public_events', (select count(*) from public.public_events),
    'public_collections', (select count(*) from public.public_collections),
    'writes_1h', (select coalesce(sum(stmts), 0) from public.write_counters where bucket > now() - interval '1 hour'),
    'writes_24h', (select coalesce(sum(stmts), 0) from public.write_counters where bucket > now() - interval '1 day'),
    'rows_24h', (select coalesce(sum(rows_n), 0) from public.write_counters where bucket > now() - interval '1 day'),
    'blocks_active', (select count(*) from public.rate_blocks where until > now()),
    'incidents_24h', (select count(*) from public.abuse_log where at > now() - interval '1 day'),
    'incidents', (select coalesce(jsonb_agg(x order by x.at desc), '[]') from (select at, kind, detail from public.abuse_log order by at desc limit 20) x),
    'top_users', (select coalesce(jsonb_agg(t order by t.bytes desc), '[]') from (select left(owner_id::text, 8) as user_short, count(*) as docs, sum(pg_column_size(data)) as bytes from public.documents group by owner_id order by 3 desc limit 5) t),
    'limits', (select jsonb_object_agg(key, value) from public.app_limits)
  ) into out;
  return out;
end $$;

create or replace function private.guard_write(n_rows integer, essential boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); b timestamptz := date_trunc('minute', now()); s int; r int; pct numeric; blk public.rate_blocks;
begin
  if uid is null then return; end if;
  select * into blk from public.rate_blocks where user_id = uid;
  if found and blk.until > now() then
    perform private.limit_error(format('écritures suspendues jusqu''à %s (%s).', to_char(blk.until at time zone 'Europe/Paris', 'HH24:MI'), blk.reason));
  end if;
  insert into public.write_counters (user_id, bucket, stmts, rows_n) values (uid, b, 1, n_rows)
    on conflict (user_id, bucket) do update set stmts = write_counters.stmts + 1, rows_n = write_counters.rows_n + excluded.rows_n
    returning stmts into s;
  select coalesce(sum(rows_n), 0) into r from public.write_counters where user_id = uid and bucket > now() - interval '10 minutes';
  if s > private.app_limit('writes_stmts_per_min') or r > private.app_limit('writes_rows_per_10min') then
    insert into public.rate_blocks (user_id, until, reason) values (uid, now() + make_interval(mins => private.app_limit('block_minutes')::int), case when s > private.app_limit('writes_stmts_per_min') then 'trop de requêtes par minute' else 'trop de lignes écrites en 10 minutes' end)
      on conflict (user_id) do update set until = excluded.until, reason = excluded.reason, created_at = now();
    insert into public.abuse_log (user_id, kind, detail) values (uid, 'blocage', format('%s requêtes/min, %s lignes/10 min', s, r));
  elsif s = (private.app_limit('writes_stmts_per_min') * 8) / 10 then
    insert into public.abuse_log (user_id, kind, detail) values (uid, 'alerte', format('80 %% du débit autorisé (%s requêtes/min)', s));
  end if;
  pct := private.db_usage_pct();
  if pct >= private.app_limit('db_pct_readonly') then
    perform private.limit_error(format('la base de données est presque pleine (%s %%) : enregistrements suspendus.', pct));
  elsif pct >= private.app_limit('db_pct_degrade') and not essential then
    perform private.limit_error(format('mode économie (%s %% de la base) : publications suspendues, vos données personnelles restent synchronisées.', pct));
  end if;
  if random() < 0.02 then
    delete from public.write_counters where bucket < now() - interval '1 day';
    delete from public.rate_blocks where until < now() - interval '1 day';
    delete from public.abuse_log where at < now() - interval '90 days';
  end if;
end $$;

create or replace function private.documents_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int; uid uuid := auth.uid(); cnt bigint; bytes bigint;
begin
  select count(*) into n from new_rows;
  perform private.guard_write(n, true);
  if uid is not null then
    select count(*) filter (where not deleted), coalesce(sum(pg_column_size(data)), 0) into cnt, bytes from public.documents where owner_id = uid;
    if cnt > private.app_limit('docs_per_user') then perform private.limit_error(format('nombre maximal de documents atteint (%s).', private.app_limit('docs_per_user'))); end if;
    if bytes > private.app_limit('docs_mb_per_user') * 1048576 then perform private.limit_error(format('espace de stockage du compte plein (%s Mo).', private.app_limit('docs_mb_per_user'))); end if;
  end if;
  return null;
end $$;

create or replace function private.public_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int; uid uuid := auth.uid(); cnt bigint; lim bigint;
begin
  select count(*) into n from new_rows;
  perform private.guard_write(n, false);
  if uid is not null then
    execute format('select count(*) from public.%I where owner_id = $1', TG_TABLE_NAME) into cnt using uid;
    lim := private.app_limit(case TG_TABLE_NAME when 'public_routes' then 'routes_per_user' when 'public_events' then 'events_per_user' else 'collections_per_user' end);
    if cnt > lim then perform private.limit_error(format('nombre maximal de contenus publiés atteint (%s).', lim)); end if;
  end if;
  return null;
end $$;

-- 4) Droits d'exécution : personne par défaut, puis le strict nécessaire ─────
revoke all on all functions in schema private from public, anon, authenticated;
grant execute on function private.can_read_public()   to anon, authenticated; -- évaluée dans les règles de lecture
grant execute on function private.is_admin()          to authenticated;       -- règles de suppression + statut affiché
grant execute on function private.admin_usage()       to authenticated;       -- refuse en interne si non admin (42501)
grant execute on function private.admin_unblock_all() to authenticated;       -- idem
grant execute on function private.delete_my_account() to authenticated;       -- ne supprime que auth.uid()

-- 5) Points d'entrée de l'API (appelés par le site via /rest/v1/rpc/…) ────────
-- SECURITY INVOKER : ils n'ont aucun pouvoir propre et délèguent à private.
create function public.is_admin() returns boolean
language sql stable security invoker set search_path = '' as $$ select private.is_admin() $$;
create function public.admin_usage() returns jsonb
language sql stable security invoker set search_path = '' as $$ select private.admin_usage() $$;
create function public.admin_unblock_all() returns integer
language sql security invoker set search_path = '' as $$ select private.admin_unblock_all() $$;
create function public.delete_my_account() returns void
language sql security invoker set search_path = '' as $$ select private.delete_my_account() $$;
revoke all on function public.is_admin(), public.admin_usage(), public.admin_unblock_all(), public.delete_my_account() from public, anon;
grant execute on function public.is_admin(), public.admin_usage(), public.admin_unblock_all(), public.delete_my_account() to authenticated;

-- 6) Règles d'accès avec rôle explicite ───────────────────────────────────────
-- documents : uniquement les comptes connectés, uniquement leurs lignes.
drop policy documents_owner on public.documents;
create policy documents_owner on public.documents for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- profiles : lecture selon le mode du site (ou sa propre fiche), modification de sa seule fiche.
drop policy profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to anon, authenticated
  using ((select private.can_read_public()) or id = (select auth.uid()));
drop policy profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Contenus publiés : même schéma pour les trois tables.
do $$
declare t text;
begin
  foreach t in array array['public_routes', 'public_events', 'public_collections'] loop
    execute format('drop policy %I on public.%I', t || '_read', t);
    execute format('create policy %I on public.%I for select to anon, authenticated using ((select private.can_read_public()))', t || '_read', t);
    execute format('drop policy %I on public.%I', t || '_insert', t);
    execute format('create policy %I on public.%I for insert to authenticated with check (owner_id = (select auth.uid()))', t || '_insert', t);
    execute format('drop policy %I on public.%I', t || '_update', t);
    execute format('create policy %I on public.%I for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()))', t || '_update', t);
    execute format('drop policy %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (owner_id = (select auth.uid()) or (select private.is_admin()))', t || '_delete', t);
  end loop;
end $$;

-- 7) Validation des contrôles de taille (0 ligne en défaut vérifiée avant application) ──
alter table public.documents          validate constraint documents_data_size;
alter table public.public_routes      validate constraint public_routes_country_len;
alter table public.public_routes      validate constraint public_routes_numbers;
alter table public.public_routes      validate constraint public_routes_region_len;
alter table public.public_routes      validate constraint public_routes_sport_len;
alter table public.public_events      validate constraint public_events_collection_len;
alter table public.public_events      validate constraint public_events_races_size;
alter table public.public_events      validate constraint public_events_url_len;
alter table public.public_collections validate constraint public_collections_event_len;
alter table public.public_collections validate constraint public_collections_ids_len;

-- Retour arrière : déplacer les fonctions vers public (alter function private.x() set schema public)
-- après avoir supprimé les 4 points d'entrée, puis recréer les policies sans « to ».
