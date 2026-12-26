-- Modération, lot 3 : panel de l'administrateur.
--   * journal en AJOUT SEUL de chaque action (date, cible, action, motif) ;
--   * liste de tous les contenus et de leur statut, recherche d'un compte, présentation d'un profil vidée ;
--   * double authentification PRÊTE mais NON exigée : réglage « moderation_require_mfa » à 0.
-- Chaque fonction contrôle l'administrateur dans la base, à chaque appel (private.require_moderator).
-- À appliquer après content_status et content_reports. Retour arrière : fin de fichier.

insert into public.app_limits (key, value, note) values
  ('moderation_require_mfa', 0, 'modérer : 1 = code de double authentification exigé, 0 = mot de passe seul')
on conflict (key) do nothing;

-- 1) Journal ──────────────────────────────────────────────────────────────────
create table private.moderation_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default now(),
  actor_id   uuid references auth.users (id) on delete set null,   -- qui a agi (null : tâche automatique ou compte supprimé)
  action     text not null check (action in ('approuver', 'rejeter', 'masquer', 'retirer', 'retablir', 'mettre_en_attente',
               'contestation_ouverte', 'contestation_close', 'suppression_definitive',
               'signalement_traite', 'signalement_rejete', 'signalement_rouvert', 'presentation_videe')),
  kind       text not null check (kind in ('route', 'event', 'collection', 'account')),
  content_id text,                                                 -- null pour un compte : seul subject_id le désigne
  subject_id uuid references auth.users (id) on delete set null,   -- compte concerné ; effacé avec le compte
  reason     text,
  message    text not null default ''
);
create index moderation_log_at on private.moderation_log (at);
create index moderation_log_actor on private.moderation_log (actor_id);
create index moderation_log_subject on private.moderation_log (subject_id);
alter table private.moderation_log enable row level security;
revoke all on private.moderation_log from public, anon, authenticated;

-- Ajout seul, imposé par la base même au code qui a tous les droits. Deux exceptions, et deux seulement :
-- l'identité retirée quand un compte est supprimé, et l'effacement des lignes arrivées au bout de leur conservation.
create function private.moderation_log_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if TG_OP = 'UPDATE' and (to_jsonb(new) - 'actor_id' - 'subject_id') = (to_jsonb(old) - 'actor_id' - 'subject_id')
     and (new.actor_id is null or new.actor_id = old.actor_id) and (new.subject_id is null or new.subject_id = old.subject_id) then
    if new.subject_id is null and old.subject_id is not null then new.message := ''; end if;  -- la phrase libre peut nommer la personne
    return new;
  end if;
  if TG_OP = 'DELETE' and old.at < now() - make_interval(months => private.app_limit('moderation_keep_months')::int) then return old; end if;
  raise exception 'Le journal de modération est en ajout seul' using errcode = '42501';
end $$;
create trigger moderation_log_guard before update or delete on private.moderation_log for each row execute function private.moderation_log_guard();
create trigger moderation_log_no_truncate before truncate on private.moderation_log for each statement execute function private.moderation_log_guard();

create function private.log_moderation(p_action text, p_kind text, p_id text, p_subject uuid, p_reason text, p_message text) returns void
language sql security definer set search_path = '' as $$
  insert into private.moderation_log (actor_id, action, kind, content_id, subject_id, reason, message)
  values (auth.uid(), p_action, p_kind, p_id, p_subject, p_reason, coalesce(p_message, ''))
$$;

-- 2) Contrôle unique : administrateur, et code de double authentification SI le réglage l'exige ──
create or replace function private.require_moderator() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Réservé à l''administrateur' using errcode = '42501'; end if;
  if coalesce(private.app_limit('moderation_require_mfa'), 0) = 1 and coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' then
    raise exception 'Code de double authentification requis : saisissez-le dans l''onglet « Sécurité »' using errcode = '42501';
  end if;
end $$;
-- lisible par l'administrateur même sans code, pour que l'écran « Sécurité » lui dise quoi faire
create function private.admin_mfa_required() returns boolean
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_admin() then raise exception 'Réservé à l''administrateur' using errcode = '42501'; end if;
  return coalesce(private.app_limit('moderation_require_mfa'), 0) = 1;
end $$;

-- 3) Actions des lots 1 et 2, désormais inscrites au journal (même transaction : pas d'action sans trace) ──
create or replace function private.admin_set_content_status(p_kind text, p_id text, p_status text, p_reason text, p_message text) returns void
language plpgsql security definer set search_path = '' as $$
declare t text; own uuid; prev_own uuid; prev text; msg text := btrim(coalesce(p_message, ''));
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
  select m.status, coalesce(own, m.owner_id) into prev, prev_own from private.content_moderation m where m.kind = p_kind and m.content_id = p_id for update;
  own := coalesce(own, prev_own);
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

  perform private.log_moderation(case p_status when 'hidden' then 'masquer' when 'pending' then 'mettre_en_attente'
      when 'removed' then case when prev = 'pending' then 'rejeter' else 'retirer' end
      else case when prev in ('hidden', 'removed') then 'retablir' else 'approuver' end end, p_kind, p_id, own, p_reason, msg);
  -- le contenu n'est plus visible : les signalements en attente à son sujet sont traités du même geste
  if p_status in ('hidden', 'removed') then
    with done as (update public.content_reports r set state = 'traite', handled_at = now(), handled_by = auth.uid()
      where r.kind = p_kind and r.content_id = p_id and r.state = 'nouveau' returning r.reason)
    insert into private.moderation_log (actor_id, action, kind, content_id, reason) select auth.uid(), 'signalement_traite', p_kind, p_id, d.reason from done d;
  end if;
end $$;

create or replace function private.admin_set_contested(p_kind text, p_id text, p_contested boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare own uuid;
begin
  perform private.require_moderator();
  if p_contested is null then raise exception 'Choix manquant' using errcode = '22023'; end if;
  update private.content_moderation m set
    purge_at = case when not p_contested and m.contested_at is not null then m.purge_at + (now() - m.contested_at) else m.purge_at end,
    contested_at = case when p_contested then coalesce(m.contested_at, now()) end
  where m.kind = p_kind and m.content_id = p_id and m.status in ('hidden', 'removed') and m.purged_at is null
  returning m.owner_id into own;
  if not found then raise exception 'Aucun contenu masqué ou retiré à cette adresse' using errcode = 'P0002'; end if;
  perform private.log_moderation(case when p_contested then 'contestation_ouverte' else 'contestation_close' end, p_kind, p_id, own, null, '');
end $$;

create or replace function private.admin_set_report_state(p_id bigint, p_state text) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  perform private.require_moderator();
  if p_state is null or p_state not in ('nouveau', 'traite', 'rejete') then raise exception 'État inconnu' using errcode = '22023'; end if;
  update public.content_reports c set state = p_state,
    handled_at = case when p_state <> 'nouveau' then now() end, handled_by = case when p_state <> 'nouveau' then auth.uid() end
  where c.id = p_id returning c.kind, c.content_id, c.reason into r;
  if not found then raise exception 'Signalement introuvable' using errcode = 'P0002'; end if;
  -- ni l'auteur du signalement ni son message ne sont recopiés dans le journal
  perform private.log_moderation(case p_state when 'traite' then 'signalement_traite' when 'rejete' then 'signalement_rejete' else 'signalement_rouvert' end, r.kind, r.content_id, null, r.reason, '');
end $$;

create or replace function private.purge_moderated() returns integer
language plpgsql security definer set search_path = '' as $$
declare n int; total int := 0; keep interval := make_interval(months => private.app_limit('moderation_keep_months')::int); r record;
begin
  for r in select * from (values ('route', 'public_routes'), ('event', 'public_events'), ('collection', 'public_collections')) v(k, t) loop
    execute format('delete from public.%I c using private.content_moderation m where m.kind = $1 and m.content_id = c.id
      and m.status in (''hidden'', ''removed'') and m.contested_at is null and m.purge_at <= now()', r.t) using r.k;
    get diagnostics n = row_count; total := total + n;
  end loop;
  with done as (update private.content_moderation set status = 'removed', purged_at = now()
    where status in ('hidden', 'removed') and contested_at is null and purge_at <= now() and purged_at is null returning kind, content_id, owner_id, reason)
  insert into private.moderation_log (action, kind, content_id, subject_id, reason) select 'suppression_definitive', d.kind, d.content_id, d.owner_id, d.reason from done d;
  delete from private.content_moderation where purged_at < now() - keep or (status = 'published' and decided_at < now() - keep);
  return total;
end $$;

-- 4) Présentation d'un profil vidée (le compte n'est jamais renommé) ──────────
create table private.profile_moderation (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  bio_hash   bytea not null,   -- empreinte du texte retiré : il ne peut pas être remis tel quel
  reason     text not null check (reason in ('lien_frauduleux', 'contenu_inapproprie', 'donnees_personnelles', 'droits_tiers', 'information_trompeuse', 'autre')),
  message    text not null check (char_length(btrim(message)) between 10 and 500),
  decided_at timestamptz not null default now()
);
alter table private.profile_moderation enable row level security;
revoke all on private.profile_moderation from public, anon, authenticated;

create function private.keep_bio_cleared() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.bio <> '' and exists (select 1 from private.profile_moderation m where m.user_id = new.id and m.bio_hash = sha256(convert_to(lower(btrim(new.bio)), 'UTF8'))) then new.bio := ''; end if;
  return new;
end $$;
create trigger profiles_keep_bio_cleared before update of bio on public.profiles for each row execute function private.keep_bio_cleared();

create function private.admin_clear_bio(p_user uuid, p_reason text, p_message text) returns void
language plpgsql security definer set search_path = '' as $$
declare b text; msg text := btrim(coalesce(p_message, ''));
begin
  perform private.require_moderator();
  if p_reason is null or p_reason not in ('lien_frauduleux', 'contenu_inapproprie', 'donnees_personnelles', 'droits_tiers', 'information_trompeuse', 'autre') or char_length(msg) not between 10 and 500 then
    raise exception 'Un motif et une phrase d''explication (10 à 500 caractères) sont obligatoires' using errcode = '22023';
  end if;
  select p.bio into b from public.profiles p where p.id = p_user for update;
  if not found then raise exception 'Compte introuvable' using errcode = 'P0002'; end if;
  if b = '' then raise exception 'La présentation est déjà vide' using errcode = '22023'; end if;
  insert into private.profile_moderation (user_id, bio_hash, reason, message) values (p_user, sha256(convert_to(lower(btrim(b)), 'UTF8')), p_reason, msg)
    on conflict (user_id) do update set bio_hash = excluded.bio_hash, reason = excluded.reason, message = excluded.message, decided_at = now();
  update public.profiles set bio = '' where id = p_user;
  perform private.log_moderation('presentation_videe', 'account', null, p_user, p_reason, msg);
end $$;

-- Ce que lit la personne concernée : la décision sur SA présentation (jamais qui a décidé)
create function private.my_profile_notice() returns table (reason text, message text, decided_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select m.reason, m.message, m.decided_at from private.profile_moderation m where m.user_id = auth.uid()
$$;

-- 5) Lectures de l'administrateur ─────────────────────────────────────────────
-- Tous les contenus, y compris ceux que l'auteur a supprimés mais dont la décision court encore (pour pouvoir la lever).
create function private.admin_contents(p_status text, p_query text, p_owner uuid)
returns table (kind text, content_id text, name text, owner_id uuid, owner text, status text, updated_at timestamptz, reason text, message text, decided_at timestamptz, purge_at timestamptz, contested boolean, purged boolean, reports bigint)
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(btrim(coalesce(p_query, '')));
begin
  perform private.require_moderator();
  return query
    with c as (
      select 'route'::text k, r.id, r.name n, r.owner_id o, r.status s, r.updated_at u from public.public_routes r
      union all select 'event', e.id, e.name, e.owner_id, e.status, e.updated_at from public.public_events e
      union all select 'collection', l.id, l.title, l.owner_id, l.status, l.updated_at from public.public_collections l)
    select coalesce(c.k, m.kind), coalesce(c.id, m.content_id), c.n, coalesce(c.o, m.owner_id), coalesce(p.username, left(p.id::text, 8)), coalesce(c.s, m.status),
           coalesce(c.u, m.decided_at), m.reason, coalesce(m.message, ''), m.decided_at, m.purge_at, m.contested_at is not null, m.purged_at is not null,
           (select count(*) from public.content_reports x where x.kind = coalesce(c.k, m.kind) and x.content_id = coalesce(c.id, m.content_id) and x.state = 'nouveau')
    from c full join private.content_moderation m on m.kind = c.k and m.content_id = c.id
    left join public.profiles p on p.id = coalesce(c.o, m.owner_id)
    where (c.id is not null or m.status <> 'published')
      and (p_status is null or coalesce(c.s, m.status) = p_status)
      and (p_owner is null or coalesce(c.o, m.owner_id) = p_owner)
      and (q = '' or position(q in lower(coalesce(c.n, ''))) > 0 or lower(coalesce(c.id, m.content_id)) = q)
    order by (coalesce(c.s, m.status) = 'pending') desc, coalesce(c.u, m.decided_at) desc limit 100;
end $$;

-- Recherche d'un compte : identifiant, repère court (8 premiers caractères) ou adresse e-mail EXACTE.
-- Ni l'adresse, ni le prénom, ni le nom ne sont renvoyés ou parcourus : ils ne servent pas à modérer.
create function private.admin_members(p_query text)
returns table (id uuid, username text, display_name text, bio text, created_at timestamptz, is_admin boolean, published bigint, moderated bigint, reports_received bigint, reports_rejected bigint)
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
      (select count(*) from public.content_reports r where r.reporter_id = p.id and r.state = 'rejete')
    from public.profiles p join auth.users u on u.id = p.id
    where position(q in coalesce(p.username, '')) > 0 or position(q in lower(p.display_name)) > 0 or lower(u.email) = q
       or (char_length(q) >= 8 and left(p.id::text, char_length(q)) = q)
    order by p.created_at desc limit 20;
end $$;

create function private.admin_log(p_before bigint)
returns table (id bigint, at timestamptz, actor text, action text, kind text, content_id text, content_name text, subject text, reason text, message text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_moderator();
  return query
    select l.id, l.at, coalesce(a.username, left(l.actor_id::text, 8)), l.action, l.kind, l.content_id, coalesce(pr.name, pe.name, pc.title),
           coalesce(s.username, left(l.subject_id::text, 8)), l.reason, l.message
    from private.moderation_log l
    left join public.profiles a on a.id = l.actor_id left join public.profiles s on s.id = l.subject_id
    left join public.public_routes pr on l.kind = 'route' and pr.id = l.content_id
    left join public.public_events pe on l.kind = 'event' and pe.id = l.content_id
    left join public.public_collections pc on l.kind = 'collection' and pc.id = l.content_id
    where p_before is null or l.id < p_before order by l.id desc limit 50;
end $$;

-- 6) Conservation : même tâche quotidienne que les deux autres purges (migration séparée, rien n'est planifié ici) ──
create function private.purge_moderation_log() returns integer
language plpgsql security definer set search_path = '' as $$
declare n int; keep interval := make_interval(months => private.app_limit('moderation_keep_months')::int);
begin
  delete from private.profile_moderation where decided_at < now() - keep;
  delete from private.moderation_log where at < now() - keep;
  get diagnostics n = row_count; return n;
end $$;

-- 7) Points d'entrée et droits ────────────────────────────────────────────────
create function public.admin_mfa_required() returns boolean language sql stable security invoker set search_path = '' as $$ select private.admin_mfa_required() $$;
create function public.admin_clear_bio(p_user uuid, p_reason text, p_message text) returns void language sql security invoker set search_path = '' as $$ select private.admin_clear_bio(p_user, p_reason, p_message) $$;
create function public.my_profile_notice() returns table (reason text, message text, decided_at timestamptz) language sql stable security invoker set search_path = '' as $$ select * from private.my_profile_notice() $$;
create function public.admin_contents(p_status text default null, p_query text default '', p_owner uuid default null)
returns table (kind text, content_id text, name text, owner_id uuid, owner text, status text, updated_at timestamptz, reason text, message text, decided_at timestamptz, purge_at timestamptz, contested boolean, purged boolean, reports bigint)
language sql stable security invoker set search_path = '' as $$ select * from private.admin_contents(p_status, p_query, p_owner) $$;
create function public.admin_members(p_query text)
returns table (id uuid, username text, display_name text, bio text, created_at timestamptz, is_admin boolean, published bigint, moderated bigint, reports_received bigint, reports_rejected bigint)
language sql stable security invoker set search_path = '' as $$ select * from private.admin_members(p_query) $$;
create function public.admin_log(p_before bigint default null)
returns table (id bigint, at timestamptz, actor text, action text, kind text, content_id text, content_name text, subject text, reason text, message text)
language sql stable security invoker set search_path = '' as $$ select * from private.admin_log(p_before) $$;

revoke all on function private.moderation_log_guard(), private.log_moderation(text, text, text, uuid, text, text), private.keep_bio_cleared(), private.purge_moderation_log(),
  private.admin_mfa_required(), private.admin_clear_bio(uuid, text, text), private.my_profile_notice(), private.admin_contents(text, text, uuid), private.admin_members(text), private.admin_log(bigint),
  public.admin_mfa_required(), public.admin_clear_bio(uuid, text, text), public.my_profile_notice(), public.admin_contents(text, text, uuid), public.admin_members(text), public.admin_log(bigint)
  from public, anon, authenticated;
grant execute on function
  private.admin_mfa_required(), private.admin_clear_bio(uuid, text, text), private.my_profile_notice(), private.admin_contents(text, text, uuid), private.admin_members(text), private.admin_log(bigint),
  public.admin_mfa_required(), public.admin_clear_bio(uuid, text, text), public.my_profile_notice(), public.admin_contents(text, text, uuid), public.admin_members(text), public.admin_log(bigint)
  to authenticated;  -- les fonctions admin refusent en interne tout autre compte (42501)

-- Double authentification, LE JOUR VENU et après test sur le compte administrateur (docs/securite.md) :
--   exiger le code (sans effet si aucun administrateur n'a d'appareil validé, pour ne pas s'enfermer dehors) :
--     update public.app_limits set value = 1 where key = 'moderation_require_mfa' and exists (
--       select 1 from auth.mfa_factors f join public.profiles p on p.id = f.user_id where p.is_admin and f.status = 'verified');
--   ne plus l'exiger (téléphone perdu) :
--     update public.app_limits set value = 0 where key = 'moderation_require_mfa';
--
-- Retour arrière :
--   recréer private.require_moderator, admin_set_content_status, admin_set_contested, purge_moderated (20261227000000) et admin_set_report_state (20261228000000) ;
--   drop trigger profiles_keep_bio_cleared on public.profiles ;
--   drop function public.admin_mfa_required(), public.admin_clear_bio(uuid, text, text), public.my_profile_notice(), public.admin_contents(text, text, uuid), public.admin_members(text), public.admin_log(bigint),
--     private.admin_mfa_required(), private.admin_clear_bio(uuid, text, text), private.my_profile_notice(), private.admin_contents(text, text, uuid), private.admin_members(text), private.admin_log(bigint),
--     private.purge_moderation_log(), private.keep_bio_cleared(), private.log_moderation(text, text, text, uuid, text, text) ;
--   drop table private.profile_moderation, private.moderation_log ; drop function private.moderation_log_guard() ;
--   delete from public.app_limits where key = 'moderation_require_mfa';
