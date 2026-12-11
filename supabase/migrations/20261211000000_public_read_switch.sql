-- Crête — lecture des contenus publiés : interrupteur « site privé / site public » (audit de sécurité du 11/12/2026).
--
-- Tant que le site est privé, les parcours, événements et collections publiés, ainsi que les noms et présentations
-- des profils, ne sont lisibles que par les comptes connectés (même en appelant l'API directement avec la clé publique).
-- Le jour de l'ouverture au public, une seule commande suffit (SQL Editor, en administrateur) :
--     update public.app_limits set value = 1 where key = 'public_read';
-- Et pour revenir en privé :
--     update public.app_limits set value = 0 where key = 'public_read';
--
-- La même migration borne la taille des champs publiés qui ne l'étaient pas encore (un site public attire les abus).
-- Les contraintes sont ajoutées « not valid » : elles s'appliquent aux nouvelles écritures sans bloquer sur l'existant.

insert into public.app_limits (key, value, note) values
  ('public_read', 0, '0 = contenus publiés et profils lisibles seulement par les comptes connectés (site privé) ; 1 = lisibles par tous (site public)')
on conflict (key) do nothing;

-- Vrai si le visiteur est connecté, ou si le site est ouvert au public.
create or replace function public.can_read_public() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null or coalesce((select value from public.app_limits where key = 'public_read'), 0) = 1
$$;
revoke execute on function public.can_read_public() from public;
grant execute on function public.can_read_public() to anon, authenticated;

alter policy public_routes_read      on public.public_routes      using ((select public.can_read_public()));
alter policy public_events_read      on public.public_events      using ((select public.can_read_public()));
alter policy public_collections_read on public.public_collections using ((select public.can_read_public()));
alter policy profiles_read           on public.profiles           using ((select public.can_read_public()) or id = (select auth.uid()));

-- ───────────── Bornes des champs publiés ─────────────
alter table public.public_routes
  add constraint public_routes_sport_len   check (char_length(sport)   <= 40)  not valid,
  add constraint public_routes_region_len  check (char_length(region)  <= 160) not valid,
  add constraint public_routes_country_len check (char_length(country) <= 80)  not valid,
  add constraint public_routes_numbers     check (gain_m >= 0 and loss_m >= 0 and distance_m <= 5e7 and gain_m <= 1e6 and loss_m <= 1e6
                                                  and min_ele between -500 and 9000 and max_ele between -500 and 9000) not valid;
alter table public.public_events
  add constraint public_events_collection_len check (collection_id is null or char_length(collection_id) <= 80) not valid,
  add constraint public_events_races_size     check (pg_column_size(races) <= 100000) not valid,
  add constraint public_events_url_len        check (char_length(registration_url) <= 500) not valid;
alter table public.public_collections
  add constraint public_collections_event_len check (event_id is null or char_length(event_id) <= 80) not valid,
  add constraint public_collections_ids_len   check (pg_column_size(route_ids) <= 20000) not valid;

-- Retour arrière :
--   alter policy public_routes_read on public.public_routes using (true);
--   alter policy public_events_read on public.public_events using (true);
--   alter policy public_collections_read on public.public_collections using (true);
--   alter policy profiles_read on public.profiles using (true);
--   drop function public.can_read_public(); delete from public.app_limits where key = 'public_read';
--   (et « alter table … drop constraint … » pour les bornes ci-dessus)
