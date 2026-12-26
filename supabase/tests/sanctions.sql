-- Modération, lot 5 : avertissement, suspension, bannissement, réactivation.
reset role; update public.app_limits set value = 0 where key = 'events_review'; update public.app_limits set value = 1 where key = 'signup_email';
insert into auth.users (id, email, last_sign_in_at) values ('a0000000-0000-0000-0000-00000000000a', 'Jean.Mechant+x@gmail.com', now()), ('b0000000-0000-0000-0000-00000000000b', 'lecteur@test.fr', now()), ('c0000000-0000-0000-0000-00000000000c', 'moderateur@test.fr', now());
update public.profiles set is_admin = true where id = 'c0000000-0000-0000-0000-00000000000c';
create function public.t_san(a text, r text default 'autre', u text default 'a0000000-0000-0000-0000-00000000000a') returns text language sql as $$ select public.t_try(format($q$select public.admin_sanction(%L, %L, %L, 'Explication de la décision.')$q$, u, a, r)) $$;
create function public.t_doc(i text) returns text language sql as $$ select public.t_try(format($q$insert into public.documents (owner_id, kind, id, data, updated_at) values (auth.uid(), 'favorites', %L, '{}', now()) on conflict (owner_id, kind, id) do update set data = excluded.data$q$, i)) $$;
create function public.t_hook(m text) returns text language sql security definer set search_path = '' as $$ select coalesce(private.before_user_created(jsonb_build_object('user', jsonb_build_object('email', m, 'app_metadata', jsonb_build_object('provider', 'email')), 'metadata', '{}'::jsonb)) #>> '{error,message}', 'ok') $$;
create function public.t_prints() returns bigint language sql security definer as $$ select count(*) from private.banned_emails $$;
grant execute on function public.t_san(text, text, text), public.t_doc(text) to authenticated; revoke execute on function public.t_hook(text) from public;
truncate private.signup_log; insert into public.app_limits (key, value) values ('signups_per_hour', 1000), ('signups_per_domain_hour', 1000) on conflict (key) do update set value = 1000;
select public.t_as('lecteur') \g /dev/null
insert into public.public_routes (id, owner_id, name, sport, distance_m, geom) values ('san-autre', 'b0000000-0000-0000-0000-00000000000b', 'Autre', 'trail', 1, 'SRID=4326;LINESTRING Z (6 45 0, 6.1 45.1 10)');

select chk('clé HMAC : tirée au sort, dans le coffre, 64 caractères', (select char_length(decrypted_secret) = 64 from vault.decrypted_secrets where name = 'moderation_email_key'));
select chk('empreinte : la même pour les variantes d''une adresse, différente d''un simple hash', private.email_fingerprint('jeanmechant@gmail.com') = private.email_fingerprint('Jean.Mechant+x@gmail.com') and private.email_fingerprint('jeanmechant@gmail.com') <> encode(sha256('jeanmechant@gmail.com'), 'hex'));
select chk('règles restrictives : 3 par table, sur les 5 tables écrites par les utilisateurs', (select count(*) = 15 and count(distinct tablename) = 5 from pg_policies where permissive = 'RESTRICTIVE' and policyname like '%\_active\_%' and roles = '{authenticated}'));
select chk('aucune autre table modifiable par un compte, hormis son profil', not exists (select 1 from information_schema.role_table_grants g where g.table_schema = 'public' and g.grantee in ('anon', 'authenticated') and g.privilege_type in ('INSERT', 'UPDATE', 'DELETE') and g.table_name not in ('documents', 'public_routes', 'public_events', 'public_collections', 'content_reports', 'profiles')));

set role authenticated; select public.t_as('auteur') \g /dev/null
select chk('(préparation) données privées et publication', public.t_doc('s1') = 'ok' and public.t_pub('san-1', 'S') = 'ok');
select chk('compte ordinaire : aucune sanction, tables fermées', public.t_san('suspendre', 'autre', 'b0000000-0000-0000-0000-00000000000b') = '42501' and public.t_try($$select * from private.account_sanctions$$) = '42501' and public.t_try($$select * from private.banned_emails$$) = '42501' and public.t_try($$insert into private.account_warnings (user_id, reason, message) values (auth.uid(), 'autre', 'Phrase assez longue')$$) = '42501');
select chk('compte ordinaire : ni empreinte, ni coffre, ni hook', public.t_try($$select private.email_fingerprint('a@b.fr')$$) = '42501' and public.t_try($$select * from vault.decrypted_secrets$$) = '42501' and public.t_try($$select private.before_user_created('{}')$$) = '42501' and public.t_try($$select private.before_user_created_rules('{}')$$) = '42501' and public.t_try($$select private.unblock_email('a@b.fr')$$) = '42501');
reset role; set role anon; select public.t_as('') \g /dev/null
select chk('visiteur : ni sanction, ni état de compte', public.t_try($$select public.admin_sanction(null, 'bannir')$$) = '42501' and public.t_try($$select public.my_account_status()$$) = '42501');

reset role; set role authenticated; select public.t_as('admin') \g /dev/null
select chk('admin : motif et phrase obligatoires', public.t_try($$select public.admin_sanction('a0000000-0000-0000-0000-00000000000a', 'suspendre', 'autre', 'court')$$) = '22023' and public.t_try($$select public.admin_sanction('a0000000-0000-0000-0000-00000000000a', 'suspendre', null, 'Phrase assez longue')$$) = '22023' and public.t_san('autre action') = '22023');
select chk('admin : ni lui-même, ni un autre administrateur, ni un compte inconnu', public.t_san('suspendre', 'autre', 'c0000000-0000-0000-0000-00000000000c') = '22023' and public.t_san('bannir', 'autre', 'd0000000-0000-0000-0000-00000000000d') = 'P0002');
select chk('admin : réactiver un compte non suspendu est refusé', public.t_san('reactiver') = '22023');
select chk('admin : avertit', public.t_san('avertir', 'lien_frauduleux') = 'ok');
select public.t_as('auteur') \g /dev/null
select chk('averti : lit l''avertissement et peut toujours écrire', public.my_account_status() -> 'sanction' = 'null' and public.my_account_status() #>> '{warnings,0,reason}' = 'lien_frauduleux' and public.t_doc('s2') = 'ok');
select public.t_as('admin') \g /dev/null
select chk('admin : suspend', public.t_san('suspendre', 'contenu_inapproprie') = 'ok');
select chk('admin : voit la sanction et l''avertissement dans la recherche', (select sanction = 'suspended' and sanction_reason = 'contenu_inapproprie' and jsonb_array_length(warnings) = 1 from public.admin_members('a0000000')));

select public.t_as('auteur') \g /dev/null
select chk('suspendu : ajout privé refusé', public.t_doc('s3') = 'PT403');
select chk('suspendu : modification privée refusée', public.t_try($$update public.documents set deleted = true where id = 's1'$$) = 'PT403');
select chk('suspendu : suppression privée refusée', public.t_try($$delete from public.documents where id = 's1'$$) = 'PT403');
select chk('suspendu : publication, modification et retrait refusés', public.t_pub('san-2', 'S') = 'PT403' and public.t_pub('san-1', 'S') = 'PT403' and public.t_try($$update public.public_routes set name = 'X' where id = 'san-1'$$) = 'PT403' and public.t_try($$delete from public.public_routes where id = 'san-1'$$) = 'PT403');
select chk('suspendu : événement et collection refusés', public.t_try($$insert into public.public_events (id, owner_id, name, date) values ('san-e', auth.uid(), 'E', '2027-06-01')$$) = 'PT403' and public.t_try($$insert into public.public_collections (id, owner_id, title) values ('san-c', auth.uid(), 'C')$$) = 'PT403');
select chk('suspendu : signalement refusé', public.t_try($$select public.report_content('route', 'san-autre', 'autre', 'x')$$) = 'PT403');
select chk('suspendu : présentation et nom affiché refusés', public.t_try($$update public.profiles set bio = 'x' where id = auth.uid()$$) = 'PT403' and public.t_try($$update public.profiles set display_name = 'x' where id = auth.uid()$$) = 'PT403');
select chk('suspendu : ne lève pas sa suspension', public.t_san('reactiver') = '42501' and public.t_try($$delete from private.account_sanctions$$) = '42501');
select chk('suspendu : lit ses données', (select count(*) from public.documents where owner_id = auth.uid()) >= 2);
select chk('suspendu : corrige son identité', public.t_try($$update public.profiles set first_name = 'Jean', username = 'jean.corrige' where id = auth.uid()$$) = 'ok');
select chk('suspendu : lit le motif et l''explication, pas qui a décidé', public.my_account_status() #>> '{sanction,reason}' = 'contenu_inapproprie' and public.my_account_status()::text not like '%c0000000%');
reset role;
drop trigger documents_active on public.documents; drop trigger public_routes_active on public.public_routes; drop trigger public_events_active on public.public_events;
set role authenticated;
select chk('les règles RLS suffisent à elles seules (déclencheur retiré) : ajouts refusés', public.t_doc('s3') = '42501' and public.t_pub('san-2', 'S') = '42501' and public.t_try($$insert into public.public_events (id, owner_id, name, date) values ('san-e', auth.uid(), 'E', '2027-06-01')$$) = '42501');
select public.t_try($$update public.public_routes set name = 'Contournement' where id = 'san-1'$$), public.t_try($$delete from public.public_routes where id = 'san-1'$$), public.t_try($$delete from public.documents where id = 's1'$$) \g /dev/null
select chk('les règles RLS suffisent à elles seules : ni modification ni suppression', (select name from public.public_routes where id = 'san-1') = 'S' and exists (select 1 from public.documents where id = 's1'));
reset role;
create trigger documents_active before insert or update or delete on public.documents for each statement execute function private.refuse_suspended();
create trigger public_routes_active before insert or update or delete on public.public_routes for each statement execute function private.refuse_suspended();
create trigger public_events_active before insert or update or delete on public.public_events for each statement execute function private.refuse_suspended();
set role authenticated; select public.t_as('lecteur') \g /dev/null
select chk('les autres comptes écrivent normalement', public.t_doc('s1') = 'ok' and public.t_try($$select public.report_content('route', 'san-1', 'autre', 'x')$$) = 'ok');
select chk('l''état d''un autre compte reste inconnu', public.my_account_status() = '{"sanction": null, "warnings": []}');
select public.t_as('admin') \g /dev/null
select chk('admin : modère encore les contenus d''un compte suspendu', public.t_try($$select public.admin_set_content_status('route', 'san-1', 'hidden', 'autre', 'Phrase assez longue.')$$) = 'ok');
select chk('admin : réactive', public.t_san('reactiver') = 'ok');
select public.t_as('auteur') \g /dev/null
select chk('réactivé : écrit de nouveau, l''avertissement reste', public.t_doc('s3') = 'ok' and public.t_pub('san-3', 'S') = 'ok' and jsonb_array_length(public.my_account_status() -> 'warnings') = 1);

-- bannissement et réinscription
select public.t_as('admin') \g /dev/null
select chk('admin : bannit', public.t_san('bannir', 'lien_frauduleux') = 'ok');
select chk('admin : un banni ne redevient pas simple suspendu par erreur', public.t_san('suspendre') = '22023');
reset role;
select chk('banni : réinscription refusée, variantes comprises, message neutre', public.t_hook('jeanmechant@gmail.com') like 'Inscription impossible%' and public.t_hook('JEAN.mechant+2@gmail.com') like 'Inscription impossible%');
select chk('banni : les autres adresses s''inscrivent', public.t_hook('quelquun@test.fr') = 'ok');
select chk('banni : seule une empreinte est gardée', (select count(*) = 1 and bool_and(fingerprint ~ '^[0-9a-f]{64}$') from private.banned_emails) and not exists (select 1 from private.signup_blocklist where value like '%mechant%'));
set role authenticated; select public.t_as('admin') \g /dev/null
select chk('admin : lève le bannissement', public.t_san('reactiver') = 'ok');
reset role; select chk('bannissement levé : adresse de nouveau acceptée', public.t_hook('jeanmechant@gmail.com') = 'ok');
set role authenticated; select public.t_as('admin') \g /dev/null
select public.t_san('suspendre') \g /dev/null
select public.t_as('auteur') \g /dev/null
select set_config('request.jwt.claims', json_build_object('amr', json_build_array(json_build_object('method', 'password', 'timestamp', extract(epoch from now())::bigint)))::text, false) \g /dev/null
select chk('suspendu : supprime son compte', public.t_try($$select public.delete_my_account()$$) = 'ok');
reset role;
select chk('compte supprimé : données effacées, sanctions et avertissements compris', not exists (select 1 from auth.users where id = 'a0000000-0000-0000-0000-00000000000a') and not exists (select 1 from public.documents where owner_id = 'a0000000-0000-0000-0000-00000000000a') and not exists (select 1 from private.account_warnings) and not exists (select 1 from private.account_sanctions));
select chk('compte supprimé : le journal garde les actions sans l''identité', (select count(*) >= 5 and bool_and(subject_id is null) from private.moderation_log where action in ('avertir', 'suspendre', 'bannir', 'reactiver')));
select chk('compte sanctionné supprimé : même adresse refusée 12 mois', public.t_hook('jeanmechant@gmail.com') like 'Inscription impossible%' and (select expires_at between now() + interval '11 months' and now() + interval '13 months' from private.banned_emails));
delete from auth.users where id = 'b0000000-0000-0000-0000-00000000000b';
select chk('compte non sanctionné supprimé : aucune empreinte', public.t_prints() = 1);
update private.banned_emails set expires_at = now() - interval '1 second';
select chk('interdiction échue : adresse acceptée même avant la purge', public.t_hook('jeanmechant@gmail.com') = 'ok');
insert into private.account_warnings (user_id, reason, message, created_at) values ('c0000000-0000-0000-0000-00000000000c', 'autre', 'Phrase assez longue', now() - interval '13 months'), ('c0000000-0000-0000-0000-00000000000c', 'autre', 'Phrase assez longue', now() - interval '11 months');
select private.purge_sanctions() as n \gset
select chk('purge : empreinte échue et avertissement de plus de 12 mois', :n = 2 and public.t_prints() = 0 and (select count(*) from private.account_warnings) = 1);
select private.ban_fingerprint(private.email_fingerprint('erreur@test.fr')) \g /dev/null
select chk('interdiction levée à la main', private.unblock_email('Erreur@test.fr') and not private.unblock_email('erreur@test.fr'));
delete from vault.secrets;
insert into auth.users (id, email) values ('a0000000-0000-0000-0000-00000000000a', 'sanscle@test.fr'); insert into private.account_sanctions (user_id, level, reason, message) values ('a0000000-0000-0000-0000-00000000000a', 'suspended', 'autre', 'Phrase assez longue');
select chk('clé absente : le compte sanctionné peut quand même être supprimé', public.t_try($$delete from auth.users where id = 'a0000000-0000-0000-0000-00000000000a'$$) = 'ok');
select private.block_signup('email', 'x@y.fr') \g /dev/null
delete from auth.users where id = 'c0000000-0000-0000-0000-00000000000c'; select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'moderation_email_key', '') \g /dev/null
select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false) \g /dev/null
