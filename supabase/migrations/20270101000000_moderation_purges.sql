-- Modération : purges quotidiennes programmées dans la base (pg_cron, gratuit).
-- CETTE MIGRATION ACTIVE LES SUPPRESSIONS AUTOMATIQUES : à appliquer seule, en dernier, après un accord séparé.
--   contenus masqués ou retirés : 30 jours ; signalements traités : 6 mois ; journal et avertissements : 12 mois ;
--   empreintes d'adresses bannies et liste de refus des inscriptions : à leur échéance (12 mois). Durées réglables dans public.app_limits.
-- Voir ce qui serait supprimé AVANT d'appliquer : docs/securite.md, « Purges programmées ».

-- 1) Tâche unique : chaque purge est isolée, l'échec de l'une n'empêche pas les autres ──
create table private.purge_runs (
  at     timestamptz primary key default clock_timestamp(),
  ok     boolean not null,
  result jsonb not null        -- nombre de lignes supprimées par purge, ou « erreur : ... » ; aucune donnée personnelle
);
alter table private.purge_runs enable row level security;
revoke all on private.purge_runs from public, anon, authenticated;

create function private.run_purges() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f text; n int; res jsonb := '{}'; good boolean := true;
begin
  foreach f in array array['purge_moderated', 'purge_reports', 'purge_moderation_log', 'purge_sanctions', 'purge_signup_blocklist'] loop
    begin
      execute format('select private.%I()', f) into n;
      res := res || jsonb_build_object(f, n);
    exception when others then
      good := false; res := res || jsonb_build_object(f, 'erreur : ' || sqlstate);
    end;
  end loop;
  insert into private.purge_runs (ok, result) values (good, res);
  delete from private.purge_runs where at < now() - interval '90 days';
  return res;
end $$;

-- 2) L'administrateur voit si la tâche tourne vraiment ────────────────────────
create function private.admin_purge_status() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform private.require_moderator();
  return (select jsonb_build_object('at', r.at, 'ok', r.ok, 'late', r.at < now() - interval '2 days') from private.purge_runs r order by r.at desc limit 1);
end $$;
create function public.admin_purge_status() returns jsonb language sql stable security invoker set search_path = '' as $$ select private.admin_purge_status() $$;

revoke all on function private.run_purges(), private.admin_purge_status(), public.admin_purge_status() from public, anon, authenticated;
grant execute on function private.admin_purge_status(), public.admin_purge_status() to authenticated;  -- refuse en interne tout autre compte

-- 3) Programmation : tous les jours à 3 h 17 (UTC). Même nom = remplacement, jamais de doublon ──
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('crete-moderation-purges', '17 3 * * *', 'select private.run_purges()');

-- Suspendre les purges :  select cron.unschedule('crete-moderation-purges');
-- Retour arrière : la ligne ci-dessus, puis drop function public.admin_purge_status(), private.admin_purge_status(), private.run_purges() ; drop table private.purge_runs ;
--   drop extension pg_cron (seulement si aucune autre tâche ne l'utilise). Les lignes déjà supprimées ne reviennent pas.
