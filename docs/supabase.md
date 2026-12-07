# Activer les comptes et la synchronisation (Supabase)

> **État au 06/12/2026 : projet connecté.** Projet `crete` (réf. `eleyyduvfpohhoouoeql`), région **Paris (eu-west-3)**, offre gratuite.
> Les 7 migrations sont appliquées (dont `20261206000000_security_hardening.sql`), l'adresse du projet et la clé publique
> (`sb_publishable_…`) sont inscrites dans `.github/workflows/pages.yml` (une variable de dépôt du même nom les remplace).
> Restent à faire dans le tableau de bord Supabase : **étape 3** (adresses de connexion) et le choix des e-mails de confirmation.

Sans cette étape, le site fonctionne **en local** : tout est enregistré dans le navigateur. Avec Supabase, vous obtenez : comptes, synchronisation entre appareils (ordinateur, téléphone), publication de parcours visibles de tous, calque « Communauté ».

Supabase a une offre gratuite suffisante pour un usage personnel. (Un projet gratuit inactif peut être mis en pause : il se réactive depuis le tableau de bord.)

## 1. Créer le projet

1. Allez sur **supabase.com**, créez un compte (le plus simple : « Continue with GitHub »).
2. **New project** : choisissez un nom (ex. `crete`), un mot de passe de base de données (notez-le, vous n'en aurez normalement pas besoin), une région proche (ex. `West EU (Paris)` ou `Frankfurt`), puis **Create new project**. Attendez 1 à 2 minutes.

## 2. Créer les tables

1. Dans le menu de gauche, ouvrez **SQL Editor** > **New query**.
2. Ouvrez le fichier `supabase/migrations/20261103000000_init.sql` de ce dépôt, copiez **tout** son contenu, collez-le dans l'éditeur et cliquez sur **Run** (message attendu : « Success. No rows returned »).
3. Faites de même, **dans cet ordre**, avec `supabase/migrations/20261104000000_public_content.sql` (nouvelle requête, coller, Run).
   Puis, toujours dans l'ordre : `20261112000000_profiles_columns.sql`, `20261123000000_event_page.sql`, `20261124000000_runner_map.sql`, `20261125000000_privacy_account_deletion.sql`, `20261206000000_security_hardening.sql`.
   **Région** : à la création du projet, choisissez une région européenne (Paris, `eu-west-3`), conformément à la politique de confidentialité.

Ces scripts créent : les profils, les documents privés synchronisés, les parcours publiés (avec PostGIS), les événements et collections publics, et toutes les règles d'accès (RLS) : chaque utilisateur ne voit que ses données ; seuls les contenus explicitement publiés sont lisibles par tous.

## 3. Configurer les adresses de connexion

Dans **Authentication > URL Configuration** :
- **Site URL** : `https://oray-04.github.io/Outdoor-GPX/`
- **Redirect URLs** : ajoutez `https://oray-04.github.io/Outdoor-GPX/**` (et `http://localhost:3000/**` si vous développez en local).

Dans **Authentication > Providers > Email** : laissez l'e-mail activé. « Confirm email » activé est le plus sûr ; désactivé, l'inscription est immédiate (pratique pour un usage perso).
Le service d'envoi d'e-mails fourni par défaut par Supabase est limité (peu d'envois, destinataires restreints) : pour ouvrir les inscriptions au public, branchez votre propre service d'envoi dans **Authentication > Emails > SMTP Settings** (par exemple un fournisseur d'e-mails transactionnels avec offre gratuite).

## 4. Récupérer les deux valeurs du site

Dans **Project Settings > API** (ou « Data API ») :
- **Project URL** : `https://xxxxxxxx.supabase.co`
- clé **publishable** (`sb_publishable_…`, recommandée) ou, dans l'onglet des anciennes clés, **anon public** (`eyJ…`) : les deux fonctionnent

> La clé **anon** est faite pour être publique : elle est visible dans le site. La sécurité vient des règles d'accès de la base. **Ne copiez jamais la clé `service_role`**, qui donne tous les pouvoirs.

## 5. Les donner au site publié (GitHub Pages)

1. Dans le dépôt GitHub : **Settings > Secrets and variables > Actions**.
2. Ouvrez l'onglet **Variables** (pas « Secrets ») > **New repository variable**.
3. Créez deux variables :
   - `NEXT_PUBLIC_SUPABASE_URL` = votre Project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = votre clé anon
4. Onglet **Actions** > « Publier sur GitHub Pages » > **Run workflow**.

Une fois le déploiement terminé, le site affiche un bouton **Connexion** et la page **Mon espace** montre l'état de synchronisation.

## 6. Premier compte et administrateur

1. Sur le site, **Connexion > Créer un compte**.
2. À la première connexion, vos données locales sont envoyées vers votre compte ; sur un autre appareil, connectez-vous pour les retrouver.
3. Pour devenir **administrateur** (modération des parcours publics), dans le **SQL Editor** :
   ```sql
   update public.profiles set is_admin = true
   where id = (select id from auth.users where email = 'VOTRE_EMAIL');
   ```

## En local (développement)

Créez un fichier `.env.local` à la racine (voir `.env.example`) avec les deux variables, puis `npm run dev`.

## Ce qui est synchronisé

Parcours, activités, collections, avis, signalements, événements, favoris, profil, calques, types de terrain. **Non synchronisés** : photos (stockage local uniquement), bandeau d'annonce et réglages d'administration locale.
Règle de conflit : la modification la plus récente gagne (horloge de l'appareil).

## Tests

- `bash supabase/tests/rls.sh` : applique la migration sur une base PostgreSQL + PostGIS locale jetable et vérifie 45 règles d'accès (isolation entre utilisateurs, protection de `is_admin`, lecture publique, recherche par emprise, événements et collections publics, modération…).
- `npm test` : logique de synchronisation (conflits, suppressions, deux appareils) et requêtes du client contre une API simulée.

Essais sur le vrai projet (06/12/2026) : lecture publique des événements, collections et parcours, refus d'accès aux documents privés, à la colonne `is_admin` et à `is_admin()` sans compte, site construit et connecté sans erreur. **Pas encore essayé** : création de compte, e-mails, synchronisation réelle entre deux appareils (à vérifier lors de la première inscription ; en cas d'erreur, le message s'affiche dans **Mon espace > Compte et synchronisation**).


## Migration du 12/11 (audit)

`20261112000000_profiles_columns.sql` : la colonne `is_admin` des profils n'est plus lisible publiquement (lecture limitée à `id`, `display_name`, `bio`, `created_at`) ; l'application lit le statut de l'utilisateur connecté par `rpc("is_admin")`. Aucune donnée modifiée. Retour arrière : `grant select on public.profiles to anon, authenticated;`. À appliquer après les deux premières. Tests : `bash supabase/tests/rls.sh` (48 vérifications).


`20261125000000_privacy_account_deletion.sql` (conformité RGPD) : le profil public ne reprend plus la partie de l'adresse e-mail avant « @ » (nom affiché vide par défaut, vidé pour les profils qui l'avaient reçu automatiquement) ; fonction `delete_my_account()` appelée par le bouton « Supprimer mon compte » de Mon espace : supprime l'utilisateur, et en cascade son profil, ses documents synchronisés et ses contenus publiés. Exécutable uniquement par un utilisateur connecté, pour son propre compte.


`20261206000000_security_hardening.sql` (analyseur de sécurité Supabase) : chemin de recherche figé pour `clamp_updated_at`, `handle_new_user` non appelable par l'API, `is_admin()` réservé aux utilisateurs connectés. Aucune donnée modifiée.


## Phase de test privée (accès sur invitation)

Réglages actuels du site (`.github/workflows/pages.yml`) : `NEXT_PUBLIC_PRIVATE=1` (robots.txt « Disallow: / », balise `noindex`, plan du site vide) et `NEXT_PUBLIC_LOCK` (mur de connexion : sans session, chaque page affiche la connexion, sauf la connexion et les pages légales ; **désactivé le 07/12/2026**, `'0'` ; remettre `'1'` dans `.github/workflows/pages.yml` pour le réactiver) et `NEXT_PUBLIC_SIGNUP_OPEN=0` (bouton « Créer un compte » retiré, mention « Accès sur invitation »).
La fermeture réelle se règle dans Supabase : **Authentication > Sign In / Providers > « Allow new users to sign up »** désactivé.

Ajouter un testeur : **Authentication > Users > Add user**
- **Create new user** : e-mail + mot de passe provisoire, cocher **Auto Confirm User** ; transmettez le lien du site et ces identifiants ; le testeur change son mot de passe dans **Mon espace** (« Changer mon mot de passe »).
- ou **Send invitation** (nécessite un service d'envoi d'e-mails fonctionnel) : le lien de l'e-mail connecte le testeur et l'amène dans **Mon espace** pour choisir son mot de passe.

Limite : le mur de connexion est dans le navigateur ; le code des pages (sans données) reste téléchargeable par qui connaît l'adresse. Les données, elles, sont protégées par les règles d'accès de Supabase. Pour bloquer jusqu'au code, il faut un hébergement à accès contrôlé (ex. Cloudflare Access).

Ouvrir le site au public plus tard : `NEXT_PUBLIC_PRIVATE` à `0`, `NEXT_PUBLIC_SIGNUP_OPEN` à `1`, réactiver l'inscription dans Supabase.
