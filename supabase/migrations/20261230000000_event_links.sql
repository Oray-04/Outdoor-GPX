-- Modération, lot 4 : liens d'inscription et premiers événements.
--   * lien : https, nom de domaine en clair ; adresses IP, identifiants et raccourcisseurs connus refusés, même par API directe ;
--   * premier événement d'un compte : en attente jusqu'à l'approbation de l'administrateur ;
--   * événement publié dont le site du lien change : remis en attente.
-- Aucune adresse n'est jamais ouverte par le serveur : seul son texte est contrôlé.
-- À appliquer après moderation_panel, une fois le site compatible en ligne. Retour arrière : fin de fichier.

insert into public.app_limits (key, value, note) values
  ('events_review', 1, 'validation du premier événement d''un compte et des changements de site du lien : 1 = oui, 0 = non')
on conflict (key) do nothing;

-- 1) Forme du lien. Le dernier élément du domaine commence par une lettre : 127.0.0.1, 0x7f.1 ou [::1] sont donc refusés,
--    comme « https://banque.fr@pirate.fr » et « https://banque.fr\pirate.fr ».
alter table public.public_events drop constraint public_events_url_https;
alter table public.public_events add constraint public_events_url_strict check (
  registration_url = ''
  or registration_url ~ '^https://([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9](:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
);

-- 2) Raccourcisseurs refusés, sous-domaines compris. Même liste que src/lib/link-rules.ts. En ajouter un sans redéployer :
--      insert into private.link_shorteners (host) values ('exemple.co');
create table private.link_shorteners (host text primary key check (host = lower(host) and host ~ '^[a-z0-9.-]+\.[a-z]+$'));
alter table private.link_shorteners enable row level security;
revoke all on private.link_shorteners from public, anon, authenticated;
insert into private.link_shorteners (host) values
  ('adf.ly'), ('bit.do'), ('bit.ly'), ('bitly.com'), ('bl.ink'), ('buff.ly'), ('clck.ru'), ('cutt.ly'), ('dlvr.it'), ('fb.me'),
  ('goo.gl'), ('ift.tt'), ('is.gd'), ('kutt.it'), ('lc.cx'), ('lnkd.in'), ('mcaf.ee'), ('ouo.io'), ('ow.ly'), ('qrco.de'),
  ('rb.gy'), ('rebrand.ly'), ('s.id'), ('short.io'), ('shorte.st'), ('shorturl.at'), ('shorturl.com'), ('soo.gd'), ('t.co'), ('t.ly'),
  ('tiny.cc'), ('tiny.one'), ('tinyurl.com'), ('trib.al'), ('u.to'), ('urlz.fr'), ('v.gd'), ('vk.cc'), ('vu.fr'), ('x.co');

create function private.link_host(url text) returns text
language sql immutable set search_path = '' as $$ select regexp_replace(lower(substring(url from '^https://([^/?#:]+)')), '^www\.', '') $$;

-- 3) Comptes dont les événements paraissent directement : un événement approuvé, et aucune sanction de contenu depuis ──
create table private.trusted_publishers (
  user_id uuid primary key references auth.users (id) on delete cascade,
  since   timestamptz not null default now()
);
alter table private.trusted_publishers enable row level security;
revoke all on private.trusted_publishers from public, anon, authenticated;
insert into private.trusted_publishers (user_id) select distinct owner_id from public.public_events where status = 'published' on conflict do nothing;

alter table private.content_moderation add column link_host text;  -- site du lien au moment de l'approbation

create function private.on_decision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'published' and new.kind = 'event' then
    new.link_host := (select private.link_host(e.registration_url) from public.public_events e where e.id = new.content_id);
    insert into private.trusted_publishers (user_id) values (new.owner_id) on conflict do nothing;
  elsif new.status in ('hidden', 'removed') then
    delete from private.trusted_publishers where user_id = new.owner_id;
  end if;
  return new;
end $$;
create trigger content_moderation_trust before insert or update of status on private.content_moderation for each row execute function private.on_decision();

-- signalement fondé (traité, pour un lien frauduleux ou un contenu inapproprié) : le prochain événement repasse par la validation
create function private.on_report_handled() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.state = 'traite' and old.state <> 'traite' and new.reason in ('lien_frauduleux', 'contenu_inapproprie') then
    delete from private.trusted_publishers t where t.user_id in (
      select owner_id from public.public_routes where new.kind = 'route' and id = new.content_id
      union all select owner_id from public.public_events where new.kind = 'event' and id = new.content_id
      union all select owner_id from public.public_collections where new.kind = 'collection' and id = new.content_id);
  end if;
  return null;
end $$;
create trigger content_reports_trust after update of state on public.content_reports for each row execute function private.on_report_handled();

-- 4) Statut calculé à chaque écriture (remplace la version du lot 1) ──────────
create or replace function private.apply_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare k text := case TG_TABLE_NAME when 'public_routes' then 'route' when 'public_events' then 'event' else 'collection' end; st text; approved text; h text; why text;
begin
  -- changer l'identifiant détacherait le contenu de sa décision
  if TG_OP = 'UPDATE' and new.id is distinct from old.id then
    raise exception 'L''identifiant d''un contenu publié ne change pas' using errcode = '42501';
  end if;
  select m.status, m.link_host into st, approved from private.content_moderation m where m.kind = k and m.content_id = new.id;
  if TG_OP = 'INSERT' and st = 'removed' then
    raise sqlstate 'PT403' using message = 'MODERATION : ce contenu a été retiré et ne peut pas être republié.';
  end if;

  if k = 'event' and current_setting('crete.moderation', true) is distinct from '1' then
    h := private.link_host(new.registration_url);
    if h is not null and exists (select 1 from private.link_shorteners s where h = s.host or right(h, char_length(s.host) + 1) = '.' || s.host) then
      raise sqlstate 'PT422' using message = 'LIEN : les adresses raccourcies ne sont pas acceptées, indiquez l''adresse complète du site d''inscription.';
    end if;
    if private.app_limit('events_review') = 1 and not exists (select 1 from public.profiles p where p.id = new.owner_id and p.is_admin) then
      if TG_OP = 'UPDATE' then
        if coalesce(st, 'published') = 'published' and h is not null and h is distinct from private.link_host(old.registration_url) then why := 'Le site du lien d''inscription a changé : une nouvelle validation est nécessaire.'; end if;
      -- « envoi ou mise à jour » d'un événement existant : c'est la branche UPDATE qui décide
      elsif not exists (select 1 from public.public_events e where e.id = new.id) then
        if st is null and not exists (select 1 from private.trusted_publishers t where t.user_id = new.owner_id) then why := 'Premier événement de ce compte : il est validé avant publication.';
        elsif st = 'published' and h is not null and h is distinct from approved then why := 'Le site du lien d''inscription a changé : une nouvelle validation est nécessaire.'; end if;
      end if;
    end if;
    if why is not null then
      insert into private.content_moderation as m (kind, content_id, owner_id, status, message) values (k, new.id, new.owner_id, 'pending', why)
        on conflict (kind, content_id) do update set status = 'pending', reason = null, message = excluded.message, decided_by = null, decided_at = now();
      st := 'pending';
    end if;
  end if;
  new.status := coalesce(st, 'published');
  return new;
end $$;

-- 5) Compteur des contenus à valider ──────────────────────────────────────────
create function private.admin_pending_count() returns bigint
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_moderator();
  return (select count(*) from public.public_routes where status = 'pending') + (select count(*) from public.public_events where status = 'pending') + (select count(*) from public.public_collections where status = 'pending');
end $$;
create function public.admin_pending_count() returns bigint language sql stable security invoker set search_path = '' as $$ select private.admin_pending_count() $$;

revoke all on function private.link_host(text), private.on_decision(), private.on_report_handled(), private.apply_status(), private.admin_pending_count(), public.admin_pending_count() from public, anon, authenticated;
grant execute on function private.admin_pending_count(), public.admin_pending_count() to authenticated;  -- refuse en interne tout autre compte (42501)

-- Retour arrière :
--   recréer private.apply_status (20261227000000) ; drop trigger content_moderation_trust on private.content_moderation ; drop trigger content_reports_trust on public.content_reports ;
--   drop function public.admin_pending_count(), private.admin_pending_count(), private.on_decision(), private.on_report_handled() ;
--   alter table private.content_moderation drop column link_host ; drop table private.trusted_publishers, private.link_shorteners ;
--   alter table public.public_events drop constraint public_events_url_strict ; recréer public_events_url_https (20261215010000) ;
--   drop function private.link_host(text) ; delete from public.app_limits where key = 'events_review' ;
--   les événements en attente le restent : les approuver d'abord dans /admin.
