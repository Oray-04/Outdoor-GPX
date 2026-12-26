-- Modération : tâche quotidienne de purge, chaque durée essayée juste avant et juste après l'échéance.
reset role;
insert into auth.users (id, email) values ('a0000000-0000-0000-0000-00000000000a', 'auteur@test.fr'), ('b0000000-0000-0000-0000-00000000000b', 'lecteur@test.fr'), ('c0000000-0000-0000-0000-00000000000c', 'moderateur@test.fr');
update public.profiles set is_admin = true where id = 'c0000000-0000-0000-0000-00000000000c';
select chk('programmée une seule fois, tous les jours', (select count(*) = 1 and bool_and(schedule = '17 3 * * *' and command = 'select private.run_purges()') from cron.job where jobname = 'crete-moderation-purges'));
set role authenticated; select public.t_as('auteur') \g /dev/null
select chk('(préparation) publications', (select count(*) from generate_series(1, 4) g where public.t_pub('pur-' || g, 'P') = 'ok') = 4);
select chk('compte ordinaire : ni lancer, ni lire l''état, ni toucher à la programmation', public.t_try($$select private.run_purges()$$) = '42501' and public.t_try($$select public.admin_purge_status()$$) = '42501' and public.t_try($$select * from private.purge_runs$$) = '42501' and public.t_try($$select cron.schedule('x', '* * * * *', 'select 1')$$) = '42501');
select public.t_as('admin') \g /dev/null
select chk('admin : jamais lancée = aucun état', public.admin_purge_status() is null);
select public.admin_set_content_status('route', 'pur-' || g, 'hidden', 'autre', 'Phrase assez longue.') from generate_series(1, 3) g \g /dev/null
select public.admin_set_contested('route', 'pur-3', true) \g /dev/null
reset role; truncate private.purge_runs;
update private.content_moderation set purge_at = now() + interval '1 minute' where content_id = 'pur-1'; update private.content_moderation set purge_at = now() - interval '1 minute' where content_id in ('pur-2', 'pur-3');
delete from public.content_reports;
insert into public.content_reports (reporter_id, kind, content_id, reason, state, created_at, handled_at) values
  ('b0000000-0000-0000-0000-00000000000b', 'route', 'pr-ancien', 'autre', 'traite', now() - interval '8 months', now() - interval '6 months 1 day'), ('b0000000-0000-0000-0000-00000000000b', 'route', 'pr-recent', 'autre', 'rejete', now() - interval '8 months', now() - interval '5 months 25 days'),
  ('b0000000-0000-0000-0000-00000000000b', 'route', 'pr-ouvert', 'autre', 'nouveau', now() - interval '2 years', null);
insert into private.moderation_log (action, kind, content_id, at) values ('masquer', 'route', 'pj-ancien', now() - interval '12 months 1 day'), ('masquer', 'route', 'pj-recent', now() - interval '11 months 25 days');
insert into private.account_warnings (user_id, reason, message, created_at) values ('b0000000-0000-0000-0000-00000000000b', 'autre', 'Avertissement ancien', now() - interval '12 months 1 day'), ('b0000000-0000-0000-0000-00000000000b', 'autre', 'Avertissement récent', now() - interval '11 months 25 days');
insert into private.banned_emails values ('echue', now() - interval '1 minute'), ('valable', now() + interval '1 day');
delete from private.signup_blocklist; insert into private.signup_blocklist (kind, value, expires_at) values ('email', 'echue@test.fr', now() - interval '1 minute'), ('domain', 'echu.example', now() - interval '1 minute'), ('ip', '198.51.100.9', now() - interval '1 minute'), ('email', 'valable@test.fr', now() + interval '1 day');

select private.run_purges() as res \gset
select chk('aucune erreur, les cinq purges ont tourné', (select ok and (select count(*) from jsonb_object_keys(result)) = 5 from private.purge_runs));
select chk('contenus : échu supprimé ; non échu, contesté et publié gardés', (select string_agg(id, ' ' order by id) from public.public_routes where id like 'pur-%') = 'pur-1 pur-3 pur-4');
select chk('signalements : traité depuis plus de 6 mois effacé ; plus récent et non traité gardés', (select string_agg(content_id, ' ' order by content_id) from public.content_reports) = 'pr-ouvert pr-recent');
select chk('journal : plus de 12 mois effacé', not exists (select 1 from private.moderation_log where content_id = 'pj-ancien') and exists (select 1 from private.moderation_log where content_id = 'pj-recent'));
select chk('avertissements : plus de 12 mois effacés', (select string_agg(message, ' ') from private.account_warnings) = 'Avertissement récent');
select chk('empreintes : échue effacée', (select string_agg(fingerprint, ' ') from private.banned_emails) = 'valable');
select chk('la suppression définitive est inscrite au journal', exists (select 1 from private.moderation_log where action = 'suppression_definitive' and content_id = 'pur-2' and actor_id is null));
select chk('liste de refus : adresse, domaine et IP échus effacés, le reste gardé', (select string_agg(value, ' ') from private.signup_blocklist) = 'valable@test.fr');
set role authenticated; select public.t_as('auteur') \g /dev/null
select chk('compte ordinaire : ne peut pas purger la liste de refus', public.t_try($$select private.purge_signup_blocklist()$$) = '42501');
select chk('un contenu purgé ne peut pas être republié', public.t_pub('pur-2', 'Retour') = 'PT403');
select public.t_as('admin') \g /dev/null
select chk('admin : voit le dernier passage', (public.admin_purge_status() ->> 'ok')::boolean and not (public.admin_purge_status() ->> 'late')::boolean);
reset role;
update private.purge_runs set at = now() - interval '3 days';
set role authenticated; select chk('admin : prévenu si la tâche ne tourne plus', (public.admin_purge_status() ->> 'late')::boolean);
reset role;
alter function private.purge_reports() rename to purge_reports_x; insert into private.banned_emails values ('echue', now() - interval '1 minute');
select private.run_purges() as res \gset
select chk('une purge en échec n''arrête pas les autres, et l''échec est visible', (select not ok and result ->> 'purge_reports' like 'erreur%' and (result ->> 'purge_sanctions')::int = 1 from private.purge_runs order by at desc limit 1));
alter function private.purge_reports_x() rename to purge_reports;
-- le vrai pg_cron, s'il est là, déclenche la tâche tout seul (essai toutes les secondes)
select exists (select 1 from pg_extension where extname = 'pg_cron') as vrai \gset
\if :vrai
truncate private.purge_runs;
select cron.schedule('essai', '1 seconds', 'select private.run_purges()') \g /dev/null
select pg_sleep(6) \g /dev/null
select chk('pg_cron réel : la tâche se lance seule et réussit', (select count(*) >= 1 and bool_and(ok) from private.purge_runs));
select cron.unschedule('essai') \g /dev/null
\endif
delete from auth.users where id in ('a0000000-0000-0000-0000-00000000000a', 'b0000000-0000-0000-0000-00000000000b', 'c0000000-0000-0000-0000-00000000000c');
select set_config('request.jwt.claim.sub', '', false) \g /dev/null
