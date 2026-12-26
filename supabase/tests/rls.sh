#!/usr/bin/env bash
# Teste la migration et les règles d'accès (RLS) sur une base PostgreSQL + PostGIS LOCALE jetable.
# Usage : bash supabase/tests/rls.sh      (nécessite postgresql-16 et postgresql-16-postgis-3)
set -euo pipefail
cd "$(dirname "$0")/../.."
PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}
DIR=$(mktemp -d); chmod 755 "$DIR"; chown postgres "$DIR" 2>/dev/null || true
PORT=${PGPORT:-54329}
as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
as_pg "$PGBIN/initdb -D $DIR/data -A trust >/dev/null"
# pg_cron : le vrai s'il est installé (paquet postgresql-16-cron), sinon une doublure qui enregistre seulement la programmation
CRON=; if [ -f "$("$PGBIN/pg_config" --sharedir 2>/dev/null || echo /usr/share/postgresql/16)/extension/pg_cron.control" ]; then CRON=1
  printf "shared_preload_libraries = 'pg_cron'\ncron.database_name = 'crete'\ncron.use_background_workers = on\n" >> "$DIR/data/postgresql.conf"; fi
as_pg "$PGBIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log -w start >/dev/null"
trap 'as_pg "$PGBIN/pg_ctl -D $DIR/data -m immediate stop >/dev/null" || true; rm -rf "$DIR"' EXIT
PSQL="psql -h $DIR -p $PORT -U postgres -v ON_ERROR_STOP=1 -q -X"
as_pg "$PSQL -d postgres -c 'create database crete'" >/dev/null
RUN="as_pg"
run() { as_pg "$PSQL -d crete -f $1"; }

# Simulation minimale de l'environnement Supabase (auth.users, auth.uid(), rôles)
cat > "$DIR/stub.sql" <<'SQL'
create schema auth; create schema if not exists extensions;
create table auth.users (id uuid primary key default gen_random_uuid(), email text, last_sign_in_at timestamptz, raw_user_meta_data jsonb);
create table auth.mfa_factors (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users (id) on delete cascade, status text);
create function auth.uid() returns uuid language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb, '{}'::jsonb) $$;
do $$ begin
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create role supabase_auth_admin nologin;
end $$;
create extension if not exists pgcrypto schema extensions;
-- coffre de Supabase (Vault), réduit à ce que les migrations utilisent
create schema vault; create table vault.secrets (id uuid primary key default gen_random_uuid(), name text unique, secret text, description text);
create view vault.decrypted_secrets as select id, name, description, secret as decrypted_secret from vault.secrets;
create function vault.create_secret(new_secret text, new_name text, new_description text) returns uuid language sql as $$ insert into vault.secrets (secret, name, description) values (new_secret, new_name, new_description) returning id $$;
grant usage on schema public, extensions to anon, authenticated;
grant usage on schema auth to anon, authenticated;
alter database crete set search_path = "$user", public, extensions;
SQL
chmod 644 "$DIR/stub.sql"; cat supabase/migrations/*.sql > "$DIR/mig.sql"
if [ -z "$CRON" ]; then
  echo "create schema cron; create table cron.job (jobname text primary key, schedule text, command text); create function cron.schedule(a text, b text, c text) returns bigint language sql as 'insert into cron.job values (a, b, c) on conflict (jobname) do update set schedule = b, command = c returning 1::bigint';" >> "$DIR/stub.sql"
  sed -i '/^create extension if not exists pg_cron/d' "$DIR/mig.sql"
fi
 (echo "-- validation des événements : essayée à part, dans links.sql"; echo "update public.app_limits set value = 0 where key = 'events_review';"; cat supabase/tests/rls.sql supabase/tests/moderation.sql supabase/tests/reports.sql supabase/tests/panel.sql supabase/tests/links.sql supabase/tests/sanctions.sql supabase/tests/purges.sql) > "$DIR/rls.sql"; chmod 644 "$DIR"/*.sql
as_pg "$PSQL -d crete -f $DIR/stub.sql"
as_pg "psql -h $DIR -p $PORT -U postgres -d crete -v ON_ERROR_STOP=1 -q -X -c 'select 1'" >/dev/null
as_pg "$PSQL -d crete -f $DIR/mig.sql"
as_pg "psql -h $DIR -p $PORT -U postgres -d crete -v ON_ERROR_STOP=0 -X -A -t -f $DIR/rls.sql" 2>&1 | tee "$DIR/out.txt"
echo "----"
if grep -qE '^FAIL|ERROR' "$DIR/out.txt"; then echo "ÉCHEC : voir les lignes FAIL / ERROR"; exit 1; fi
# Mêmes règles, par de vraies requêtes HTTP signées (PostgREST, l'API de Supabase) : POSTGREST=/chemin/postgrest bash supabase/tests/rls.sh
if [ -n "${POSTGREST:-}" ]; then node supabase/tests/moderation-http.mjs "$POSTGREST" "$DIR" "$PORT"; else echo "(tests HTTP non lancés : variable POSTGREST absente)"; fi
echo "OK : $(grep -c '^PASS' "$DIR/out.txt") vérifications réussies"
