-- Crête — optimisations signalées par l'analyseur Supabase (06/12/2026). Mêmes règles d'accès, calcul plus léger.
-- 1) Fonctions de déclencheur : jamais appelables par l'API (les déclencheurs continuent de fonctionner).
revoke execute on function public.documents_guard() from public, anon, authenticated;
revoke execute on function public.public_guard() from public, anon, authenticated;
revoke execute on function public.limit_error(text) from public, anon, authenticated;
-- 2) Règles RLS : auth.uid() évalué une seule fois par requête au lieu d'une fois par ligne.
alter policy profiles_update_own on public.profiles using (id = (select auth.uid())) with check (id = (select auth.uid()));
alter policy documents_owner on public.documents using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy public_routes_insert on public.public_routes with check (owner_id = (select auth.uid()));
alter policy public_routes_update on public.public_routes using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy public_routes_delete on public.public_routes using (owner_id = (select auth.uid()) or (select public.is_admin()));
alter policy public_events_insert on public.public_events with check (owner_id = (select auth.uid()));
alter policy public_events_update on public.public_events using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy public_events_delete on public.public_events using (owner_id = (select auth.uid()) or (select public.is_admin()));
alter policy public_collections_insert on public.public_collections with check (owner_id = (select auth.uid()));
alter policy public_collections_update on public.public_collections using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
alter policy public_collections_delete on public.public_collections using (owner_id = (select auth.uid()) or (select public.is_admin()));
