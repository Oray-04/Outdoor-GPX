-- Modération, lot 1 : statut de publication des parcours, événements et collections.
--   published : visible du public        pending : en attente de validation
--   hidden    : masqué, réversible       removed : retiré, visible de l'administrateur seulement
-- La décision vit dans private.content_moderation, à part du contenu : elle survit si l'auteur supprime puis republie.
-- La colonne `status` des tables publiques en est une copie, recalculée par déclencheur à chaque écriture :
-- aucune requête d'un utilisateur ne peut la choisir. Les contenus déjà publiés restent « published ».
-- À appliquer APRÈS la mise en ligne du site compatible (src/lib/moderation.ts). Retour arrière : fin de fichier.

-- 1) Réglages ─────────────────────────────────────────────────────────────────
insert into public.app_limits (key, value, note) values
  ('moderation_purge_days',  30, 'jours entre le masquage d''un contenu et sa suppression définitive (délai suspendu pendant une contestation)'),
  ('moderation_keep_months', 12, 'mois de conservation d''une décision de modération après suppression ou rétablissement du contenu')
on conflict (key) do nothing;

-- 2) Décisions ────────────────────────────────────────────────────────────────
create table private.content_moderation (
  kind         text not null check (kind in ('route', 'event', 'collection')),
  content_id   text not null check (char_length(content_id) between 3 and 80),
  owner_id     uuid not null references auth.users (id) on delete cascade,
  status       text not null check (status in ('published', 'pending', 'hidden', 'removed')),
  reason       text check (reason in ('lien_frauduleux', 'contenu_inapproprie', 'trace_inapproprie', 'donnees_personnelles', 'droits_tiers', 'information_trompeuse', 'autre')),
  message      text not null default '' check (char_length(message) <= 500),  -- phrase lue par l'auteur
  decided_by   uuid references auth.users (id) on delete set null,
  decided_at   timestamptz not null default now(),
  purge_at     timestamptz,   -- suppression définitive prévue (hidden et removed)
  contested_at timestamptz,   -- contestation en cours : la purge attend
  purged_at    timestamptz,   -- contenu définitivement supprimé
  primary key (kind, content_id),
  -- un masquage ou un retrait est toujours motivé : motif type + phrase précise
  check (status not in ('hidden', 'removed') or (reason is not null and char_length(btrim(message)) >= 10))
);
create index content_moderation_owner on private.content_moderation (owner_id);
create index content_moderation_decided_by on private.content_moderation (decided_by);
alter table private.content_moderation enable row level security;
revoke all on private.content_moderation from public, anon, authenticated;

-- 3) Colonne `status` ─────────────────────────────────────────────────────────
alter table public.public_routes      add column status text not null default 'published' constraint public_routes_status      check (status in ('published', 'pending', 'hidden', 'removed'));
alter table public.public_events      add column status text not null default 'published' constraint public_events_status      check (status in ('published', 'pending', 'hidden', 'removed'));
alter table public.public_collections add column status text not null default 'published' constraint public_collections_status check (status in ('published', 'pending', 'hidden', 'removed'));

create function private.apply_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text := case TG_TABLE_NAME when 'public_routes' then 'route' when 'public_events' then 'event' else 'collection' end; st text;
begin
  -- changer l'identifiant détacherait le contenu de sa décision
  if TG_OP = 'UPDATE' and new.id is distinct from old.id then
    raise exception 'L''identifiant d''un contenu publié ne change pas' using errcode = '42501';
  end if;
  select m.status into st from private.content_moderation m where m.kind = k and m.content_id = new.id;
  if TG_OP = 'INSERT' and st = 'removed' then
    raise sqlstate 'PT403' using message = 'MODERATION : ce contenu a été retiré et ne peut pas être republié.';
  end if;
  new.status := coalesce(st, 'published');
  return new;
end $$;
revoke all on function private.apply_status() from public, anon, authenticated;
create trigger public_routes_status      before insert or update on public.public_routes      for each row execute function private.apply_status();
create trigger public_events_status      before insert or update on public.public_events      for each row execute function private.apply_status();
create trigger public_collections_status before insert or update on public.public_collections for each row execute function private.apply_status();

-- 4) Droits par colonne : `status` et `created_at` ne sont plus écrivables par l'API ──
revoke insert, update on public.public_routes, public.public_events, public.public_collections from anon, authenticated;
grant insert (id, owner_id, name, sport, region, country, distance_m, gain_m, loss_m, min_ele, max_ele, description, geom, updated_at),
      update (id, owner_id, name, sport, region, country, distance_m, gain_m, loss_m, min_ele, max_ele, description, geom, updated_at)
  on public.public_routes to authenticated;
grant insert (id, owner_id, name, organizer, date, place, region, description, rules, practical, registration_url, races, collection_id, page, runner_map, updated_at),
      update (id, owner_id, name, organizer, date, place, region, description, rules, practical, registration_url, races, collection_id, page, runner_map, updated_at)
  on public.public_events to authenticated;
grant insert (id, owner_id, title, description, route_ids, event_id, updated_at),
      update (id, owner_id, title, description, route_ids, event_id, updated_at)
  on public.public_collections to authenticated;

-- 5) Lecture et suppression : anciennes règles REMPLACÉES (deux règles permissives s'additionneraient) ──
do $$
declare t text;
begin
  foreach t in array array['public_routes', 'public_events', 'public_collections'] loop
    execute format('drop policy %I on public.%I', t || '_read', t);
    execute format($p$create policy %I on public.%I for select to anon
      using (status = 'published' and (select private.can_read_public()))$p$, t || '_read_anon', t);
    execute format($p$create policy %I on public.%I for select to authenticated
      using ((status = 'published' and (select private.can_read_public()))
          or (owner_id = (select auth.uid()) and status <> 'removed')
          or (select private.is_admin()))$p$, t || '_read_auth', t);
    -- l'administrateur ne supprime plus directement : il masque ou retire, par la fonction ci-dessous
    execute format('drop policy %I on public.%I', t || '_delete', t);
    execute format('create policy %I on public.%I for delete to authenticated using (owner_id = (select auth.uid()) and status <> ''removed'')', t || '_delete', t);
  end loop;
end $$;

-- listes publiques : jamais un contenu masqué, même pour son auteur ou l'administrateur (signatures inchangées)
create or replace function public.public_routes_in_bbox(west double precision, south double precision, east double precision, north double precision, max_rows int default 200)
returns table (id text, name text, sport text, distance_m real, gain_m real, owner_id uuid, geometry jsonb)
language sql stable security invoker set search_path = public, extensions as $$
  select r.id, r.name, r.sport, r.distance_m, r.gain_m, r.owner_id,
         st_asgeojson(st_simplifypreserveTopology(r.geom, 0.0002))::jsonb
  from public.public_routes r
  where r.status = 'published' and r.geom && st_makeenvelope(west, south, east, north, 4326)
  order by r.updated_at desc
  limit least(greatest(max_rows, 1), 500)
$$;
create or replace function public.public_routes_by_ids(ids text[])
returns table (id text, name text, sport text, region text, country text, distance_m real, gain_m real, loss_m real, min_ele real, max_ele real, owner_id uuid, geometry jsonb)
language sql stable security invoker set search_path = public, extensions as $$
  select r.id, r.name, r.sport, r.region, r.country, r.distance_m, r.gain_m, r.loss_m, r.min_ele, r.max_ele, r.owner_id,
         st_asgeojson(st_simplifypreserveTopology(r.geom, 0.0002))::jsonb
  from public.public_routes r
  where r.status = 'published' and r.id = any(ids)
  limit 100
$$;

-- 6) Garde-fou des publications : une décision de modération n'est ni comptée, ni bloquée quand la base est pleine ──
-- (réglage de transaction posé par la fonction de modération ; l'API ne permet pas de le poser)
create or replace function private.public_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n int; uid uuid := auth.uid(); cnt bigint; lim bigint;
begin
  if current_setting('crete.moderation', true) = '1' then return null; end if;
  select count(*) into n from new_rows;
  perform private.guard_write(n, false);
  if uid is not null then
    execute format('select count(*) from public.%I where owner_id = $1', TG_TABLE_NAME) into cnt using uid;
    lim := private.app_limit(case TG_TABLE_NAME when 'public_routes' then 'routes_per_user' when 'public_events' then 'events_per_user' else 'collections_per_user' end);
    if cnt > lim then perform private.limit_error(format('nombre maximal de contenus publiés atteint (%s).', lim)); end if;
  end if;
  return null;
end $$;

-- 7) Actions de l'administrateur ──────────────────────────────────────────────
-- Contrôle unique, appelé par CHAQUE action (la double authentification s'y ajoutera, une fois activée et testée).
create function private.require_moderator() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Réservé à l''administrateur' using errcode = '42501'; end if;
end $$;

create function private.admin_set_content_status(p_kind text, p_id text, p_status text, p_reason text, p_message text) returns void
language plpgsql security definer set search_path = '' as $$
declare t text; own uuid; msg text := btrim(coalesce(p_message, ''));
begin
  perform private.require_moderator();
  t := case p_kind when 'route' then 'public_routes' when 'event' then 'public_events' when 'collection' then 'public_collections' end;
  if t is null or p_status is null or p_status not in ('published', 'pending', 'hidden', 'removed') then
    raise exception 'Type de contenu ou statut inconnu' using errcode = '22023';
  end if;
  if p_status in ('hidden', 'removed') and (p_reason is null or char_length(msg) < 10) then
    raise exception 'Un motif et une phrase d''explication (10 caractères au moins) sont obligatoires' using errcode = '22023';
  end if;
  execute format('select owner_id from public.%I where id = $1 for update', t) into own using p_id;
  if own is null then select m.owner_id into own from private.content_moderation m where m.kind = p_kind and m.content_id = p_id; end if;
  if own is null then raise exception 'Contenu introuvable' using errcode = 'P0002'; end if;

  insert into private.content_moderation as m (kind, content_id, owner_id, status, reason, message, decided_by, purge_at)
    values (p_kind, p_id, own, p_status, p_reason, msg, auth.uid(),
            case when p_status in ('hidden', 'removed') then now() + make_interval(days => private.app_limit('moderation_purge_days')::int) end)
  on conflict (kind, content_id) do update set
    status = excluded.status, reason = excluded.reason, message = excluded.message, decided_by = excluded.decided_by, decided_at = now(),
    -- masqué puis retiré : le délai court depuis le premier masquage
    purge_at = case when excluded.purge_at is null then null else coalesce(m.purge_at, excluded.purge_at) end,
    contested_at = case when excluded.purge_at is null then null else m.contested_at end,
    purged_at = case when excluded.purge_at is null then null else m.purged_at end;

  perform set_config('crete.moderation', '1', true);
  execute format('update public.%I set status = $1 where id = $2', t) using p_status, p_id;
  perform set_config('crete.moderation', '', true);
end $$;

-- Contestation reçue (par e-mail) : la suppression définitive attend ; à la clôture, le temps d'attente est rendu.
create function private.admin_set_contested(p_kind text, p_id text, p_contested boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_moderator();
  update private.content_moderation m set
    purge_at = case when not p_contested and m.contested_at is not null then m.purge_at + (now() - m.contested_at) else m.purge_at end,
    contested_at = case when p_contested then coalesce(m.contested_at, now()) end
  where m.kind = p_kind and m.content_id = p_id and m.status in ('hidden', 'removed') and m.purged_at is null;
  if not found then raise exception 'Aucun contenu masqué ou retiré à cette adresse' using errcode = 'P0002'; end if;
end $$;

-- 8) Ce que voit l'auteur : statut, motif et explication de SES contenus (jamais qui a décidé) ──
create function private.my_moderation() returns table (kind text, content_id text, status text, reason text, message text, decided_at timestamptz, purge_at timestamptz, contested boolean)
language sql stable security definer set search_path = '' as $$
  select m.kind, m.content_id, m.status, m.reason, m.message, m.decided_at, m.purge_at, m.contested_at is not null
  from private.content_moderation m where m.owner_id = auth.uid() and m.status <> 'published'
$$;

-- 9) Suppression définitive à échéance. Lancée chaque jour par pg_cron, dans une migration séparée : rien n'est planifié ici.
create function private.purge_moderated() returns integer
language plpgsql security definer set search_path = '' as $$
declare n int; total int := 0; keep interval := make_interval(months => private.app_limit('moderation_keep_months')::int); r record;
begin
  for r in select * from (values ('route', 'public_routes'), ('event', 'public_events'), ('collection', 'public_collections')) v(k, t) loop
    execute format('delete from public.%I c using private.content_moderation m where m.kind = $1 and m.content_id = c.id
      and m.status in (''hidden'', ''removed'') and m.contested_at is null and m.purge_at <= now()', r.t) using r.k;
    get diagnostics n = row_count; total := total + n;
  end loop;
  update private.content_moderation set status = 'removed', purged_at = now()
    where status in ('hidden', 'removed') and contested_at is null and purge_at <= now() and purged_at is null;
  delete from private.content_moderation where purged_at < now() - keep or (status = 'published' and decided_at < now() - keep);
  return total;
end $$;

-- 10) Points d'entrée et droits ───────────────────────────────────────────────
create function public.admin_set_content_status(p_kind text, p_id text, p_status text, p_reason text default null, p_message text default '') returns void
language sql security invoker set search_path = '' as $$ select private.admin_set_content_status(p_kind, p_id, p_status, p_reason, p_message) $$;
create function public.admin_set_contested(p_kind text, p_id text, p_contested boolean) returns void
language sql security invoker set search_path = '' as $$ select private.admin_set_contested(p_kind, p_id, p_contested) $$;
create function public.my_moderation() returns table (kind text, content_id text, status text, reason text, message text, decided_at timestamptz, purge_at timestamptz, contested boolean)
language sql stable security invoker set search_path = '' as $$ select * from private.my_moderation() $$;

revoke all on function private.require_moderator(), private.purge_moderated(),
  private.admin_set_content_status(text, text, text, text, text), private.admin_set_contested(text, text, boolean), private.my_moderation(),
  public.admin_set_content_status(text, text, text, text, text), public.admin_set_contested(text, text, boolean), public.my_moderation()
  from public, anon, authenticated;
grant execute on function
  private.admin_set_content_status(text, text, text, text, text), private.admin_set_contested(text, text, boolean), private.my_moderation(),
  public.admin_set_content_status(text, text, text, text, text), public.admin_set_contested(text, text, boolean), public.my_moderation()
  to authenticated;  -- les deux fonctions admin refusent en interne tout autre compte (42501)

-- Retour arrière. ATTENTION : les contenus masqués redeviendraient publics ; supprimer d'abord ceux qui doivent disparaître.
--   drop function public.admin_set_content_status(text, text, text, text, text), public.admin_set_contested(text, text, boolean), public.my_moderation(),
--     private.admin_set_content_status(text, text, text, text, text), private.admin_set_contested(text, text, boolean), private.my_moderation(),
--     private.purge_moderated(), private.require_moderator();
--   pour chaque table t : drop trigger t_status ; drop policy t_read_anon, t_read_auth, t_delete ; recréer t_read et t_delete
--     comme dans 20261211020000_security_private_schema.sql ; grant insert, update on t to authenticated ;
--   recréer private.public_guard() (même fichier), public_routes_in_bbox et public_routes_by_ids (migrations du 03 et 04/11/2026) ;
--   puis : alter table t drop column status ; drop function private.apply_status() ; drop table private.content_moderation.
