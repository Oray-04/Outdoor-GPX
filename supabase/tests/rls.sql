-- Tests des règles d'accès. Chaque ligne affichée commence par PASS ou FAIL.
create function public.t_try(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return sqlstate; end $$;
create function public.t_rows(q text) returns int language plpgsql as $$
declare n int; begin execute q; get diagnostics n = row_count; return n; exception when others then return -1; end $$;
create function public.t_scalar(q text) returns text language plpgsql as $$
declare r text; begin execute q into r; return r; exception when others then return 'ERR:' || sqlstate; end $$;
grant execute on function public.t_try(text), public.t_rows(text), public.t_scalar(text) to anon, authenticated, service_role;
create function public.chk(name text, ok boolean) returns text language sql as $$ select case when ok then 'PASS ' || name else 'FAIL ' || name end $$;
grant execute on function public.chk(text, boolean) to anon, authenticated, service_role;

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'alice@example.org'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'bob@example.org'),
  ('cccccccc-0000-0000-0000-000000000003', 'admin@example.org');
update public.profiles set is_admin = true where id = 'cccccccc-0000-0000-0000-000000000003';

select chk('profils créés automatiquement à l''inscription', (select count(*) from public.profiles) = 3);
select chk('nom d''affichage par défaut vide (l''e-mail n''est jamais rendu public)', (select display_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001') = '');

-- ───── Alice ─────
set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select chk('alice modifie son nom', public.t_rows($$update public.profiles set display_name = 'Alice' where id = auth.uid()$$) = 1);
select chk('alice ne peut pas lire la colonne is_admin des profils', public.t_try($$select is_admin from public.profiles limit 1$$) = '42501');
select chk('alice lit les colonnes publiques des profils', public.t_try($$select id, display_name, bio from public.profiles limit 1$$) = 'ok');
select chk('alice connaît son propre statut (non admin)', public.is_admin() = false);
select chk('alice ne peut pas se promouvoir admin', public.t_try($$update public.profiles set is_admin = true where id = auth.uid()$$) = '42501');
select chk('alice ne modifie pas le profil de bob', public.t_rows($$update public.profiles set display_name = 'x' where id = 'bbbbbbbb-0000-0000-0000-000000000002'$$) = 0);
select chk('alice crée un document', public.t_try($$insert into public.documents (owner_id, kind, id, data) values (auth.uid(), 'routes', 'r1', '{"name":"Boucle"}')$$) = 'ok');
select chk('type de document inconnu refusé', public.t_try($$insert into public.documents (owner_id, kind, id, data) values (auth.uid(), 'pirate', 'r1', '{}')$$) = '23514');
select chk('alice ne peut pas écrire chez bob', public.t_try($$insert into public.documents (owner_id, kind, id, data) values ('bbbbbbbb-0000-0000-0000-000000000002', 'routes', 'r9', '{}')$$) = '42501');
select chk('horodatage futur ramené à maintenant', public.t_scalar($$with x as (insert into public.documents (owner_id, kind, id, data, updated_at) values (auth.uid(), 'routes', 'r2', '{}', '2999-01-01') returning updated_at) select (updated_at <= now())::text from x$$) = 'true');
select chk('alice publie un parcours', public.t_try($$insert into public.public_routes (id, owner_id, name, sport, distance_m, geom) values ('route-alice-1', auth.uid(), 'Crête publique', 'trail', 1500, 'SRID=4326;LINESTRING Z (6.87 45.92 1000, 6.88 45.93 1100, 6.89 45.94 1200)')$$) = 'ok');
select chk('alice ne publie pas au nom de bob', public.t_try($$insert into public.public_routes (id, owner_id, name, sport, distance_m, geom) values ('route-x', 'bbbbbbbb-0000-0000-0000-000000000002', 'x', 'trail', 1, 'SRID=4326;LINESTRING Z (0 0 0, 1 1 1)')$$) = '42501');
select chk('géométrie 2D refusée (altitude obligatoire)', public.t_try($$insert into public.public_routes (id, owner_id, name, sport, distance_m, geom) values ('route-2d', auth.uid(), 'x', 'trail', 1, 'SRID=4326;LINESTRING (0 0, 1 1)')$$) <> 'ok');

-- ───── Bob ─────
select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select chk('bob ne voit aucun document d''alice', (select count(*) from public.documents) = 0);
select chk('bob ne modifie pas un document d''alice', public.t_rows($$update public.documents set data = '{}' where id = 'r1'$$) = 0);
select chk('bob ne supprime pas un document d''alice', public.t_rows($$delete from public.documents where id = 'r1'$$) = 0);
select chk('bob voit le parcours publié d''alice', (select count(*) from public.public_routes) = 1);
select chk('bob ne modifie pas le parcours d''alice', public.t_rows($$update public.public_routes set name = 'piraté' where id = 'route-alice-1'$$) = 0);
select chk('bob ne supprime pas le parcours d''alice', public.t_rows($$delete from public.public_routes where id = 'route-alice-1'$$) = 0);

-- ───── Anonyme : site privé (réglage par défaut) ─────
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select chk('site privé : un visiteur ne lit pas les parcours publiés', (select count(*) from public.public_routes) = 0);
select chk('site privé : un visiteur ne lit pas les événements ni les collections', (select count(*) from public.public_events) + (select count(*) from public.public_collections) = 0);
select chk('site privé : un visiteur ne lit pas les profils', (select count(*) from public.profiles) = 0);
select chk('site privé : un visiteur ne récupère aucune trace par les fonctions publiques', (select count(*) from public.public_routes_in_bbox(-180, -90, 180, 90)) = 0);
reset role; set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select chk('site privé : un compte connecté lit les parcours publiés', (select count(*) from public.public_routes) = 1);
select chk('site privé : un compte connecté lit les profils', (select count(*) from public.profiles) >= 3);
select chk('un utilisateur ne peut pas ouvrir le site au public', public.t_try($$update public.app_limits set value = 1 where key = 'public_read'$$) = '42501');
-- ouverture au public (réglage de l'administrateur) : la suite des tests vérifie le comportement du site public
reset role; update public.app_limits set value = 1 where key = 'public_read';

-- ───── Anonyme ─────
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select chk('anonyme : documents interdits', public.t_try($$select * from public.documents$$) = '42501');
select chk('anonyme : lecture des parcours publiés', (select count(*) from public.public_routes) = 1);
select chk('anonyme : écriture interdite', public.t_try($$insert into public.public_routes (id, owner_id, name, sport, distance_m, geom) values ('route-anon', 'aaaaaaaa-0000-0000-0000-000000000001', 'x', 'trail', 1, 'SRID=4326;LINESTRING Z (0 0 0, 1 1 1)')$$) = '42501');
select chk('emprise : trouve le parcours', (select count(*) from public.public_routes_in_bbox(6.8, 45.9, 6.95, 45.99)) = 1);
select chk('emprise : exclut un parcours éloigné', (select count(*) from public.public_routes_in_bbox(2.0, 48.0, 2.5, 48.5)) = 0);
select chk('emprise : géométrie GeoJSON LineString', (select (geometry->>'type') from public.public_routes_in_bbox(6.8, 45.9, 6.95, 45.99) limit 1) = 'LineString');
select chk('fiche : coordonnées avec altitude (3 valeurs)', (select jsonb_array_length(geometry->'coordinates'->0) from public.public_route_geojson('route-alice-1')) = 3);
select chk('anonyme : profils lisibles (auteur affichable)', (select count(*) from public.profiles) = 3);
select chk('anonyme : ne peut pas modifier un profil', public.t_rows($$update public.profiles set display_name = 'x'$$) = -1);

-- ───── Contenus publics : événements et collections ─────
reset role; set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select chk('alice publie un événement', public.t_try($$insert into public.public_events (id, owner_id, name, organizer, date, races) values ('ev-alice-1', auth.uid(), 'Trail du Test', 'Asso', '2027-05-01', '[{"id":"r1","label":"10 km","routeId":"route-alice-1"}]')$$) = 'ok');
select chk('alice publie une collection', public.t_try($$insert into public.public_collections (id, owner_id, title, route_ids, event_id) values ('col-alice-1', auth.uid(), 'Parcours du Trail', array['route-alice-1','route-alice-2'], 'ev-alice-1')$$) = 'ok');
select chk('alice ne publie pas au nom de bob (événement)', public.t_try($$insert into public.public_events (id, owner_id, name, date) values ('ev-x', 'bbbbbbbb-0000-0000-0000-000000000002', 'x', '2027-01-01')$$) = '42501');
select chk('lien d''inscription non http(s) refusé', public.t_try($$insert into public.public_events (id, owner_id, name, date, registration_url) values ('ev-js', auth.uid(), 'x', '2027-01-01', 'javascript:alert(1)')$$) = '23514');
select chk('plus de 100 parcours dans une collection refusé', public.t_try($$insert into public.public_collections (id, owner_id, title, route_ids) values ('col-big', auth.uid(), 'x', (select array_agg('r' || g) from generate_series(1, 101) g))$$) = '23514');
select chk('races doit être un tableau', public.t_try($$insert into public.public_events (id, owner_id, name, date, races) values ('ev-bad', auth.uid(), 'x', '2027-01-01', '{"a":1}')$$) = '23514');
select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select chk('bob lit l''événement et la collection d''alice', (select count(*) from public.public_events) = 1 and (select count(*) from public.public_collections) = 1);
select chk('bob ne modifie pas l''événement d''alice', public.t_rows($$update public.public_events set name = 'piraté'$$) = 0);
select chk('bob ne supprime pas la collection d''alice', public.t_rows($$delete from public.public_collections$$) = 0);
reset role; set role anon; select set_config('request.jwt.claim.sub', '', false);
select chk('anonyme : lecture des événements et collections', (select count(*) from public.public_events) = 1 and (select count(*) from public.public_collections) = 1);
select chk('anonyme : écriture refusée', public.t_try($$insert into public.public_collections (id, owner_id, title) values ('col-anon', 'aaaaaaaa-0000-0000-0000-000000000001', 'x')$$) = '42501');
select chk('parcours d''une collection par identifiants', (select count(*) from public.public_routes_by_ids(array['route-alice-1','route-inconnu'])) = 1);
select chk('géométrie simplifiée renvoyée', (select geometry->>'type' from public.public_routes_by_ids(array['route-alice-1'])) = 'LineString');

-- ───── Administrateur ─────
reset role; set role authenticated; select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
select chk('admin : ne voit toujours pas les documents privés', (select count(*) from public.documents) = 0);
select chk('admin : ne supprime plus directement un événement publié (il masque ou retire)', public.t_rows($$delete from public.public_events where id = 'ev-alice-1'$$) = 0);
select chk('admin : ne supprime plus directement une collection publiée (il masque ou retire)', public.t_rows($$delete from public.public_collections where id = 'col-alice-1'$$) = 0);
select chk('admin : ne supprime plus directement un parcours publié (il masque ou retire)', public.t_rows($$delete from public.public_routes where id = 'route-alice-1'$$) = 0);
reset role;
delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select chk('suppression d''un compte supprime ses documents et parcours', (select count(*) from public.documents) = 0 and (select count(*) from public.public_routes) = 0);

reset role; set role authenticated; select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-0000-0000-000000000001', false);
select chk('champ publié trop long refusé (région de 5 000 caractères)', public.t_try($$insert into public.public_routes (id, owner_id, name, sport, region, distance_m, geom) values ('route-long', auth.uid(), 'x', 'trail', repeat('a', 5000), 1, 'SRID=4326;LINESTRING Z (0 0 0, 1 1 1)')$$) = '23514');
reset role;
-- ───── Suppression de son compte (droit à l'effacement) ─────
insert into auth.users (id, email) values ('dddddddd-0000-0000-0000-000000000004', 'dana@example.org');
insert into public.documents (owner_id, kind, id, data) values ('dddddddd-0000-0000-0000-000000000004', 'routes', 'd1', '{}');
set role anon; select set_config('request.jwt.claim.sub', '', false);
select chk('visiteur non connecté : suppression de compte refusée', public.t_try($$select public.delete_my_account()$$) in ('42501', '28000'));
reset role; set role authenticated; select set_config('request.jwt.claim.sub', 'dddddddd-0000-0000-0000-000000000004', false);
select chk('dana : suppression refusée sans authentification récente (session ancienne)', public.t_try($$select public.delete_my_account()$$) = '42501');
select set_config('request.jwt.claims', json_build_object('amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint - 3600)))::text, false);
select chk('dana : authentification d''il y a 1 h insuffisante', public.t_try($$select public.delete_my_account()$$) = '42501');
select set_config('request.jwt.claims', json_build_object('amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint - 30)))::text, false);
select chk('dana supprime son propre compte après avoir ressaisi son mot de passe', public.t_try($$select public.delete_my_account()$$) = 'ok');
select set_config('request.jwt.claims', '', false);
reset role;
select chk('compte de dana effacé, avec son profil et ses documents', not exists (select 1 from auth.users where id = 'dddddddd-0000-0000-0000-000000000004') and not exists (select 1 from public.profiles where id = 'dddddddd-0000-0000-0000-000000000004') and not exists (select 1 from public.documents where owner_id = 'dddddddd-0000-0000-0000-000000000004'));
select chk('les autres comptes ne sont pas touchés', exists (select 1 from auth.users where id = 'bbbbbbbb-0000-0000-0000-000000000002'));

-- ───── Maîtrise des coûts : débit d'écriture, blocage temporaire, quotas, mode économie ─────
reset role;
update public.app_limits set value = 5 where key = 'writes_stmts_per_min';
update public.app_limits set value = 10 where key = 'docs_per_user';
delete from public.documents where owner_id = 'bbbbbbbb-0000-0000-0000-000000000002'; delete from public.write_counters; delete from public.rate_blocks; delete from public.abuse_log;
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select chk('visiteur connecté : réglages des limites illisibles', public.t_try($$select * from public.app_limits$$) = '42501');
select chk('non-administrateur : tableau de consommation refusé', public.t_try($$select public.admin_usage()$$) = '42501');
select chk('bob : 5 écritures dans la minute acceptées', (select bool_and(public.t_try(format($q$insert into public.documents (owner_id, kind, id, data) values (auth.uid(), 'routes', 'q%s', '{}')$q$, i)) = 'ok') from generate_series(1, 5) i));
select chk('bob : la 6e passe mais déclenche le blocage', public.t_try($$insert into public.documents (owner_id, kind, id, data) values (auth.uid(), 'routes', 'q6', '{}')$$) = 'ok');
select chk('bob : écritures suivantes refusées (HTTP 429)', public.t_try($$insert into public.documents (owner_id, kind, id, data) values (auth.uid(), 'routes', 'q7', '{}')$$) = 'PT429');
select chk('bob : la lecture de ses données reste possible pendant le blocage', public.t_scalar($$select count(*) from public.documents$$) = '6');
reset role;
select chk('blocage enregistré pour 15 minutes et incident journalisé', exists (select 1 from public.rate_blocks where user_id = 'bbbbbbbb-0000-0000-0000-000000000002' and until > now() + interval '14 minutes') and exists (select 1 from public.abuse_log where kind = 'blocage'));
set role authenticated; select set_config('request.jwt.claim.sub', 'cccccccc-0000-0000-0000-000000000003', false);
select chk('administrateur : tableau de consommation', public.t_scalar($$select (public.admin_usage()->>'blocks_active')$$) = '1');
select chk('administrateur : levée des blocages', public.t_scalar($$select public.admin_unblock_all()$$) = '1');
reset role; delete from public.write_counters; update public.app_limits set value = 120 where key = 'writes_stmts_per_min';
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select chk('quota de documents : un envoi qui dépasse est refusé en entier', public.t_try($$insert into public.documents (owner_id, kind, id, data) select auth.uid(), 'routes', 'z' || i, '{}' from generate_series(1, 5) i$$) = 'PT429' and public.t_scalar($$select count(*) from public.documents$$) = '6');
reset role; update public.app_limits set value = 0 where key = 'db_pct_degrade'; update public.guard_state set checked_at = 'epoch';
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select chk('mode économie : publication suspendue', public.t_try($$insert into public.public_collections (id, owner_id, title) values ('col-eco', auth.uid(), 'Test')$$) = 'PT429');
select chk('mode économie : données personnelles toujours synchronisées', public.t_try($$insert into public.documents (owner_id, kind, id, data) values (auth.uid(), 'routes', 'eco', '{}')$$) = 'ok');
reset role; update public.app_limits set value = 0 where key = 'db_pct_readonly';
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select chk('base pleine : plus aucun nouvel enregistrement', public.t_try($$insert into public.documents (owner_id, kind, id, data) values (auth.uid(), 'routes', 'full', '{}')$$) = 'PT429');
select chk('base pleine : suppression toujours possible', public.t_rows($$delete from public.documents where id = 'eco'$$) = 1);
reset role; update public.app_limits set value = 80 where key = 'db_pct_degrade'; update public.app_limits set value = 95 where key = 'db_pct_readonly'; update public.app_limits set value = 5000 where key = 'docs_per_user';
set role anon; select set_config('request.jwt.claim.sub', '', false);
select chk('visiteur : aucune écriture possible', public.t_try($$insert into public.documents (owner_id, kind, id, data) values ('bbbbbbbb-0000-0000-0000-000000000002', 'routes', 'x', '{}')$$) = '42501');
select chk('visiteur : tableau de consommation refusé', public.t_try($$select public.admin_usage()$$) = '42501');
reset role;

-- Durcissement (schéma private, search_path vide, rôles explicites, contrôles validés)
select chk('aucune fonction SECURITY DEFINER dans public', not exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace and prosecdef));
select chk('fonctions private : search_path vide', not exists (select 1 from pg_proc where pronamespace = 'private'::regnamespace and not coalesce(proconfig @> array['search_path=""'], false)));
select chk('toutes les règles ont un rôle explicite', not exists (select 1 from pg_policies where schemaname = 'public' and 'public' = any(roles)));
select chk('aucun contrôle NOT VALID restant', not exists (select 1 from pg_constraint where connamespace = 'public'::regnamespace and not convalidated));
set role anon; select set_config('request.jwt.claim.sub', '', false);
select chk('visiteur : statut admin non appelable', public.t_try($$select public.is_admin()$$) = '42501');
select chk('visiteur : fonctions internes non appelables', public.t_try($$select private.app_limit('docs_per_user')$$) = '42501' and public.t_try($$select private.admin_usage()$$) = '42501');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select chk('connecté : fonctions internes non appelables', public.t_try($$select private.app_limit('docs_per_user')$$) = '42501' and public.t_try($$select private.guard_write(1, true)$$) = '42501');
select chk('connecté : statut admin via le point d''entrée', public.t_scalar($$select public.is_admin()$$) = 'false');
select chk('connecté : publication et suppression d''un parcours (règles + garde-fous)', public.t_try($$insert into public.public_routes (id, owner_id, name, sport, distance_m, geom) values ('route-hard', auth.uid(), 'x', 'trail', 1, 'SRID=4326;LINESTRING Z (0 0 0, 1 1 1)')$$) = 'ok' and public.t_rows($$delete from public.public_routes where id = 'route-hard'$$) = 1);
reset role;

-- Identité des comptes : prénom, nom, identifiant unique, connexion par identifiant
reset role;
insert into auth.users (id, email, raw_user_meta_data) values ('eeeeeeee-0000-0000-0000-000000000005', 'eve@test.fr', '{"first_name":"  Ève ","last_name":"Martin","username":"Eve.Martin"}');
select chk('inscription : prénom, nom et identifiant enregistrés (normalisés)', (select first_name = 'Ève' and last_name = 'Martin' and username = 'eve.martin' from public.profiles where id = 'eeeeeeee-0000-0000-0000-000000000005'));
select chk('inscription : identifiant déjà pris (casse différente) refusé', public.t_try($$insert into auth.users (id, email, raw_user_meta_data) values ('eeeeeeee-0000-0000-0000-000000000006', 'eve2@test.fr', '{"first_name":"Eve","username":"EVE.MARTIN"}')$$) = '23505');
select chk('inscription : identifiant invalide refusé', public.t_try($$insert into auth.users (id, email, raw_user_meta_data) values ('eeeeeeee-0000-0000-0000-000000000007', 'x@test.fr', '{"first_name":"X","username":"a@b"}')$$) = '23514');
select chk('inscription : identifiant réservé refusé', public.t_try($$insert into auth.users (id, email, raw_user_meta_data) values ('eeeeeeee-0000-0000-0000-000000000008', 'y@test.fr', '{"username":"admin"}')$$) = '23514');
select chk('inscription refusée : aucun compte créé', not exists (select 1 from auth.users where id in ('eeeeeeee-0000-0000-0000-000000000006', 'eeeeeeee-0000-0000-0000-000000000007', 'eeeeeeee-0000-0000-0000-000000000008')));
select chk('ancien compte sans identifiant conservé', (select username is null and first_name is null from public.profiles where id = 'bbbbbbbb-0000-0000-0000-000000000002'));
set role anon; select set_config('request.jwt.claim.sub', '', false);
select chk('visiteur : disponibilité d''un identifiant', public.t_scalar($$select public.username_available('Eve.Martin')$$) = 'false' and public.t_scalar($$select public.username_available('nouveau_nom')$$) = 'true' and public.t_scalar($$select public.username_available('x')$$) = 'false');
select chk('visiteur : e-mail d''un identifiant introuvable', public.t_try($$select public.login_email('eve.martin')$$) = '42501' and public.t_try($$select private.login_email('eve.martin')$$) = '42501' and public.t_try($$select public.login_result('eve.martin', true)$$) = '42501');
select chk('visiteur : identité d''autrui illisible', public.t_try($$select first_name from public.profiles$$) = '42501' and public.t_try($$select * from public.my_profile()$$) = '42501');
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', 'eeeeeeee-0000-0000-0000-000000000005', false);
select chk('connecté : lit sa propre identité', public.t_scalar($$select first_name || '|' || username from public.my_profile()$$) = 'Ève|eve.martin');
select chk('connecté : son propre identifiant reste « disponible » pour lui', public.t_scalar($$select public.username_available('eve.martin')$$) = 'true');
select chk('connecté : ne lit pas le prénom des autres', public.t_try($$select first_name from public.profiles$$) = '42501');
select chk('connecté : e-mail d''un identifiant introuvable', public.t_try($$select public.login_email('eve.martin')$$) = '42501' and public.t_try($$select public.login_result('eve.martin', true)$$) = '42501');
select chk('connecté : modifie son prénom et son identifiant', public.t_rows($$update public.profiles set first_name = 'Eva', username = 'Eva_M' where id = auth.uid()$$) = 1 and public.t_scalar($$select first_name || '|' || username from public.my_profile()$$) = 'Eva|eva_m');
select chk('connecté : ne modifie pas l''identité d''un autre', public.t_rows($$update public.profiles set first_name = 'Pirate' where id = 'bbbbbbbb-0000-0000-0000-000000000002'$$) = 0);
select chk('connecté : reprend son ancien identifiant libéré', public.t_try($$update public.profiles set username = 'eve.martin' where id = auth.uid()$$) = 'ok');
select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select chk('connecté : identifiant déjà pris refusé', public.t_try($$update public.profiles set username = 'EVE.MARTIN' where id = auth.uid()$$) = '23505');
select chk('connecté : prénom trop long refusé', public.t_try($$update public.profiles set first_name = repeat('a', 61) where id = auth.uid()$$) = '23514');
reset role;
set role service_role;
select chk('serveur : e-mail retrouvé par identifiant (casse ignorée)', public.t_scalar($$select public.login_email('  EVE.MARTIN ')$$) = 'eve@test.fr');
select chk('serveur : identifiant inconnu → rien', public.t_scalar($$select coalesce(public.login_email('personne'), 'null')$$) = 'null');
select chk('serveur : les recherches d''identifiant seules ne verrouillent plus le compte', (select bool_and(public.t_try($$select public.login_email('cible')$$) = 'ok') from generate_series(1, 15)));
select chk('serveur : 10 échecs en 15 min → refus (HTTP 429)', (select bool_and(public.t_try($$select public.login_result('cible', false)$$) = 'ok') from generate_series(1, 10)) and public.t_try($$select public.login_email('cible')$$) = 'PT429');
select chk('serveur : une connexion réussie remet le compteur à zéro', public.t_try($$select public.login_result('cible', true)$$) = 'ok' and public.t_try($$select public.login_email('cible')$$) = 'ok');
reset role;

-- Liens d'inscription : https uniquement
reset role;
set role authenticated; select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-0000-0000-000000000002', false);
select chk('lien d''inscription https accepté', public.t_try($$insert into public.public_events (id, owner_id, name, date, registration_url) values ('ev-https', auth.uid(), 'Test', '2027-06-20', 'https://www.exemple.fr/inscription')$$) = 'ok');
select chk('lien d''inscription http refusé', public.t_try($$insert into public.public_events (id, owner_id, name, date, registration_url) values ('ev-http', auth.uid(), 'Test', '2027-06-20', 'http://exemple.fr')$$) = '23514');
select chk('lien d''inscription javascript: refusé', public.t_try($$insert into public.public_events (id, owner_id, name, date, registration_url) values ('ev-js', auth.uid(), 'Test', '2027-06-20', 'javascript:alert(1)')$$) = '23514');
select chk('lien avec identifiants intégrés refusé', public.t_try($$insert into public.public_events (id, owner_id, name, date, registration_url) values ('ev-cred', auth.uid(), 'Test', '2027-06-20', 'https://user:mdp@exemple.fr')$$) = '23514');
select chk('événement sans lien accepté', public.t_try($$insert into public.public_events (id, owner_id, name, date, registration_url) values ('ev-vide', auth.uid(), 'Test', '2027-06-20', '')$$) = 'ok');
reset role; delete from public.public_events where id in ('ev-https', 'ev-vide');

-- Disponibilité d'identifiant : plafond global par minute (anti-relevé en masse)
reset role; delete from private.username_check_budget;
set role anon; select set_config('request.jwt.claim.sub', '', false);
select chk('disponibilité : réponses normales sous le plafond', (select bool_and(public.t_scalar($$select public.username_available('libre.' || 'nom')$$) = 'true') from generate_series(1, 60)));
select chk('disponibilité : au-delà de 60 par minute, ni oui ni non (NULL)', public.t_scalar($$select coalesce(public.username_available('eve.martin')::text, 'null')$$) = 'null');
reset role;

-- Hook d'inscription (Before User Created) : canaux, adresses bannies, plafonds
reset role;
grant execute on function public.t_try(text), public.t_rows(text), public.t_scalar(text), public.chk(text, boolean) to supabase_auth_admin;
-- appelle le hook comme Supabase Auth ; renvoie « ok » ou le code HTTP du refus
create function public.t_hook(mail text, provider text, ip text) returns text language sql as $$
  select coalesce(private.before_user_created(jsonb_build_object('metadata', jsonb_build_object('ip_address', ip),
    'user', jsonb_build_object('email', mail, 'app_metadata', jsonb_build_object('provider', provider)))) #>> '{error,http_code}', 'ok') $$;
grant execute on function public.t_hook(text, text, text) to supabase_auth_admin, anon, authenticated;
set role supabase_auth_admin;
select chk('hook : inscription par e-mail acceptée', public.t_hook('un@gmail.com', 'email', '192.0.2.1') = 'ok');
select chk('hook : Google fermé par défaut', public.t_hook('deux@gmail.com', 'google', '192.0.2.2') = '403');
select chk('hook : fournisseur inconnu ou absent refusé', public.t_hook('trois@gmail.com', 'github', '192.0.2.3') = '403' and public.t_hook('trois@gmail.com', null, '192.0.2.3') = '403');
select chk('hook : le service d''authentification ne lit pas les tables internes', public.t_try($$select * from private.signup_log$$) = '42501' and public.t_try($$select private.block_signup('ip', '192.0.2.9')$$) = '42501');
reset role;
update public.app_limits set value = 0 where key = 'signup_email'; update public.app_limits set value = 1 where key = 'signup_google';
set role supabase_auth_admin;
select chk('hook : e-mail fermé, Google resté ouvert', public.t_hook('quatre@gmail.com', 'email', '192.0.2.4') = '403' and public.t_hook('quatre@gmail.com', 'google', '192.0.2.4') = 'ok');
reset role;
update public.app_limits set value = 1 where key = 'signup_email';
select private.block_signup('email', 'Jean.Dupont@gmail.com', 'test') = 'jeandupont@gmail.com' as x \gset
select private.block_signup('domain', 'Jetable.example', 'test') as x \gset
select private.block_signup('ip', '198.51.100.7', 'test') as x \gset
select private.block_signup('ip', '2001:db8:1:2::1', 'test') as x \gset
select chk('hook : valeur bannie illisible refusée', public.t_try($$select private.block_signup('ip', 'pas une ip')$$) = '22023' and public.t_try($$select private.block_signup('autre', 'x')$$) = '23514');
select chk('liste de refus : échéance à 12 mois', (select count(*) = 4 and bool_and(expires_at = now() + interval '12 months' or expires_at between now() + interval '12 months' - interval '1 minute' and now() + interval '12 months') from private.signup_blocklist));
update private.signup_blocklist set expires_at = now() + interval '1 day' where kind = 'ip'; select private.block_signup('ip', '198.51.100.7', 'récidive') as x \gset
select chk('liste de refus : bannir de nouveau repart pour 12 mois, sans doublon', (select count(*) = 2 and count(*) filter (where expires_at > now() + interval '11 months') = 1 from private.signup_blocklist where kind = 'ip'));
select private.block_signup(k, v, 'échue') from (values ('email', 'fini@gmail.com'), ('domain', 'fini.example'), ('ip', '198.51.100.8')) t(k, v) \g /dev/null
update private.signup_blocklist set expires_at = now() where reason = 'échue';
set role supabase_auth_admin;
select chk('liste de refus : une interdiction échue n''agit plus, même sans purge', public.t_hook('fini@gmail.com', 'email', '192.0.2.7') = 'ok' and public.t_hook('a@fini.example', 'email', '192.0.2.8') = 'ok' and public.t_hook('c@gmail.com', 'email', '198.51.100.8') = 'ok');
select chk('hook : adresse bannie refusée, variantes Gmail comprises', public.t_hook('jeandupont@gmail.com', 'google', '192.0.2.5') = '403' and public.t_hook('J.E.A.N.dupont+2@googlemail.com', 'email', '192.0.2.5') = '403');
select chk('hook : domaine banni et sous-domaines refusés, domaine voisin accepté', public.t_hook('a@jetable.example', 'email', '192.0.2.6') = '403' and public.t_hook('a@x.jetable.example', 'email', '192.0.2.6') = '403' and public.t_hook('a@nonjetable.example', 'email', '192.0.2.6') = 'ok');
select chk('hook : IP bannie refusée (IPv4, et réseau /64 en IPv6)', public.t_hook('b@gmail.com', 'email', '198.51.100.7') = '403' and public.t_hook('b@gmail.com', 'email', '2001:db8:1:2:ffff::9') = '403' and public.t_hook('b@gmail.com', 'email', '2001:db8:1:3::1') = 'ok');
reset role; truncate private.signup_log;
set role supabase_auth_admin;
select chk('hook : 5 inscriptions par heure et par IP, la 6e refusée', (select bool_and(public.t_hook('ip' || g || '@gmail.com', 'email', '203.0.113.1') = 'ok') from generate_series(1, 5) g) and public.t_hook('ip6@gmail.com', 'email', '203.0.113.1') = '429');
select chk('hook : 5 par heure et par domaine peu courant, la 6e refusée', (select bool_and(public.t_hook('d' || g || '@asso.example', 'email', '203.0.113.' || (10 + g)) = 'ok') from generate_series(1, 5) g) and public.t_hook('d6@asso.example', 'email', '203.0.113.20') = '429');
select chk('hook : IP illisible → plafond général toujours appliqué', public.t_hook('sansip@gmail.com', 'email', 'inconnue') = 'ok');
select chk('hook : 30 inscriptions par heure au total, la 31e refusée', (select bool_and(public.t_hook('t' || g || '@gmail.com', 'email', '203.0.113.' || (100 + g)) = 'ok') from generate_series(1, 19) g) and public.t_hook('t20@gmail.com', 'email', '203.0.113.200') = '429');
reset role;
select chk('hook : 36 comptes tentés, 30 créés au plus dans l''heure', (select count(*) from private.signup_log) = 30);
select chk('hook : refus comptés par motif, sans une ligne par tentative', (select n from private.signup_refusals where reason = 'plafond par IP') = 1 and (select count(*) from private.signup_refusals) <= 8);
update private.signup_log set at = now() - interval '61 minutes';
set role supabase_auth_admin;
select chk('hook : une heure plus tard, les inscriptions reprennent', public.t_hook('apres@gmail.com', 'email', '203.0.113.1') = 'ok');
reset role;
update private.signup_log set at = now() - interval '31 days';
set role supabase_auth_admin; select public.t_hook('purge@gmail.com', 'email', '203.0.113.1') as x \gset
reset role;
select chk('hook : journal purgé après 30 jours', (select count(*) from private.signup_log) = 1);
delete from public.app_limits where key = 'signups_per_hour';
set role supabase_auth_admin;
select chk('hook : réglage manquant → inscription refusée', public.t_hook('regle@gmail.com', 'email', '203.0.113.50') = '429');
reset role;
set role anon;
select chk('visiteur : ne peut ni appeler le hook, ni lire le journal', public.t_try($$select private.before_user_created('{}')$$) = '42501' and public.t_try($$select * from private.signup_log$$) = '42501');
reset role; set role authenticated;
select chk('connecté : ne peut ni appeler le hook, ni lever une interdiction', public.t_try($$select private.before_user_created('{}')$$) = '42501' and public.t_try($$delete from private.signup_blocklist$$) = '42501');
reset role;
