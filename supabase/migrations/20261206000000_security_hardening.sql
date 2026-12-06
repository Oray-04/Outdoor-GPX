-- Crête — durcissement signalé par l'analyseur de sécurité de Supabase (06/12/2026). Aucune donnée modifiée.
-- 1) Fonction de déclencheur : chemin de recherche figé.
alter function public.clamp_updated_at() set search_path = public;
-- 2) handle_new_user ne sert qu'au déclencheur d'inscription : personne ne doit pouvoir l'appeler par l'API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
-- 3) is_admin : réservé aux utilisateurs connectés (statut de l'utilisateur courant, règles de suppression).
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
-- delete_my_account reste appelable par l'utilisateur connecté, pour son seul compte (voulu).
-- Retour arrière : grant execute on function public.handle_new_user() to public; grant execute on function public.is_admin() to public;
