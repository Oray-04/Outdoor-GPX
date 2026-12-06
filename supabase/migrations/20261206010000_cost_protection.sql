-- Crête — maîtrise des coûts et protection contre les abus (06/12/2026).
-- Toutes les protections sont dans la base : elles s'appliquent quel que soit le client (site, script, appel direct).
-- Erreurs renvoyées avec le code PT429 → HTTP 429 « trop de requêtes » ; message préfixé « LIMITE : ».
-- Aucune donnée existante n'est modifiée.

-- ───────────── Réglages (modifiables par l'administrateur, en SQL) ─────────────
create table public.app_limits (
  key   text primary key,
  value bigint not null check (value >= 0),
  note  text not null default ''
);
insert into public.app_limits (key, value, note) values
  ('writes_rows_per_10min',   6000, 'lignes écrites par utilisateur sur 10 minutes (synchronisation comprise)'),
  ('writes_stmts_per_min',     120, 'requêtes d''écriture par utilisateur et par minute'),
  ('block_minutes',             15, 'durée du blocage temporaire après dépassement'),
  ('docs_per_user',           5000, 'documents synchronisés par utilisateur'),
  ('docs_mb_per_user',          50, 'volume des documents synchronisés par utilisateur (Mo)'),
  ('routes_per_user',          300, 'parcours publiés par utilisateur'),
  ('events_per_user',           50, 'événements publiés par utilisateur'),
  ('collections_per_user',     100, 'collections publiées par utilisateur'),
  ('db_mb_quota',              500, 'taille de base de l''offre gratuite Supabase (Mo)'),
  ('db_pct_degrade',            80, 'au-delà : publications et images de page suspendues'),
  ('db_pct_readonly',           95, 'au-delà : plus aucun nouvel enregistrement (lecture et suppression seulement)');
alter table public.app_limits enable row level security;
revoke all on public.app_limits from anon, authenticated;

create function public.app_limit(k text) returns bigint language sql stable security definer set search_path = public as $$
  select value from public.app_limits where key = k
$$;
revoke execute on function public.app_limit(text) from public, anon, authenticated;

-- ───────────── Compteurs d'écriture et blocages temporaires ─────────────
create table public.write_counters (
  user_id uuid not null,
  bucket  timestamptz not null,           -- minute
  stmts   int not null default 0,
  rows_n  int not null default 0,
  primary key (user_id, bucket)
);
create table public.rate_blocks (
  user_id    uuid primary key,
  until      timestamptz not null,
  reason     text not null,
  created_at timestamptz not null default now()
);
create table public.abuse_log (
  id         bigserial primary key,
  at         timestamptz not null default now(),
  user_id    uuid,
  kind       text not null,
  detail     text not null default ''
);
create index abuse_log_at on public.abuse_log (at);
alter table public.write_counters enable row level security;
alter table public.rate_blocks enable row level security;
alter table public.abuse_log enable row level security;
revoke all on public.write_counters, public.rate_blocks, public.abuse_log from anon, authenticated;

create function public.limit_error(msg text) returns void language plpgsql set search_path = public as $$
begin raise sqlstate 'PT429' using message = 'LIMITE : ' || msg; end $$;

-- État global : taille de la base, mise en cache 10 minutes (évite de la mesurer à chaque écriture).
create table public.guard_state (
  id         int primary key default 1 check (id = 1),
  db_bytes   bigint not null default 0,
  checked_at timestamptz not null default 'epoch'
);
insert into public.guard_state default values;
alter table public.guard_state enable row level security;
revoke all on public.guard_state from anon, authenticated;

create function public.db_usage_pct() returns numeric language plpgsql security definer set search_path = public as $$
declare g public.guard_state;
begin
  select * into g from public.guard_state where id = 1;
  if g.checked_at < now() - interval '10 minutes' then
    update public.guard_state set db_bytes = pg_database_size(current_database()), checked_at = now() where id = 1 returning * into g;
  end if;
  return round(100.0 * g.db_bytes / (public.app_limit('db_mb_quota') * 1048576), 1);
end $$;
revoke execute on function public.db_usage_pct() from public, anon, authenticated;

-- Contrôle commun à toute écriture : blocage en cours, débit, mode dégradé. Appelé une fois par requête (niveau instruction).
create function public.guard_write(n_rows int, essential boolean) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); b timestamptz := date_trunc('minute', now()); s int; r int; pct numeric; blk public.rate_blocks;
begin
  if uid is null then return; end if;  -- service / administration directe : non limité
  select * into blk from public.rate_blocks where user_id = uid;
  if found and blk.until > now() then
    perform public.limit_error(format('écritures suspendues jusqu''à %s (%s).', to_char(blk.until at time zone 'Europe/Paris', 'HH24:MI'), blk.reason));
  end if;
  insert into public.write_counters (user_id, bucket, stmts, rows_n) values (uid, b, 1, n_rows)
    on conflict (user_id, bucket) do update set stmts = write_counters.stmts + 1, rows_n = write_counters.rows_n + excluded.rows_n
    returning stmts into s;
  select coalesce(sum(rows_n), 0) into r from public.write_counters where user_id = uid and bucket > now() - interval '10 minutes';
  -- Dépassement : la requête en cours passe (une erreur annulerait aussi l'enregistrement du blocage),
  -- le blocage est enregistré et s'applique à toutes les écritures suivantes pendant « block_minutes ».
  if s > public.app_limit('writes_stmts_per_min') or r > public.app_limit('writes_rows_per_10min') then
    insert into public.rate_blocks (user_id, until, reason) values (uid, now() + make_interval(mins => public.app_limit('block_minutes')::int), case when s > public.app_limit('writes_stmts_per_min') then 'trop de requêtes par minute' else 'trop de lignes écrites en 10 minutes' end)
      on conflict (user_id) do update set until = excluded.until, reason = excluded.reason, created_at = now();
    insert into public.abuse_log (user_id, kind, detail) values (uid, 'blocage', format('%s requêtes/min, %s lignes/10 min', s, r));
  elsif s = (public.app_limit('writes_stmts_per_min') * 8) / 10 then
    insert into public.abuse_log (user_id, kind, detail) values (uid, 'alerte', format('80 %% du débit autorisé (%s requêtes/min)', s));
  end if;
  pct := public.db_usage_pct();
  if pct >= public.app_limit('db_pct_readonly') then
    perform public.limit_error(format('la base de données est presque pleine (%s %%) : enregistrements suspendus.', pct));
  elsif pct >= public.app_limit('db_pct_degrade') and not essential then
    perform public.limit_error(format('mode économie (%s %% de la base) : publications suspendues, vos données personnelles restent synchronisées.', pct));
  end if;
  -- ménage occasionnel (≈ 1 écriture sur 50)
  if random() < 0.02 then
    delete from public.write_counters where bucket < now() - interval '1 day';
    delete from public.rate_blocks where until < now() - interval '1 day';
    delete from public.abuse_log where at < now() - interval '90 days';
  end if;
end $$;
revoke execute on function public.guard_write(int, boolean) from public, anon, authenticated;

-- ───────────── Déclencheurs : documents synchronisés (essentiels) ─────────────
create function public.documents_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; uid uuid := auth.uid(); cnt bigint; bytes bigint;
begin
  select count(*) into n from new_rows;
  perform public.guard_write(n, true);
  if uid is not null then
    select count(*) filter (where not deleted), coalesce(sum(pg_column_size(data)), 0) into cnt, bytes from public.documents where owner_id = uid;
    if cnt > public.app_limit('docs_per_user') then perform public.limit_error(format('nombre maximal de documents atteint (%s).', public.app_limit('docs_per_user'))); end if;
    if bytes > public.app_limit('docs_mb_per_user') * 1048576 then perform public.limit_error(format('espace de stockage du compte plein (%s Mo).', public.app_limit('docs_mb_per_user'))); end if;
  end if;
  return null;
end $$;
create trigger documents_guard_ins after insert on public.documents referencing new table as new_rows for each statement execute function public.documents_guard();
create trigger documents_guard_upd after update on public.documents referencing new table as new_rows for each statement execute function public.documents_guard();

-- ───────────── Déclencheurs : contenus publiés (non essentiels) ─────────────
create function public.public_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare n int; uid uuid := auth.uid(); cnt bigint; lim bigint;
begin
  select count(*) into n from new_rows;
  perform public.guard_write(n, false);
  if uid is not null then
    execute format('select count(*) from public.%I where owner_id = $1', TG_TABLE_NAME) into cnt using uid;
    lim := public.app_limit(case TG_TABLE_NAME when 'public_routes' then 'routes_per_user' when 'public_events' then 'events_per_user' else 'collections_per_user' end);
    if cnt > lim then perform public.limit_error(format('nombre maximal de contenus publiés atteint (%s).', lim)); end if;
  end if;
  return null;
end $$;
create trigger public_routes_guard_ins after insert on public.public_routes referencing new table as new_rows for each statement execute function public.public_guard();
create trigger public_routes_guard_upd after update on public.public_routes referencing new table as new_rows for each statement execute function public.public_guard();
create trigger public_events_guard_ins after insert on public.public_events referencing new table as new_rows for each statement execute function public.public_guard();
create trigger public_events_guard_upd after update on public.public_events referencing new table as new_rows for each statement execute function public.public_guard();
create trigger public_collections_guard_ins after insert on public.public_collections referencing new table as new_rows for each statement execute function public.public_guard();
create trigger public_collections_guard_upd after update on public.public_collections referencing new table as new_rows for each statement execute function public.public_guard();

-- Taille unitaire plus stricte pour les documents synchronisés (8 Mo → 5 Mo).
alter table public.documents drop constraint if exists documents_data_check;
alter table public.documents add constraint documents_data_size check (pg_column_size(data) < 5242880) not valid;

-- ───────────── Surveillance (administrateur uniquement) ─────────────
create function public.admin_usage() returns jsonb language plpgsql stable security definer set search_path = public, auth as $$
declare out jsonb;
begin
  if not public.is_admin() then raise exception 'Réservé à l''administrateur' using errcode = '42501'; end if;
  select jsonb_build_object(
    'checked_at', now(),
    'users', (select count(*) from auth.users),
    'active_7d', (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    'active_30d', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
    'db_bytes', pg_database_size(current_database()),
    'db_quota_bytes', public.app_limit('db_mb_quota') * 1048576,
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
revoke execute on function public.admin_usage() from public, anon;
grant execute on function public.admin_usage() to authenticated;

-- Débloquer un utilisateur (administrateur).
create function public.admin_unblock_all() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_admin() then raise exception 'Réservé à l''administrateur' using errcode = '42501'; end if;
  delete from public.rate_blocks; get diagnostics n = row_count; return n;
end $$;
revoke execute on function public.admin_unblock_all() from public, anon;
grant execute on function public.admin_unblock_all() to authenticated;
