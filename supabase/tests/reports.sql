-- Modération, lot 2 : signalements. Suite de moderation.sql (mêmes outils, mêmes comptes ; l'auteur y a été supprimé).
reset role;
insert into auth.users (id, email) values ('a0000000-0000-0000-0000-00000000000a', 'auteur@test.fr');
set role authenticated; select public.t_as('auteur') \g /dev/null
select chk('(préparation) l''auteur publie 7 parcours, un événement, une collection', (select count(*) from generate_series(1, 7) g where public.t_pub('sig-' || g, 'S' || g) = 'ok') = 7
  and public.t_try($$insert into public.public_events (id, owner_id, name, date) values ('sig-ev', auth.uid(), 'Trail', '2027-06-01')$$) = 'ok' and public.t_try($$insert into public.public_collections (id, owner_id, title) values ('sig-col', auth.uid(), 'Col')$$) = 'ok');
select chk('signaler son propre contenu : refusé', public.t_try($$select public.report_content('route', 'sig-1', 'erreur')$$) = '22023');

select public.t_as('lecteur') \g /dev/null
select chk('un compte signale parcours, événement et collection', public.t_try($$select public.report_content('route', 'sig-1', 'contenu_inapproprie', '  Tracé douteux  ')$$) = 'ok' and public.t_try($$select public.report_content('event', 'sig-ev', 'lien_frauduleux')$$) = 'ok' and public.t_try($$select public.report_content('collection', 'sig-col', 'autre')$$) = 'ok');
select chk('deux fois le même contenu : refusé', public.t_try($$select public.report_content('route', 'sig-1', 'autre')$$) = 'PT409');
select chk('contenu, type, motif et longueur vérifiés', public.t_try($$select public.report_content('route', 'inconnu', 'autre')$$) = 'P0002' and public.t_try($$select public.report_content('profil', 'sig-2', 'autre')$$) = '22023' and public.t_try($$select public.report_content('route', 'sig-2', 'spam')$$) = '22023' and public.t_try($$select public.report_content('route', 'sig-2', null)$$) = '22023' and public.t_try($$select public.report_content('route', 'sig-2', 'autre', repeat('a', 501))$$) = '22023');
select chk('il voit les siens, avec leur état', (select count(*) from public.content_reports where state = 'nouveau') = 3 and (select message from public.content_reports where content_id = 'sig-1') = 'Tracé douteux');
select chk('écriture directe impossible (création, état, suppression)', public.t_try($$insert into public.content_reports (reporter_id, kind, content_id, reason) values (auth.uid(), 'route', 'sig-3', 'autre')$$) = '42501' and public.t_try($$update public.content_reports set state = 'traite'$$) = '42501' and public.t_try($$delete from public.content_reports$$) = '42501');
select chk('identités non lisibles (auteur du signalement, modérateur)', public.t_try($$select reporter_id from public.content_reports$$) = '42501' and public.t_try($$select handled_by from public.content_reports$$) = '42501');
select chk('fonctions admin et purge refusées', public.t_try($$select public.admin_reports()$$) = '42501' and public.t_try($$select public.admin_report_count()$$) = '42501' and public.t_try($$select public.admin_set_report_state(1, 'traite')$$) = '42501' and public.t_try($$select private.purge_reports()$$) = '42501');
select chk('quota : 5 par heure, le 6e refusé', public.t_try($$select public.report_content('route', 'sig-2', 'autre')$$) = 'ok' and public.t_try($$select public.report_content('route', 'sig-3', 'autre')$$) = 'ok' and public.t_try($$select public.report_content('route', 'sig-4', 'autre')$$) = 'PT429');
reset role; update public.content_reports set created_at = now() - interval '61 minutes';
set role authenticated;
select chk('quota : possible à nouveau une heure plus tard', public.t_try($$select public.report_content('route', 'sig-4', 'autre')$$) = 'ok');

select public.t_as('auteur') \g /dev/null
select chk('l''auteur visé ne voit pas qui l''a signalé, ni le signalement', (select count(*) from public.content_reports) = 0);
reset role; set role anon; select public.t_as('') \g /dev/null
select chk('visiteur : ne lit ni ne crée de signalement', public.t_try($$select id from public.content_reports$$) = '42501' and public.t_try($$select public.report_content('route', 'sig-5', 'autre')$$) = '42501');

reset role; set role authenticated; select public.t_as('admin') \g /dev/null
select chk('admin : compte et lit la file, avec nom et statut du contenu', public.admin_report_count() = 6 and (select content_name = 'S1' and content_status = 'published' and same_content = 1 and reporter = 'b0000000' from public.admin_reports() where content_id = 'sig-1') and (select content_name from public.admin_reports() where content_id = 'sig-col') = 'Col');
select chk('admin : état vérifié', public.t_try($$select public.admin_set_report_state(-1, 'traite')$$) = 'P0002' and public.t_try($$select public.admin_set_report_state(1, 'perdu')$$) = '22023');
select chk('admin : traite un signalement, en rejette un autre', public.t_try($$select public.admin_set_report_state(r.id, 'traite') from public.admin_reports() r where r.content_id = 'sig-1'$$) = 'ok' and public.t_try($$select public.admin_set_report_state(r.id, 'rejete') from public.admin_reports() r where r.content_id = 'sig-2'$$) = 'ok');
select chk('admin : le compteur baisse', public.admin_report_count() = 4);
select chk('admin : masque le contenu signalé', public.t_try($$select public.admin_set_content_status('route', 'sig-3', 'hidden', 'autre', 'Masqué après signalement.')$$) = 'ok');
select public.t_as('lecteur') \g /dev/null
select chk('le compte suit l''état de son signalement', (select state from public.content_reports where content_id = 'sig-1') = 'traite');
select chk('signalement rejeté : pas de nouvel envoi sur le même contenu', public.t_try($$select public.report_content('route', 'sig-2', 'autre')$$) = 'PT409');
reset role; delete from public.content_reports where content_id = 'sig-3'; set role authenticated;
select chk('contenu masqué : non signalable (son existence n''est pas révélée)', public.t_try($$select public.report_content('route', 'sig-3', 'autre')$$) = 'P0002');

reset role; update public.content_reports set handled_at = now() - interval '7 months' where content_id = 'sig-1'; update public.content_reports set created_at = now() - interval '7 months' where content_id = 'sig-4';
select chk('purge : un seul signalement échu', private.purge_reports() = 1);
select chk('purge : le traité ancien est effacé, le récent et le non traité restent', (select string_agg(content_id, ',' order by content_id) from public.content_reports where kind = 'route') = 'sig-2,sig-4');
delete from auth.users where id = 'b0000000-0000-0000-0000-00000000000b';
select chk('compte supprimé : ses signalements restent, anonymisés', (select count(*) from public.content_reports) = 4 and not exists (select 1 from public.content_reports where reporter_id is not null));
delete from auth.users where id = 'a0000000-0000-0000-0000-00000000000a';
set role authenticated; select public.t_as('admin') \g /dev/null
select chk('contenu disparu : le signalement reste lisible par l''admin', (select count(*) from public.admin_reports() where content_name is null) = 4);
reset role; select set_config('request.jwt.claim.sub', '', false) \g /dev/null
