# Sécurité de Crête

Audit du 11/12/2026. Le site est statique (GitHub Pages) : toute la sécurité côté serveur repose sur Supabase
(règles d'accès de la base, fonctions, réglages d'authentification).

## Ce qui est en place dans le code et la base

- **Données privées** (parcours, activités, événements, planning, budget synchronisés) : lisibles et modifiables
  uniquement par leur propriétaire (table `documents`, règle `documents_owner`).
- **Contenus publiés** (parcours, événements, collections) et **profils** : interrupteur `public_read`
  (migration `20261211000000_public_read_switch.sql`).
  - `0` (actuel) : lisibles seulement par les comptes connectés, même par appel direct à l'API.
  - `1` : lisibles par tous (site public).
- **Écriture** : chaque contenu n'est modifiable que par son propriétaire ; suppression aussi par un administrateur (par les fonctions de modération une fois la migration du lot 1 appliquée).
- **Administrateur** : la colonne `is_admin` n'est ni lisible ni modifiable par les utilisateurs ; les fonctions
  d'administration refusent les non-administrateurs.
- **Limites anti-abus** : débit d'écriture, nombre et taille des contenus par compte, mode économie quand la base se remplit
  (voir `docs/couts.md`). Longueur maximale de tous les champs publiés.
- **Navigateur** :
  - politique de sécurité du contenu (`src/lib/csp.ts`) : seuls les services listés dans `src/lib/third-parties.ts`
    peuvent être contactés ; aucun script externe, aucun objet, formulaires vers le site seulement ;
  - anti-intégration : dans un cadre sur un autre site, le site est masqué (sauf `/integrer`, faite pour être intégrée) ;
  - textes saisis affichés comme du texte, liens limités à `http(s)`, couleurs et images des pages d'événement filtrées.
- **Connexion** : prise en charge du CAPTCHA gratuit Cloudflare Turnstile (inactif tant qu'aucune clé n'est fournie).
- **Fonctions internes** (quotas, statut admin, suppression de compte…) : rangées dans le schéma `private`, non exposé par
  l'API, avec `search_path` vide ; seuls 4 points d'entrée sans pouvoir propre restent dans `public` pour les comptes connectés.
  Toutes les règles d'accès ont un rôle explicite (`to anon` / `to authenticated`)
  (migration `20261211020000_security_private_schema.sql`, appliquée le 11/12/2026).
- **Identité des comptes** (migration `20261214000000_account_identity.sql`, appliquée le 14/12/2026) : prénom, nom et identifiant unique,
  facultatifs pour les comptes existants. Contrôlés par la base (format, longueur, identifiants réservés, unicité sans
  tenir compte des majuscules) ; lisibles uniquement par leur titulaire (`my_profile()`), jamais publiés.
- **Connexion par identifiant** : fonction Edge `login` (`supabase/functions/login`, déployée le 14/12/2026, `verify_jwt` désactivé car appelée avant la connexion). Elle retrouve l'e-mail côté serveur,
  puis connecte via Supabase Auth (mêmes règles, même CAPTCHA). L'e-mail n'est jamais renvoyé au navigateur ; un
  identifiant inconnu donne la même réponse qu'un mauvais mot de passe ; 10 essais maximum par identifiant et par quart d'heure.
  Seul le site (https://oray-04.github.io) peut l'appeler.
- **Mot de passe** : 8 caractères minimum avec minuscule, majuscule et chiffre, différent de l'identifiant et de l'e-mail
  (vérifié dans le formulaire). Les mots de passe sont chiffrés par Supabase Auth, jamais stockés par le site.
- **Tests** : `bash supabase/tests/rls.sh` (base locale jetable, 371 vérifications, dont le mode privé, le mode public
  et l'identité des comptes) ; `tests/login-function.test.ts` et `tests/identity.test.ts`.

## Réglages à faire dans le tableau de bord Supabase (non modifiables depuis le code)

- **Authentication → Sign In / Providers → Email → Password requirements** : longueur minimale 8 et
  « Lowercase, uppercase letters and digits ». C'est ce réglage qui applique les exigences du mot de passe côté serveur
  (gratuit).

Authentication :
1. **Sign In / Providers** : « Allow new users to sign up » désactivé tant que le site est sur invitation ;
   « Confirm email » activé.
2. **Sign In / Providers → Email** : longueur minimale du mot de passe **8** ; exiger lettres et chiffres.
3. **Rate Limits** : e-mails 2 à 4 / heure ; connexions et vérifications ≤ 30 / 5 min par adresse IP.
4. **URL Configuration** : « Site URL » = adresse du site ; « Redirect URLs » limitées à cette adresse
   (`https://oray-04.github.io/Outdoor-GPX/**`). Aucune adresse générique.
5. **Emails** : délai d'expiration des liens (lien magique, réinitialisation) **1 heure** au plus.
6. **CAPTCHA (Cloudflare Turnstile, gratuit)** — état au 15/12/2026 : **inactif** (aucune clé de site dans le site publié).
   Le code est prêt : widget sur toutes les formes de connexion, jeton envoyé pour la connexion (e-mail ou identifiant),
   l'inscription, le lien de connexion et la réinitialisation ; la politique de sécurité du site autorise Cloudflare
   automatiquement dès qu'une clé de site est présente. Procédure, **dans cet ordre** :
   1. Cloudflare (compte gratuit) → **Turnstile** → **Add widget** : nom « Crête », domaine `oray-04.github.io`
      (ajouter `localhost` seulement pour des essais locaux), mode **Managed**. Cloudflare affiche une **Site Key**
      (publique) et une **Secret Key** (secrète).
   2. GitHub → dépôt → **Settings → Secrets and variables → Actions → onglet Variables** → **New repository variable** :
      nom `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, valeur = la Site Key. (Variable, pas secret : elle est publique par nature.)
   3. Relancer la publication (Actions → « Publier sur GitHub Pages » → Run workflow) et attendre la fin : la page
      de connexion affiche alors la vérification.
   4. Supabase → **Authentication → Attack Protection → Enable Captcha protection** : fournisseur **Turnstile**,
      coller la **Secret Key** dans le champ prévu (elle reste dans Supabase, jamais dans le dépôt). Enregistrer.
   5. Tester : connexion par e-mail, par identifiant, « Mot de passe oublié » et lien de connexion.
   Ne jamais activer l'étape 4 avant que l'étape 3 soit en ligne : Supabase refuserait toute connexion sans jeton.
   Retour arrière : désactiver d'abord l'étape 4, puis vider la variable GitHub.

Non activé, volontairement : **protection contre les mots de passe divulgués** (HaveIBeenPwned). Supabase la réserve aux
offres payantes ; elle n'est pas activée, conformément à la règle « aucune dépense sans accord ».

## Contrôle des inscriptions (hook « Before User Created »)

Migration `20261222000000_signup_hook.sql` — **écrite, non appliquée**. Fonction appelée par Supabase Auth juste avant la
création d'un compte ; elle ne concerne ni les connexions, ni les comptes existants.

| Réglage (`app_limits`) | Départ | Effet |
|---|---|---|
| `signup_email` | 1 | inscription par e-mail ouverte (1) ou fermée (0) |
| `signup_google` | 0 | inscription avec Google ouverte (1) ou fermée (0) |
| `signups_per_hour` | 30 | plafond général par heure |
| `signups_per_ip_hour` | 5 | plafond par adresse IP |
| `signups_per_domain_hour` | 5 | plafond par domaine d'e-mail, hors grandes messageries |

Mise en service, dans cet ordre : appliquer la migration ; vérifier les réglages ; activer le hook dans Authentication → Hooks →
Before User Created (Postgres, schéma `private`, fonction `before_user_created`) ; créer un compte de test. Pour arrêter le
contrôle : désactiver le hook **avant** de supprimer la fonction. Les commandes (fermer un canal, bannir) sont en tête de la migration.
Suivi : `select * from private.signup_refusals order by hour desc;`

Le réglage général « Allow new users to sign up » reste prioritaire. Un attaquant peut consommer le plafond général et bloquer
les inscriptions légitimes pendant une heure : le CAPTCHA reste nécessaire.

## Modération des contenus publiés (lot 1 : statuts)
Migration `20261227000000_content_status.sql`, **non appliquée**. Statuts : `published`, `pending`, `hidden` (réversible), `removed` (administrateur seul).
- La décision est gardée dans `private.content_moderation`, à part du contenu : supprimer puis republier ne la contourne pas. La colonne `status` en est une copie, recalculée à chaque écriture et non modifiable par l'API.
- Masquer ou retirer exige un motif type et une phrase, lus par l'auteur (`my_moderation`), sans le nom du modérateur.
- Suppression définitive 30 jours après le masquage, suspendue pendant une contestation. `private.purge_moderated()` est testée ; lancée par la migration des purges, **pas encore appliquée**.
- L'administrateur ne supprime plus directement un contenu publié : il passe par `admin_set_content_status`.
- **Ordre** : mettre en ligne le site compatible d'abord, appliquer la migration ensuite.
- **Limite** : une copie republiée sous un nouvel identifiant est un nouveau contenu ; c'est la suspension du compte (lot 5) qui y répond.
- **Tests par API HTTP** : `POSTGREST=/chemin/postgrest bash supabase/tests/rls.sh`.

## Signalements (lot 2)
Migration `20261228000000_content_reports.sql`, **non appliquée** ; à appliquer après `content_status`.
- Réservés aux comptes connectés ; sans compte, l'e-mail de contact. Un signalement par compte et par contenu, 5 par heure (`reports_per_hour`).
- Chacun ne lit que les siens. L'auteur visé n'en sait rien. L'administrateur voit un repère court du compte, pas son identité.
- Aucune écriture directe dans la table : `report_content` pour signaler, `admin_set_report_state` pour traiter ou rejeter.
- Compteur des signalements à traiter dans l'onglet « Modération » de /admin. Pas d'alerte externe.
- Effacés 6 mois après traitement par `private.purge_reports()`, testée ; lancée par la migration des purges, **pas encore appliquée**. Un signalement non traité n'est jamais effacé.
- Compte supprimé : ses signalements restent, sans identité.

## Panel de modération (lot 3)
Migration `20261229000000_moderation_panel.sql`, **non appliquée** ; à appliquer après les deux précédentes.
- **Contrôle** : chaque fonction appelle `private.require_moderator()` dans la base. Les onglets de /admin ne protègent rien par eux-mêmes.
- **Journal** (`private.moderation_log`) : ajout seul. Un déclencheur refuse modification, effacement et vidage, même au propriétaire de la base. Deux exceptions : identité et phrase libre retirées quand le compte est supprimé, lignes effacées après 12 mois (`private.purge_moderation_log()`, testée, **pas encore planifiée**). Une personne ayant accès au tableau de bord Supabase pourrait désactiver ce déclencheur : le journal protège des erreurs et de l'API, pas du titulaire du projet.
- L'action et sa ligne de journal sont dans la même transaction : l'une n'existe pas sans l'autre. Masquer ou supprimer un contenu traite ses signalements en attente.
- **Comptes** : recherche par identifiant, repère court ou adresse e-mail exacte. Adresse, prénom et nom ne sont jamais renvoyés.
- **Présentation vidée** : le compte garde son nom ; la personne lit le motif dans « Mon espace » ; le même texte ne peut pas être remis (empreinte gardée 12 mois).

### Double authentification de l'administrateur
Prête dans /admin, onglet « Sécurité », et **non exigée** (`moderation_require_mfa` = 0). Tant qu'elle ne l'est pas, le mot de passe suffit pour modérer, même si un appareil est enregistré.

Ordre à suivre, sans rien sauter :
1. Vérifier l'accès à supabase.com **sans** le téléphone qui servira aux codes. C'est la sortie de secours.
2. /admin → Sécurité : activer, puis ajouter un **deuxième appareil**.
3. Se déconnecter, se reconnecter, saisir le code avec chaque appareil.
4. Répéter la récupération : passer le réglage à 1, vérifier que modérer sans code est refusé, le remettre à 0 depuis Supabase, vérifier que l'accès revient.
5. Seulement ensuite, rendre le code obligatoire (SQL Editor). Sans appareil validé, cette commande ne change rien :

```sql
update public.app_limits set value = 1 where key = 'moderation_require_mfa' and exists (
  select 1 from auth.mfa_factors f join public.profiles p on p.id = f.user_id where p.is_admin and f.status = 'verified');
```

**Téléphone perdu** : utiliser l'appareil de secours, puis retirer l'appareil perdu dans l'onglet « Sécurité ». Sans appareil de secours, dans le SQL Editor de Supabase :

```sql
update public.app_limits set value = 0 where key = 'moderation_require_mfa';
```

Le mot de passe suffit alors de nouveau. L'appareil perdu reste enregistré sur le compte : son retrait se fait côté Supabase, étape à vérifier pendant la répétition.

## Liens d'événements et premiers événements (lot 4)
Migration `20261230000000_event_links.sql`, **non appliquée** ; à appliquer après `moderation_panel`.
- Lien d'inscription : https et nom de domaine uniquement. Adresses IP (même déguisées), identifiants et raccourcisseurs connus sont refusés par le site **et** par la base.
- Liste des raccourcisseurs : `src/lib/link-rules.ts` et `private.link_shorteners` (un test vérifie qu'elles sont identiques). Ajout immédiat, sans redéployer : `insert into private.link_shorteners (host) values ('exemple.co');`. Aucune liste n'est complète.
- Le site de destination est affiché à côté du bouton « S'inscrire ». Aucune adresse n'est ouverte par le serveur.
- Premier événement d'un compte : en attente jusqu'à l'approbation. Ensuite, publication directe, tant qu'aucun de ses contenus n'est masqué ou supprimé et qu'aucun signalement pour lien frauduleux ou contenu inapproprié n'est marqué « traité ».
- Événement publié dont le site du lien change : remis en attente, même s'il est supprimé puis recréé. Réglage : `events_review` (1 = oui).
- **Limite** : le contenu d'un site peut changer après l'approbation sans que l'adresse change. Les signalements servent à cela.

## Avertissement, suspension, bannissement (lot 5)
Migration `20261231000000_account_sanctions.sql`, **non appliquée** ; à appliquer après `event_links`. Actions dans /admin → Comptes, toutes inscrites au journal.
- **Avertir** : n'empêche rien. La personne le lit dans « Mon espace ».
- **Suspendre** : la base refuse toute écriture (données privées, publications, signalements, présentation), même avec une session ouverte avant. Restent possibles : lecture, export, correction de l'identité, suppression du compte.
- **Bannir** : suspension, et adresse e-mail refusée à l'inscription pendant 12 mois. Même effet si un compte sanctionné se supprime. **Sans effet tant que le hook d'inscription n'est pas activé** dans Supabase.
- **Réactiver** : lève la suspension et l'interdiction d'adresse. Le prochain événement repasse par la validation.
- Les contenus déjà publiés d'un compte suspendu restent visibles : les masquer un par un. Un compte administrateur ne peut pas être sanctionné.
- **Clé des empreintes** : tirée au sort par la migration et rangée dans le coffre Supabase (Vault) sous `moderation_email_key`. Personne n'a à la saisir ni à la copier. Si elle est perdue ou remplacée, les interdictions d'adresse en cours cessent d'agir ; rien d'autre n'est touché.
- Lever l'interdiction d'une adresse dont le compte n'existe plus : `select private.unblock_email('adresse');` dans l'éditeur SQL.
- **Storage** : aucun espace de fichiers n'existe. Si l'on en crée un, ajouter sur `storage.objects` une règle restrictive utilisant `private.is_suspended()`.

## Purges programmées
Migration `20270101000000_moderation_purges.sql`, **non appliquée**. Elle active pg_cron (gratuit) et les suppressions automatiques : à appliquer seule, en dernier, après accord séparé.

| Donnée | Supprimée après | Réglage (`app_limits`) |
|---|---|---|
| Contenu masqué ou retiré | 30 jours, délai suspendu pendant une contestation | `moderation_purge_days` |
| Signalement traité ou rejeté | 6 mois | `reports_keep_months` |
| Journal et avertissements | 12 mois | `moderation_keep_months` |
| Empreinte d'adresse bannie | 12 mois | `signup_ban_months` |
| Liste de refus des inscriptions (adresse, domaine, IP) | 12 mois après la dernière inscription sur la liste | `blocklist_keep_months` |

- Tous les jours à 3 h 17 (UTC). Chaque purge est isolée : l'échec de l'une n'arrête pas les autres.
- /admin → Journal affiche la date du dernier passage, et signale une erreur ou un arrêt de plus de 2 jours.
- Voir ce qui partirait, sans rien supprimer : `select kind, content_id, purge_at from private.content_moderation where status in ('hidden', 'removed') and contested_at is null and purge_at <= now();`
- Lancer à la main : `select private.run_purges();`. Arrêter : `select cron.unschedule('crete-moderation-purges');`.
- Les copies de sauvegarde de Supabase suivent leur propre durée de conservation.

## Le jour de l'ouverture au public

1. Base (SQL Editor) : `update public.app_limits set value = 1 where key = 'public_read';`
2. GitHub (Variables) : `NEXT_PUBLIC_LOCK` = `0`, `NEXT_PUBLIC_PRIVATE` = `0` (indexation), et, si l'inscription est libre,
   `NEXT_PUBLIC_SIGNUP_OPEN` = `1`.
3. Supabase : « Allow new users to sign up » activé si l'inscription est libre ; garder « Confirm email » et le CAPTCHA.
4. Relancer le déploiement (Actions → Pages → Run workflow).

Retour en privé : faire l'inverse (`public_read` = 0, `NEXT_PUBLIC_LOCK` = 1).

## Points restants, sans risque immédiat

- Tant que la migration du lot 2 n'est pas appliquée, aucun signalement ne parvient à l'administrateur.
- La lecture des contenus publics ne peut pas être limitée par adresse IP dans la base ; la bande passante gratuite
  (5 Go / mois) peut être consommée par un tiers (voir `docs/couts.md`).
