-- Modération, lot 1 : statuts. Rôles réels (anon, authenticated), jamais service_role.
reset role;
insert into auth.users (id, email) values ('a0000000-0000-0000-0000-00000000000a', 'auteur@test.fr'), ('b0000000-0000-0000-0000-00000000000b', 'lecteur@test.fr'), ('c0000000-0000-0000-0000-00000000000c', 'moderateur@test.fr');
update public.profiles set is_admin = true where id = 'c0000000-0000-0000-0000-00000000000c';
update public.app_limits set value = 1 where key = 'public_read';
update public.app_limits set value = 500 where key = 'db_mb_quota'; update public.app_limits set value = 80 where key = 'db_pct_degrade'; update public.app_limits set value = 95 where key = 'db_pct_readonly';
update public.app_limits set value = 100000 where key in ('writes_stmts_per_min', 'writes_rows_per_10min');
delete from public.rate_blocks;
create function public.t_as(who text) returns void language sql as $$ select set_config('request.jwt.claim.sub', case who when 'auteur' then 'a0000000-0000-0000-0000-00000000000a' when 'lecteur' then 'b0000000-0000-0000-0000-00000000000b' when 'admin' then 'c0000000-0000-0000-0000-00000000000c' else '' end, false) $$;
-- envoi tel que le fait le site (upsert)
create function public.t_pub(i text, n text) returns text language sql as $$ select public.t_try(format($q$insert into public.public_routes (id, owner_id, name, sport, distance_m, geom) values (%L, auth.uid(), %L, 'trail', 1, 'SRID=4326;LINESTRING Z (6 45 0, 6.1 45.1 1)') on conflict (id) do update set id = excluded.id, owner_id = excluded.owner_id, name = excluded.name, sport = excluded.sport, distance_m = excluded.distance_m, geom = excluded.geom$q$, i, n)) $$;
create function public.t_count(i text) returns text language sql as $$ select public.t_scalar(format('select (select count(*) from public.public_routes where id = %1$L) || ''/'' || (select count(*) from public.public_routes_by_ids(array[%1$L])) || ''/'' || (select count(*) from public.public_routes_in_bbox(5, 44, 7, 46) where id = %1$L) || ''/'' || (select count(*) from public.public_route_geojson(%1$L))', i)) $$;
grant execute on function public.t_as(text), public.t_pub(text, text), public.t_count(text) to anon, authenticated;

select chk('règles : une seule règle de lecture par rôle et par table publique, aucune en « true »', not exists (
  select 1 from pg_policies p cross join lateral unnest(p.roles) r where p.schemaname = 'public' and p.tablename in ('public_routes', 'public_events', 'public_collections') and p.permissive = 'PERMISSIVE'
  group by p.tablename, p.cmd, r having count(*) > 1) and not exists (select 1 from pg_policies where schemaname = 'public' and (qual = 'true' or with_check = 'true')) and not exists (
  select 1 from pg_policies where schemaname = 'public' and tablename in ('public_routes', 'public_events', 'public_collections') and permissive = 'PERMISSIVE' and cmd in ('SELECT', 'DELETE') and qual not like '%status%'));
select chk('droits : fonctions definer de la modération avec search_path vide', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.prosecdef and not coalesce(p.proconfig @> array['search_path=""'], false)));

set role authenticated; select public.t_as('auteur') \g /dev/null
select chk('auteur : publie', public.t_pub('mod-1', 'Un') = 'ok' and public.t_pub('mod-2', 'Deux') = 'ok');
select chk('auteur : publie événement et collection', public.t_try($$insert into public.public_events (id, owner_id, name, date) values ('mod-ev', auth.uid(), 'Trail', '2027-06-01')$$) = 'ok' and public.t_try($$insert into public.public_collections (id, owner_id, title) values ('mod-col', auth.uid(), 'Col')$$) = 'ok');
select chk('auteur : ne choisit pas le statut (création, modification, upsert)',
  public.t_try($$insert into public.public_routes (id, owner_id, name, sport, distance_m, geom, status) values ('mod-x', auth.uid(), 'x', 'trail', 1, 'SRID=4326;LINESTRING Z (6 45 0, 6.1 45.1 1)', 'published')$$) = '42501'
  and public.t_try($$update public.public_routes set status = 'published'$$) = '42501' and public.t_try($$update public.public_events set status = 'published'$$) = '42501' and public.t_try($$update public.public_collections set status = 'published'$$) = '42501');
select chk('auteur : ne change pas l''identifiant', public.t_try($$update public.public_routes set id = 'mod-1b' where id = 'mod-1'$$) = '42501');
select chk('auteur : n''appelle aucune action admin', public.t_try($$select public.admin_set_content_status('route', 'mod-1', 'hidden', 'autre', 'phrase assez longue')$$) = '42501' and public.t_try($$select private.admin_set_content_status('route', 'mod-1', 'hidden', 'autre', 'phrase assez longue')$$) = '42501' and public.t_try($$select public.admin_set_contested('route', 'mod-1', true)$$) = '42501' and public.t_try($$select private.purge_moderated()$$) = '42501');
select chk('auteur : n''atteint pas la table des décisions', public.t_try($$select * from private.content_moderation$$) = '42501' and public.t_try($$delete from private.content_moderation$$) = '42501');
select chk('auteur : ne se donne pas le rôle admin', public.t_try($$update public.profiles set is_admin = true where id = auth.uid()$$) = '42501' and public.is_admin() = false);

select public.t_as('admin') \g /dev/null
select chk('admin : motif et phrase obligatoires', public.t_try($$select public.admin_set_content_status('route', 'mod-1', 'hidden')$$) = '22023' and public.t_try($$select public.admin_set_content_status('route', 'mod-1', 'hidden', 'autre', 'court')$$) = '22023');
select chk('admin : type, statut et contenu vérifiés', public.t_try($$select public.admin_set_content_status('profil', 'mod-1', 'hidden', 'autre', 'phrase assez longue')$$) = '22023' and public.t_try($$select public.admin_set_content_status('route', 'mod-1', 'secret')$$) = '22023' and public.t_try($$select public.admin_set_content_status('route', 'inconnu', 'pending')$$) = 'P0002');
select chk('admin : ne contourne pas la fonction (écriture directe du statut)', public.t_try($$update public.public_routes set status = 'hidden'$$) = '42501');
select chk('admin : masque parcours, événement et collection', public.t_try($$select public.admin_set_content_status('route', 'mod-1', 'hidden', 'trace_inapproprie', 'Le tracé dessine un symbole interdit.'), public.admin_set_content_status('event', 'mod-ev', 'hidden', 'lien_frauduleux', 'Le lien mène à un faux site.'), public.admin_set_content_status('collection', 'mod-col', 'hidden', 'autre', 'Titre à corriger, merci.')$$) = 'ok');
select chk('admin : voit le contenu masqué', (select status from public.public_routes where id = 'mod-1') = 'hidden');

reset role; set role anon; select public.t_as('') \g /dev/null
select chk('visiteur : ne voit pas « hidden » (table et 3 fonctions), voit les autres', public.t_count('mod-1') = '0/0/0/0' and public.t_count('mod-2') = '1/1/1/1');
select chk('visiteur : ne voit ni l''événement ni la collection masqués', (select count(*) from public.public_events where id = 'mod-ev') + (select count(*) from public.public_collections where id = 'mod-col') = 0);
select chk('visiteur : aucune fonction de modération', public.t_try($$select public.my_moderation()$$) = '42501' and public.t_try($$select public.admin_set_content_status('route', 'mod-1', 'published')$$) = '42501');
reset role; set role authenticated; select public.t_as('lecteur') \g /dev/null
select chk('autre compte : ne voit pas « hidden », ni la décision', public.t_count('mod-1') = '0/0/0/0' and (select count(*) from public.my_moderation()) = 0);
select chk('autre compte : ne reprend pas l''identifiant masqué', public.t_pub('mod-1', 'Vol') = '42501');
select public.t_as('auteur') \g /dev/null
select chk('auteur : voit son contenu masqué, mais pas dans les listes publiques', public.t_count('mod-1') = '1/0/0/1');
select chk('auteur : lit statut, motif, phrase et date de suppression', (select status = 'hidden' and reason = 'trace_inapproprie' and message like 'Le tracé%' and purge_at::date = (now() + interval '30 days')::date and not contested from public.my_moderation() where content_id = 'mod-1'));
select chk('auteur : peut corriger un contenu masqué', public.t_pub('mod-1', 'Corrigé') = 'ok');
select chk('auteur : corriger un contenu masqué ne le republie pas', (select status || name from public.public_routes where id = 'mod-1') = 'hiddenCorrigé');
select chk('auteur : peut supprimer un contenu masqué', public.t_rows($$delete from public.public_routes where id = 'mod-1'$$) = 1);
select chk('auteur : le contenu est bien supprimé, puis renvoyé', (select count(*) from public.public_routes where id = 'mod-1') = 0 and public.t_pub('mod-1', 'Retour') = 'ok');
select chk('auteur : supprimer puis republier ne contourne pas', (select status from public.public_routes where id = 'mod-1') = 'hidden');

select public.t_as('admin') \g /dev/null
select chk('admin : restaure', public.t_try($$select public.admin_set_content_status('route', 'mod-1', 'published')$$) = 'ok');
reset role; set role anon; select public.t_as('') \g /dev/null
select chk('visiteur : revoit le contenu restauré', public.t_count('mod-1') = '1/1/1/1');
reset role; set role authenticated; select public.t_as('admin') \g /dev/null
select chk('admin : met en attente puis retire', public.t_try($$select public.admin_set_content_status('route', 'mod-1', 'pending')$$) = 'ok' and public.t_try($$select public.admin_set_content_status('route', 'mod-2', 'removed', 'contenu_inapproprie', 'Contenu injurieux dans la description.')$$) = 'ok');
reset role; set role anon; select public.t_as('') \g /dev/null
select chk('visiteur : ne voit ni « pending » ni « removed »', public.t_count('mod-1') = '0/0/0/0' and public.t_count('mod-2') = '0/0/0/0');
reset role; set role authenticated; select public.t_as('auteur') \g /dev/null
select chk('auteur : voit « pending », pas « removed », mais lit la décision', public.t_count('mod-1') = '1/0/0/1' and public.t_count('mod-2') = '0/0/0/0' and (select count(*) from public.my_moderation() where content_id in ('mod-1', 'mod-2')) = 2);
select chk('auteur : ne republie ni ne supprime un contenu retiré', public.t_pub('mod-2', 'Encore') = 'PT403' and public.t_rows($$delete from public.public_routes where id = 'mod-2'$$) = 0);
select public.t_as('admin') \g /dev/null
select chk('admin : voit le contenu retiré', (select count(*) from public.public_routes where id = 'mod-2') = 1);

-- base pleine ou quota atteint : la modération reste possible
reset role; update public.app_limits set value = 0 where key in ('db_pct_degrade', 'db_pct_readonly');
set role authenticated;
select chk('admin : peut masquer même si la base est pleine', public.t_try($$select public.admin_set_content_status('route', 'mod-1', 'hidden', 'autre', 'Masquage base pleine.')$$) = 'ok');
select public.t_as('auteur') \g /dev/null
select chk('auteur : reste soumis au garde-fou', public.t_pub('mod-3', 'Trois') = 'PT429');
reset role; update public.app_limits set value = 80 where key = 'db_pct_degrade'; update public.app_limits set value = 95 where key = 'db_pct_readonly';

-- purge et contestation
select chk('purge : rien avant l''échéance', private.purge_moderated() = 0);
select chk('purge : contenus encore présents', (select count(*) from public.public_routes where id in ('mod-1', 'mod-2')) = 2);
set role authenticated; select public.t_as('admin') \g /dev/null
select chk('admin : ouvre une contestation', public.t_try($$select public.admin_set_contested('route', 'mod-1', true)$$) = 'ok');
reset role;
update private.content_moderation set purge_at = now() - interval '1 day', contested_at = case when contested_at is not null then now() - interval '10 days' end where kind = 'route';
select chk('purge : supprime l''échu, épargne le contesté', private.purge_moderated() = 1);
select chk('purge : il reste le seul contenu contesté', (select string_agg(id, ',') from public.public_routes where id in ('mod-1', 'mod-2')) = 'mod-1');
set role authenticated; select public.t_as('auteur') \g /dev/null
select chk('auteur : ne republie pas un contenu purgé', public.t_pub('mod-2', 'Encore') = 'PT403');
select public.t_as('admin') \g /dev/null
select chk('admin : clôt la contestation', public.t_try($$select public.admin_set_contested('route', 'mod-1', false)$$) = 'ok');
reset role;
select chk('contestation : le délai suspendu est rendu', (select purge_at::date from private.content_moderation where content_id = 'mod-1') = (now() + interval '9 days')::date);
update private.content_moderation set purged_at = now() - interval '13 months' where content_id = 'mod-2';
select chk('conservation : décision effacée 12 mois après la purge', private.purge_moderated() = 0);
select chk('conservation : décision réellement effacée', not exists (select 1 from private.content_moderation where content_id = 'mod-2'));
delete from auth.users where id = 'a0000000-0000-0000-0000-00000000000a';
select chk('compte supprimé : contenus et décisions effacés', not exists (select 1 from private.content_moderation where owner_id = 'a0000000-0000-0000-0000-00000000000a') and not exists (select 1 from public.public_routes where owner_id = 'a0000000-0000-0000-0000-00000000000a'));
select set_config('request.jwt.claim.sub', '', false) \g /dev/null
