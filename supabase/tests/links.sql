-- Modération, lot 4 : liens d'inscription et validation des événements.
reset role; update public.app_limits set value = 1 where key = 'events_review';
insert into auth.users (id, email) values ('a0000000-0000-0000-0000-00000000000a', 'auteur@test.fr'), ('b0000000-0000-0000-0000-00000000000b', 'lecteur@test.fr'), ('c0000000-0000-0000-0000-00000000000c', 'moderateur@test.fr');
update public.profiles set is_admin = true where id = 'c0000000-0000-0000-0000-00000000000c';
-- envoi tel que le fait le site (upsert)
create function public.t_ev(i text, u text) returns text language sql as $$ select public.t_try(format($q$insert into public.public_events (id, owner_id, name, date, registration_url) values (%L, auth.uid(), 'Trail', '2027-06-01', %L) on conflict (id) do update set name = excluded.name, registration_url = excluded.registration_url$q$, i, u)) $$;
create function public.t_st(i text) returns text language sql security definer as $$ select status from public.public_events where id = i $$;
create function public.t_dec(i text, s text) returns text language sql as $$ select public.t_try(format($q$select public.admin_set_content_status('event', %L, %L, %s, 'Décision prise après examen.')$q$, i, s, case when s in ('hidden', 'removed') then '''autre''' else 'null' end)) $$;
grant execute on function public.t_ev(text, text), public.t_st(text), public.t_dec(text, text) to authenticated;

set role authenticated; select public.t_as('auteur') \g /dev/null
select chk('lien refusé par API directe : ' || u, public.t_ev('lien-ko', u) = '23514') from unnest(array['http://exemple.fr', 'HTTPS://exemple.fr', 'https://127.0.0.1/x', 'https://2130706433', 'https://0x7f.0.0.1', 'https://127.0.0.0x1', 'https://[::1]/x', 'https://user:mdp@exemple.fr', 'https://banque.fr@pirate.fr', 'https://banque.fr\pirate.fr', 'https://localhost', 'https://exemple.fr/a b', 'javascript:alert(1)', '//exemple.fr', 'https://bit.ly./x', 'https://%62it.ly/x']) u;
select chk('raccourcisseur refusé par API directe : ' || u, public.t_ev('lien-ko', u) = 'PT422') from unnest(array['https://bit.ly/abc', 'https://BIT.LY/x', 'https://t.co/x', 'https://www.tinyurl.com/x', 'https://promo.bit.ly/x', 'https://bit.ly:443/x', 'https://is.gd?x']) u;
select chk('aucun de ces envois n''a rien enregistré', public.t_st('lien-ko') is null);
select chk('le nom d''un raccourcisseur ailleurs que dans le domaine est accepté', public.t_ev('ev-1', 'https://orbit.lyon.fr/bit.ly') = 'ok');
select chk('premier événement d''un compte : en attente', public.t_st('ev-1') = 'pending');
select chk('l''auteur voit pourquoi', (select message like 'Premier événement%' and reason is null from public.my_moderation() where content_id = 'ev-1'));
select chk('modifier l''événement en attente ne le publie pas', public.t_ev('ev-1', 'https://inscription.fr/1') = 'ok' and public.t_st('ev-1') = 'pending');
select chk('un deuxième événement attend aussi', public.t_ev('ev-2', '') = 'ok' and public.t_st('ev-2') = 'pending');
select public.t_try($$delete from public.public_events where id = 'ev-2'$$) \g /dev/null
select chk('le supprimer puis le recréer ne le publie pas', public.t_ev('ev-2', '') = 'ok' and public.t_st('ev-2') = 'pending');
select chk('compte ordinaire : compteur, listes internes fermés', public.t_try($$select public.admin_pending_count()$$) = '42501' and public.t_try($$select * from private.link_shorteners$$) = '42501' and public.t_try($$insert into private.trusted_publishers (user_id) values (auth.uid())$$) = '42501');
select chk('parcours et collections : publiés sans attente', public.t_pub('lr-1', 'R') = 'ok');
select chk('(son parcours est bien publié)', (select status from public.public_routes where id = 'lr-1') = 'published');
select public.t_as('lecteur') \g /dev/null
select chk('en attente : invisible des autres comptes', not exists (select 1 from public.public_events where id in ('ev-1', 'ev-2')));

select public.t_as('admin') \g /dev/null
select chk('admin : compte et liste les contenus à valider en premier', public.admin_pending_count() = 2 and (select status from public.admin_contents() limit 1) = 'pending');
select chk('admin : ses propres événements paraissent directement', public.t_ev('ev-admin', 'https://exemple.fr') = 'ok' and public.t_st('ev-admin') = 'published');
select chk('admin : approuve', public.t_dec('ev-1', 'published') = 'ok');
select public.t_as('lecteur') \g /dev/null
select chk('approuvé : visible des autres comptes', exists (select 1 from public.public_events where id = 'ev-1'));

select public.t_as('auteur') \g /dev/null
select chk('après une approbation : les événements suivants paraissent directement', public.t_ev('ev-3', 'https://inscription.fr/3') = 'ok' and public.t_st('ev-3') = 'published');
select chk('changer la page sur le même site : toujours publié', public.t_ev('ev-1', 'https://www.inscription.fr/autre') = 'ok' and public.t_st('ev-1') = 'published');
select chk('retirer le lien : toujours publié', public.t_ev('ev-1', '') = 'ok' and public.t_st('ev-1') = 'published');
select chk('le remplacer ensuite par un autre site : en attente', public.t_ev('ev-1', 'https://pirate.fr/1') = 'ok' and public.t_st('ev-1') = 'pending');
select chk('remettre l''ancien site ne suffit pas : l''admin décide', public.t_ev('ev-1', 'https://inscription.fr/1') = 'ok' and public.t_st('ev-1') = 'pending');
select chk('changement de site sur un événement jamais examiné : en attente', public.t_ev('ev-3', 'https://sous.inscription.fr/3') = 'ok' and public.t_st('ev-3') = 'pending');
select public.t_as('admin') \g /dev/null
select public.t_dec('ev-1', 'published'), public.t_dec('ev-3', 'published') \g /dev/null
select public.t_as('auteur') \g /dev/null
select public.t_try($$delete from public.public_events where id = 'ev-1'$$) \g /dev/null
select chk('supprimer puis recréer avec un autre site : en attente', public.t_ev('ev-1', 'https://pirate.fr/1') = 'ok' and public.t_st('ev-1') = 'pending');
select public.t_try($$delete from public.public_events where id = 'ev-3'$$) \g /dev/null
select chk('recréer avec le site approuvé : publié', public.t_ev('ev-3', 'https://sous.inscription.fr/3') = 'ok' and public.t_st('ev-3') = 'published');

select public.t_as('admin') \g /dev/null
select public.t_dec('ev-3', 'hidden') \g /dev/null
select public.t_as('auteur') \g /dev/null
select chk('après un contenu masqué : le prochain événement attend de nouveau', public.t_ev('ev-4', '') = 'ok' and public.t_st('ev-4') = 'pending');
select chk('un contenu masqué reste masqué quand son lien change', public.t_ev('ev-3', 'https://ailleurs.fr') = 'ok' and public.t_st('ev-3') = 'hidden');
select public.t_as('admin') \g /dev/null
select public.t_dec('ev-4', 'published') \g /dev/null
select public.t_as('lecteur') \g /dev/null
select public.report_content('event', 'ev-4', 'erreur') \g /dev/null
select public.report_content('route', 'lr-1', 'contenu_inapproprie') \g /dev/null
select public.t_as('admin') \g /dev/null
select public.admin_set_report_state(id, 'traite') from public.admin_reports() where content_id = 'ev-4' \g /dev/null
select public.t_as('auteur') \g /dev/null
select chk('simple erreur signalée : la confiance reste', public.t_ev('ev-5', '') = 'ok' and public.t_st('ev-5') = 'published');
select public.t_as('admin') \g /dev/null
select public.admin_set_report_state(id, 'traite') from public.admin_reports() where content_id = 'lr-1' \g /dev/null
select public.t_as('auteur') \g /dev/null
select chk('signalement fondé : le prochain événement attend', public.t_ev('ev-6', '') = 'ok' and public.t_st('ev-6') = 'pending');

reset role; update public.app_limits set value = 0 where key = 'events_review'; insert into private.link_shorteners (host) values ('court.exemple');
set role authenticated;
select chk('réglage à 0 : publication directe, liens toujours contrôlés', public.t_ev('ev-7', 'https://a.fr') = 'ok' and public.t_st('ev-7') = 'published' and public.t_ev('ev-8', 'https://bit.ly/x') = 'PT422');
select chk('raccourcisseur ajouté dans la base : refusé aussitôt', public.t_ev('ev-8', 'https://court.exemple/x') = 'PT422');
reset role; delete from auth.users where id in ('a0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000b', 'c0000000-0000-0000-0000-00000000000c');
select set_config('request.jwt.claim.sub', '', false) \g /dev/null
