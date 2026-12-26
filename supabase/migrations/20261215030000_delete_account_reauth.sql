-- Suppression de compte : exige une authentification RÉCENTE (moins de 10 minutes).
-- Une session volée ou laissée ouverte sur un appareil partagé ne suffit plus à effacer le compte :
-- il faut ressaisir son mot de passe (ou ouvrir un lien de connexion reçu par e-mail) juste avant.
-- La preuve vient du jeton signé par Supabase Auth : la liste « amr » horodate chaque authentification
-- (mot de passe, lien e-mail…) ; un simple rafraîchissement de session ne la renouvelle pas.
-- Retour arrière : voir en fin de fichier.

create or replace function private.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); last_auth bigint;
begin
  if uid is null then raise exception 'Non authentifié' using errcode = '28000'; end if;
  select max((x ->> 'timestamp')::bigint) into last_auth
    from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) x;
  if last_auth is null or last_auth < extract(epoch from now())::bigint - 600 then
    raise exception 'Réauthentification requise' using errcode = '42501',
      hint = 'Ressaisissez votre mot de passe (ou ouvrez un lien de connexion reçu par e-mail) puis confirmez dans les 10 minutes.';
  end if;
  delete from auth.users where id = uid;
end $$;

-- Retour arrière : recréer private.delete_my_account() tel que dans 20261211020000_security_private_schema.sql.
