-- Modération, lot 3 : journal, listes de l'administrateur, présentation vidée, double authentification (prête, non exigée).
reset role;
insert into auth.users (id, email) values ('a0000000-0000-0000-0000-00000000000a', 'auteur@test.fr'), ('b0000000-0000-0000-0000-00000000000b', 'lecteur@test.fr');
update public.profiles set username = 'alice.trail', first_name = 'Prenomsecret' where id = 'a0000000-0000-0000-0000-00000000000a';
create table public.t_mark as select coalesce(max(id), 0) id from private.moderation_log; grant select on public.t_mark to authenticated;
create function public.t_log() returns text language sql as $$ select coalesce(string_agg(l.action || ':' || coalesce(l.content_id, '-'), ' ' order by l.id), '') from public.admin_log() l where l.id > (select id from public.t_mark) $$;
grant execute on function public.t_log() to authenticated;
select chk('journal : les actions des essais précédents y sont déjà', (select count(*) from private.moderation_log) > 5);

set role authenticated; select public.t_as('auteur') \g /dev/null
select chk('(préparation) l''auteur publie', (select count(*) from generate_series(1, 4) g where public.t_pub('pan-' || g, 'Pan ' || g) = 'ok') = 4 and public.t_try($$insert into public.public_events (id, owner_id, name, date) values ('pan-ev', auth.uid(), 'Trail 100%', '2027-06-01')$$) = 'ok');
select chk('(préparation) l''auteur remplit sa présentation', public.t_try($$update public.profiles set bio = 'Texte à retirer' where id = auth.uid()$$) = 'ok');
select chk('compte ordinaire : aucune fonction du panel', public.t_try($$select public.admin_contents()$$) = '42501' and public.t_try($$select public.admin_members('alice')$$) = '42501' and public.t_try($$select public.admin_log()$$) = '42501' and public.t_try($$select public.admin_mfa_required()$$) = '42501' and public.t_try($$select public.admin_clear_bio(auth.uid(), 'autre', 'phrase assez longue')$$) = '42501');
select chk('compte ordinaire : même en appelant le schéma privé', public.t_try($$select private.admin_contents(null, '', null)$$) = '42501' and public.t_try($$select private.admin_members('alice')$$) = '42501' and public.t_try($$select private.admin_log(null)$$) = '42501' and public.t_try($$select private.log_moderation('masquer', 'route', 'x', null, null, '')$$) = '42501' and public.t_try($$select private.purge_moderation_log()$$) = '42501');
select chk('compte ordinaire : tables du journal et des présentations fermées', public.t_try($$select * from private.moderation_log$$) = '42501' and public.t_try($$insert into private.moderation_log (action, kind) values ('masquer', 'route')$$) = '42501' and public.t_try($$select * from private.profile_moderation$$) = '42501');
select public.t_as('lecteur') \g /dev/null
select chk('(préparation) signalement du parcours', public.t_try($$select public.report_content('route', 'pan-1', 'erreur', 'Message privé du signalement')$$) = 'ok');
reset role; set role anon; select public.t_as('') \g /dev/null
select chk('visiteur : aucune fonction du panel', public.t_try($$select public.admin_contents()$$) = '42501' and public.t_try($$select public.admin_members('alice')$$) = '42501' and public.t_try($$select public.admin_log()$$) = '42501' and public.t_try($$select public.my_profile_notice()$$) = '42501');

reset role; set role authenticated; select public.t_as('admin') \g /dev/null
select chk('contenus : liste des trois types, auteur et signalements', (select owner = 'alice.trail' and status = 'published' and reports = 1 and name = 'Pan 1' from public.admin_contents() where content_id = 'pan-1') and exists (select 1 from public.admin_contents() where kind = 'event' and content_id = 'pan-ev'));
select chk('contenus : recherche par nom, « % » pris au pied de la lettre', (select count(*) from public.admin_contents(null, 'pan ')) = 4 and (select string_agg(content_id, ',') from public.admin_contents(null, '100%')) = 'pan-ev' and (select count(*) from public.admin_contents(null, '%pan%')) = 0);
select chk('contenus : filtre par compte', (select count(*) from public.admin_contents(null, '', 'a0000000-0000-0000-0000-00000000000a')) = 5);
select chk('actions : masquer, mettre en attente, rejeter, approuver', public.t_try($$select public.admin_set_content_status('route', 'pan-1', 'hidden', 'autre', 'Masqué pour vérification.')$$) = 'ok'
  and public.t_try($$select public.admin_set_content_status('route', 'pan-2', 'pending')$$) = 'ok' and public.t_try($$select public.admin_set_content_status('route', 'pan-2', 'removed', 'autre', 'Refusé après examen.')$$) = 'ok'
  and public.t_try($$select public.admin_set_content_status('event', 'pan-ev', 'pending')$$) = 'ok' and public.t_try($$select public.admin_set_content_status('event', 'pan-ev', 'published')$$) = 'ok');
select chk('masquer traite les signalements en attente du contenu', public.t_scalar($$select state from public.admin_reports() where content_id = 'pan-1'$$) = 'traite');
select chk('contestation ouverte, close, puis rétabli et retiré', public.t_try($$select public.admin_set_contested('route', 'pan-1', true)$$) = 'ok' and public.t_try($$select public.admin_set_contested('route', 'pan-1', false)$$) = 'ok' and public.t_try($$select public.admin_set_content_status('route', 'pan-1', 'published')$$) = 'ok' and public.t_try($$select public.admin_set_content_status('route', 'pan-3', 'removed', 'autre', 'Retiré du site public.')$$) = 'ok');
select chk('journal : chaque action, dans l''ordre, avec le bon verbe', public.t_log() = 'masquer:pan-1 signalement_traite:pan-1 mettre_en_attente:pan-2 rejeter:pan-2 mettre_en_attente:pan-ev approuver:pan-ev contestation_ouverte:pan-1 contestation_close:pan-1 retablir:pan-1 retirer:pan-3');
select chk('journal : date, auteur de l''action, compte visé, motif et phrase', (select actor = 'c0000000' and subject = 'alice.trail' and reason = 'autre' and message = 'Retiré du site public.' and at <= now() from public.admin_log() limit 1));
select chk('journal : ni l''auteur ni le texte d''un signalement', not exists (select 1 from public.admin_log() where message like '%privé%' or (action like 'signalement%' and subject is not null)));
select chk('une action refusée ne laisse aucune trace', public.t_try($$select public.admin_set_content_status('route', 'inconnu', 'hidden', 'autre', 'phrase assez longue')$$) = 'P0002' and public.t_log() not like '%inconnu%');
select chk('journal : pages de 50, plus anciennes avec p_before', (select count(*) from public.admin_log((select min(id) from public.admin_log()))) = 0 or (select max(id) from public.admin_log((select min(id) from public.admin_log()))) < (select min(id) from public.admin_log()));
select chk('admin : ne modifie ni n''efface le journal par l''API', public.t_try($$update private.moderation_log set message = ''$$) = '42501' and public.t_try($$delete from private.moderation_log$$) = '42501');

select chk('comptes : par identifiant, repère court ou e-mail exact', (select count(*) from public.admin_members('ALICE')) = 1 and (select count(*) from public.admin_members('a0000000')) = 1 and (select count(*) from public.admin_members('auteur@test.fr')) = 1);
select chk('comptes : ni morceau d''e-mail, ni prénom, ni recherche trop courte', (select count(*) from public.admin_members('auteur@')) = 0 and (select count(*) from public.admin_members('prenomsecret')) = 0 and public.t_try($$select public.admin_members('al')$$) = '22023');
select chk('comptes : e-mail, prénom et nom jamais renvoyés', (select m::text not like '%test.fr%' and m::text not like '%Prenomsecret%' from public.admin_members('alice') m));
select chk('comptes : compteurs', (select published = 3 and moderated = 2 and reports_received = 1 and not is_admin from public.admin_members('alice')));

select chk('présentation : motif, phrase et compte vérifiés', public.t_try($$select public.admin_clear_bio('a0000000-0000-0000-0000-00000000000a', null, 'phrase assez longue')$$) = '22023' and public.t_try($$select public.admin_clear_bio('a0000000-0000-0000-0000-00000000000a', 'autre', 'court')$$) = '22023' and public.t_try($$select public.admin_clear_bio(gen_random_uuid(), 'autre', 'phrase assez longue')$$) = 'P0002');
select chk('présentation vidée', public.t_try($$select public.admin_clear_bio('a0000000-0000-0000-0000-00000000000a', 'contenu_inapproprie', 'Présentation contraire à la charte.')$$) = 'ok');
select chk('présentation : vide, identifiant inchangé, déjà vide refusé', (select bio = '' and username = 'alice.trail' from public.admin_members('alice')) and public.t_try($$select public.admin_clear_bio('a0000000-0000-0000-0000-00000000000a', 'autre', 'phrase assez longue')$$) = '22023');
select public.t_as('auteur') \g /dev/null
select chk('l''auteur lit le motif et la phrase, sans savoir qui a décidé', (select n::text like '%contraire à la charte%' and n::text not like '%c0000000%' from public.my_profile_notice() n));
select public.t_try($$update public.profiles set bio = '  texte À retirer ' where id = auth.uid()$$) \g /dev/null
select chk('le texte retiré ne revient pas', (select bio from public.profiles where id = auth.uid()) = '');
select public.t_try($$update public.profiles set bio = 'Un autre texte' where id = auth.uid()$$) \g /dev/null
select chk('un autre texte reste possible', (select bio from public.profiles where id = auth.uid()) = 'Un autre texte');
select public.t_as('lecteur') \g /dev/null
select chk('un autre compte ne lit pas cette décision', (select count(*) from public.my_profile_notice()) = 0);

-- Double authentification
select public.t_as('admin') \g /dev/null
select chk('2FA : non exigée par défaut, l''admin modère avec son mot de passe', public.admin_mfa_required() = false and public.t_try($$select public.admin_contents()$$) = 'ok');
reset role;
update public.app_limits set value = 1 where key = 'moderation_require_mfa' and exists (select 1 from auth.mfa_factors f join public.profiles p on p.id = f.user_id where p.is_admin and f.status = 'verified');
select chk('2FA : l''activation ne prend pas sans appareil validé (pas d''enfermement dehors)', (select value from public.app_limits where key = 'moderation_require_mfa') = 0);
insert into auth.mfa_factors (user_id, status) values ('c0000000-0000-0000-0000-00000000000c', 'verified');
update public.app_limits set value = 1 where key = 'moderation_require_mfa' and exists (select 1 from auth.mfa_factors f join public.profiles p on p.id = f.user_id where p.is_admin and f.status = 'verified');
set role authenticated;
select set_config('request.jwt.claims', '{"aal":"aal1"}', false) \g /dev/null
select chk('2FA exigée, sans code : toutes les actions et lectures admin refusées', public.t_try($$select public.admin_contents()$$) = '42501' and public.t_try($$select public.admin_members('alice')$$) = '42501' and public.t_try($$select public.admin_log()$$) = '42501' and public.t_try($$select public.admin_reports()$$) = '42501' and public.t_try($$select public.admin_report_count()$$) = '42501' and public.t_try($$select public.admin_set_report_state(1, 'traite')$$) = '42501'
  and public.t_try($$select public.admin_set_content_status('route', 'pan-4', 'pending')$$) = '42501' and public.t_try($$select public.admin_set_contested('route', 'pan-3', true)$$) = '42501' and public.t_try($$select public.admin_clear_bio('a0000000-0000-0000-0000-00000000000a', 'autre', 'phrase assez longue')$$) = '42501');
select chk('2FA exigée, sans code : l''écran Sécurité peut encore le dire', public.admin_mfa_required());
select set_config('request.jwt.claims', '{"aal":"aal2"}', false) \g /dev/null
select chk('2FA exigée, avec code : l''admin modère', public.t_try($$select public.admin_set_content_status('route', 'pan-4', 'pending')$$) = 'ok');
select public.t_as('lecteur') \g /dev/null
select chk('un code valide ne donne aucun droit à un compte ordinaire', public.t_try($$select public.admin_contents()$$) = '42501');
reset role; update public.app_limits set value = 0 where key = 'moderation_require_mfa'; select set_config('request.jwt.claims', '', false) \g /dev/null
set role authenticated; select public.t_as('admin') \g /dev/null
select chk('2FA : réglage remis à 0 (téléphone perdu), l''admin modère de nouveau', public.t_try($$select public.admin_contents()$$) = 'ok');

-- Ajout seul, même avec tous les droits sur la base
reset role;
select chk('journal : modification, effacement et vidage refusés au propriétaire de la base', public.t_try($$update private.moderation_log set action = 'approuver'$$) = '42501' and public.t_try($$update private.moderation_log set at = now() - interval '2 years'$$) = '42501' and public.t_try($$update private.moderation_log set subject_id = 'b0000000-0000-0000-0000-00000000000b'$$) = '42501' and public.t_try($$delete from private.moderation_log$$) = '42501' and public.t_try($$truncate private.moderation_log$$) = '42501');
update private.content_moderation set purge_at = now() - interval '1 day' where content_id = 'pan-3';
select private.purge_moderated() \g /dev/null
select chk('journal : la suppression définitive est inscrite, sans auteur', exists (select 1 from private.moderation_log where action = 'suppression_definitive' and content_id = 'pan-3' and actor_id is null));
set role authenticated;
select chk('contenus : une décision survit au contenu supprimé et peut être levée', (select name is null and purged and status = 'removed' from public.admin_contents() where content_id = 'pan-3') and public.t_try($$select public.admin_set_content_status('route', 'pan-3', 'published')$$) = 'ok');
select chk('contenus : décision levée, plus rien à afficher', not exists (select 1 from public.admin_contents() where content_id = 'pan-3'));
reset role;
insert into private.moderation_log (at, action, kind, content_id) values (now() - interval '13 months', 'masquer', 'route', 'vieux'), (now() - interval '11 months', 'masquer', 'route', 'recent');
update private.profile_moderation set decided_at = now() - interval '13 months';
select chk('purge : seules les lignes de plus de 12 mois partent', private.purge_moderation_log() = 1);
select chk('purge : la ligne récente reste, la décision de profil échue est partie', not exists (select 1 from private.moderation_log where content_id = 'vieux') and exists (select 1 from private.moderation_log where content_id = 'recent') and not exists (select 1 from private.profile_moderation));
delete from auth.users where id = 'a0000000-0000-0000-0000-00000000000a';
select chk('compte supprimé : ses lignes restent, sans identité ni phrase', exists (select 1 from private.moderation_log where content_id = 'pan-1' and action = 'masquer' and subject_id is null and message = '' and reason = 'autre') and not exists (select 1 from private.moderation_log l where l::text like '%a0000000-0000%'));
delete from auth.users where id = 'c0000000-0000-0000-0000-00000000000c';
select chk('compte de l''admin supprimé : ses actions restent au journal', exists (select 1 from private.moderation_log where content_id = 'pan-1' and action = 'masquer' and actor_id is null));
delete from auth.users where id = 'b0000000-0000-0000-0000-00000000000b';
select set_config('request.jwt.claim.sub', '', false) \g /dev/null
