-- Modération, lot 2 : signalements des contenus publiés, par les comptes connectés.
-- Un compte signale (une fois par contenu), voit les siens et leur état ; seul l'administrateur lit l'ensemble et change l'état.
-- Aucune écriture directe : tout passe par des fonctions qui contrôlent l'appelant. À appliquer après content_status.
-- Retour arrière : fin de fichier.

insert into public.app_limits (key, value, note) values
  ('reports_per_hour',    5, 'signalements par compte et par heure'),
  ('reports_keep_months', 6, 'mois de conservation d''un signalement une fois traité ou rejeté')
on conflict (key) do nothing;

create table public.content_reports (
  id          bigint generated always as identity primary key,
  reporter_id uuid references auth.users (id) on delete set null,  -- compte supprimé : signalement anonymisé
  kind        text not null check (kind in ('route', 'event', 'collection')),
  content_id  text not null check (char_length(content_id) between 3 and 80),
  reason      text not null check (reason in ('lien_frauduleux', 'contenu_inapproprie', 'erreur', 'autre')),
  message     text not null default '' check (char_length(message) <= 500),
  state       text not null default 'nouveau' check (state in ('nouveau', 'traite', 'rejete')),
  created_at  timestamptz not null default now(),
  handled_at  timestamptz,
  handled_by  uuid references auth.users (id) on delete set null,
  unique (reporter_id, kind, content_id)
);
create index content_reports_state on public.content_reports (state, created_at desc);
create index content_reports_content on public.content_reports (kind, content_id);
create index content_reports_handled_by on public.content_reports (handled_by);
alter table public.content_reports enable row level security;
revoke all on public.content_reports from public, anon, authenticated;
-- lecture seule, de ses propres signalements, sans l'identité de la personne qui les a traités
grant select (id, kind, content_id, reason, message, state, created_at, handled_at) on public.content_reports to authenticated;
create policy content_reports_read_own on public.content_reports for select to authenticated using (reporter_id = (select auth.uid()));

-- Signaler ────────────────────────────────────────────────────────────────────
create function private.report_content(p_kind text, p_id text, p_reason text, p_message text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); own uuid; t text; msg text := btrim(coalesce(p_message, ''));
begin
  if uid is null then raise exception 'Connectez-vous pour signaler un contenu' using errcode = '28000'; end if;
  t := case p_kind when 'route' then 'public_routes' when 'event' then 'public_events' when 'collection' then 'public_collections' end;
  if t is null or p_reason is null or p_reason not in ('lien_frauduleux', 'contenu_inapproprie', 'erreur', 'autre') then
    raise exception 'Type de contenu ou motif inconnu' using errcode = '22023';
  end if;
  if char_length(msg) > 500 then raise exception 'Message trop long (500 caractères au plus)' using errcode = '22023'; end if;
  perform private.guard_write(1, true);  -- mêmes garde-fous que les autres écritures (débit, blocage, base pleine)
  -- un signalement à la fois par compte, sinon des envois simultanés dépasseraient le quota
  perform pg_advisory_xact_lock(hashtext('crete.report'), hashtext(uid::text));
  execute format('select owner_id from public.%I where id = $1 and status = ''published''', t) into own using p_id;
  if own is null then raise exception 'Contenu introuvable' using errcode = 'P0002'; end if;
  if own = uid then raise exception 'Vous ne pouvez pas signaler votre propre contenu' using errcode = '22023'; end if;
  if exists (select 1 from public.content_reports r where r.reporter_id = uid and r.kind = p_kind and r.content_id = p_id) then
    raise sqlstate 'PT409' using message = 'Vous avez déjà signalé ce contenu';
  end if;
  if (select count(*) from public.content_reports r where r.reporter_id = uid and r.created_at > now() - interval '1 hour') >= private.app_limit('reports_per_hour') then
    raise sqlstate 'PT429' using message = 'Trop de signalements en peu de temps : réessayez dans une heure';
  end if;
  insert into public.content_reports (reporter_id, kind, content_id, reason, message) values (uid, p_kind, p_id, p_reason, msg);
end $$;

-- Administrateur ──────────────────────────────────────────────────────────────
create function private.admin_reports() returns table (id bigint, kind text, content_id text, content_name text, content_status text, reason text, message text, state text, created_at timestamptz, handled_at timestamptz, reporter text, same_content bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_moderator();
  return query
    select r.id, r.kind, r.content_id, coalesce(pr.name, pe.name, pc.title), coalesce(pr.status, pe.status, pc.status),
           r.reason, r.message, r.state, r.created_at, r.handled_at,
           left(r.reporter_id::text, 8),  -- repère court : reconnaître un compte qui abuse, sans afficher son identité
           (select count(*) from public.content_reports o where o.kind = r.kind and o.content_id = r.content_id and o.state = 'nouveau')
    from public.content_reports r
    left join public.public_routes pr on r.kind = 'route' and pr.id = r.content_id
    left join public.public_events pe on r.kind = 'event' and pe.id = r.content_id
    left join public.public_collections pc on r.kind = 'collection' and pc.id = r.content_id
    order by (r.state = 'nouveau') desc, r.created_at desc limit 200;
end $$;

create function private.admin_report_count() returns bigint
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_moderator();
  return (select count(*) from public.content_reports r where r.state = 'nouveau');
end $$;

create function private.admin_set_report_state(p_id bigint, p_state text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_moderator();
  if p_state is null or p_state not in ('nouveau', 'traite', 'rejete') then raise exception 'État inconnu' using errcode = '22023'; end if;
  update public.content_reports set state = p_state,
    handled_at = case when p_state <> 'nouveau' then now() end, handled_by = case when p_state <> 'nouveau' then auth.uid() end
  where id = p_id;
  if not found then raise exception 'Signalement introuvable' using errcode = 'P0002'; end if;
end $$;

-- Conservation : lancée par la même tâche quotidienne que purge_moderated (migration séparée, rien n'est planifié ici).
create function private.purge_reports() returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  delete from public.content_reports where state <> 'nouveau' and handled_at < now() - make_interval(months => private.app_limit('reports_keep_months')::int);
  get diagnostics n = row_count; return n;
end $$;

-- Points d'entrée et droits ───────────────────────────────────────────────────
create function public.report_content(p_kind text, p_id text, p_reason text, p_message text default '') returns void
language sql security invoker set search_path = '' as $$ select private.report_content(p_kind, p_id, p_reason, p_message) $$;
create function public.admin_reports() returns table (id bigint, kind text, content_id text, content_name text, content_status text, reason text, message text, state text, created_at timestamptz, handled_at timestamptz, reporter text, same_content bigint)
language sql stable security invoker set search_path = '' as $$ select * from private.admin_reports() $$;
create function public.admin_report_count() returns bigint
language sql stable security invoker set search_path = '' as $$ select private.admin_report_count() $$;
create function public.admin_set_report_state(p_id bigint, p_state text) returns void
language sql security invoker set search_path = '' as $$ select private.admin_set_report_state(p_id, p_state) $$;

revoke all on function private.purge_reports(),
  private.report_content(text, text, text, text), private.admin_reports(), private.admin_report_count(), private.admin_set_report_state(bigint, text),
  public.report_content(text, text, text, text), public.admin_reports(), public.admin_report_count(), public.admin_set_report_state(bigint, text)
  from public, anon, authenticated;
grant execute on function
  private.report_content(text, text, text, text), private.admin_reports(), private.admin_report_count(), private.admin_set_report_state(bigint, text),
  public.report_content(text, text, text, text), public.admin_reports(), public.admin_report_count(), public.admin_set_report_state(bigint, text)
  to authenticated;  -- les fonctions admin refusent en interne tout autre compte (42501)

-- Retour arrière :
--   drop function public.report_content(text, text, text, text), public.admin_reports(), public.admin_report_count(), public.admin_set_report_state(bigint, text),
--     private.report_content(text, text, text, text), private.admin_reports(), private.admin_report_count(), private.admin_set_report_state(bigint, text), private.purge_reports();
--   drop table public.content_reports;
--   delete from public.app_limits where key in ('reports_per_hour', 'reports_keep_months');
