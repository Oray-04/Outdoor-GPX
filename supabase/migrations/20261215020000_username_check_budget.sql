-- Vérification de disponibilité d'un identifiant (formulaire d'inscription) : plafond global de 60 réponses par minute.
-- But : empêcher le relevé en masse des identifiants existants (au plus 60 essais / minute pour tout le monde,
-- au lieu d'un débit illimité). Usage normal : 2 à 5 vérifications par inscription, bien en dessous.
-- Au-delà du plafond, la fonction répond NULL (ni oui ni non) : le formulaire affiche alors
-- « Disponibilité vérifiée à l'envoi » et l'inscription reste possible (la base refuse un doublon de toute façon).
-- Retour arrière : voir en fin de fichier.

create table private.username_check_budget (minute timestamptz primary key, n int not null default 0);
alter table private.username_check_budget enable row level security;
revoke all on private.username_check_budget from public, anon, authenticated;

-- devient « volatile » : elle enregistre l'appel (PostgREST l'exécute alors dans une transaction en écriture)
create or replace function private.username_available(candidate text) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare c text := lower(btrim(candidate)); used int;
begin
  insert into private.username_check_budget as b (minute, n) values (date_trunc('minute', now()), 1)
    on conflict (minute) do update set n = b.n + 1 returning b.n into used;
  if random() < 0.02 then delete from private.username_check_budget where minute < now() - interval '1 hour'; end if;
  if used > 60 then return null; end if;
  return c ~ '^[a-z0-9][a-z0-9._-]{1,28}[a-z0-9]$'
    and c not in ('admin', 'administrateur', 'administrator', 'root', 'support', 'contact', 'crete', 'moderateur', 'moderator', 'system', 'invite')
    and not exists (select 1 from public.profiles p where p.username = c and p.id is distinct from auth.uid());
end $$;
create or replace function public.username_available(candidate text) returns boolean
language sql volatile security invoker set search_path = '' as $$ select private.username_available(candidate) $$;

-- Retour arrière :
--   recréer private.username_available() et public.username_available() tels que dans 20261214000000_account_identity.sql
--   (fonctions « stable » en SQL), puis : drop table private.username_check_budget;
