# Maîtrise des coûts et protection contre les abus (Supabase)

Mis à jour le 06/12/2026. Projet `crete` (réf. `eleyyduvfpohhoouoeql`), région Paris, **offre gratuite**.

## 1. Protection financière (la plus importante)

- **Offre gratuite (Free)** : Supabase ne facture rien sur cette offre. En cas de dépassement d'un quota, le service est restreint (lecture seule, mise en pause) mais **aucune facture n'est émise**. C'est la meilleure garantie contre une mauvaise surprise financière.
- Aucun service payant n'a été activé : pas de fonctions Edge, pas de stockage de fichiers, pas de calcul supplémentaire, pas d'option. **Ne rien activer sans décision explicite.**
- Si un jour l'offre Pro est choisie : garder le **Spend Cap activé** (plafond de dépenses), ne jamais le désactiver.

## 2. Protections en place

### Dans la base (s'appliquent à tout client : site, script, appel direct)
Migration `20261206010000_cost_protection.sql`, réglages dans la table `app_limits` (modifiables en SQL) :

| Protection | Seuil par défaut | En cas de dépassement |
|---|---|---|
| Débit d'écriture par utilisateur | 120 requêtes / minute | blocage temporaire 15 min (HTTP 429), incident journalisé |
| Volume d'écriture par utilisateur | 6 000 lignes / 10 min | idem |
| Alerte précoce | 80 % du débit | incident « alerte » journalisé |
| Documents synchronisés | 5 000 par compte | envoi refusé en entier |
| Espace par compte | 50 Mo | envoi refusé |
| Taille d'un document | 5 Mo | refusé |
| Contenus publiés | 300 parcours, 50 événements, 100 collections par compte | refusé |
| Base à 80 % du quota gratuit (400 Mo) | — | **mode économie** : publications suspendues, données personnelles toujours synchronisées |
| Base à 95 % | — | plus aucun nouvel enregistrement (lecture et suppression restent possibles) |

Lecture des données toujours possible pendant un blocage. Les visiteurs sans compte ne peuvent rien écrire (aucun droit d'écriture).

### Règles d'accès (RLS)
Chaque compte ne voit que ses données ; seuls les contenus publiés sont lisibles par tous ; tables internes (limites, compteurs, incidents) inaccessibles par l'API. Règles optimisées (`20261206020000_rls_perf.sql`). Vérifié par `bash supabase/tests/rls.sh` (68 contrôles).

### Dans le site
- Synchronisation : toutes les 5 min **seulement si l'onglet est visible**, au retour sur l'onglet au plus une fois par minute, après une modification (3 s d'attente groupée), incrémentale (seuls les éléments modifiés) et par lots.
- Publication : **seuls les contenus modifiés** sont renvoyés (avant : tout était renvoyé à chaque synchronisation, images de page comprises).
- Tracés publiés : points presque alignés retirés (2 m en plan, 2 m en altitude), profil et virages conservés ; distance et D+ affichés restent ceux de la trace d'origine.
- Images importées : WebP réduit à l'import (bandeau visé à 280 000 caractères, carte des coureurs à 600 000).
- Tracés privés : format compact (`src/lib/track-codec.ts`), environ 3 fois plus léger, écrit à la prochaine modification de chaque parcours. Un parcours compact rangé tel quel par un vieil onglet est remis en ordre au rechargement. Ne pas revenir à une version du site antérieure à `267ffa0`.
- Onglets restés ouverts : `version.json` est comparé à la version de la page (10 min au plus tôt) et un bandeau propose de recharger, sans jamais recharger d'office.
- Sur erreur : pause de 15 min si le serveur signale une limite, sinon attente croissante (1, 2, 4… jusqu'à 30 min). Aucune boucle de requêtes.
- Listes paginées / bornées : parcours d'une zone ≤ 200, événements ≤ 200, collections ≤ 100, synchronisation par pages de 500.
- Connexion : 5 échecs → formulaire bloqué 60 s ; un e-mail (lien, réinitialisation) au plus par minute.
- Images (bandeau, carte des coureurs) : JPEG / PNG / WebP uniquement, redimensionnées et plafonnées (≈ 0,5 à 1 Mo). Photos de parcours : sur l'appareil uniquement.
- Site en test privé : inscriptions fermées, contenu réservé aux comptes invités, non indexé.
- Clés : seule la clé publique (« publishable ») est dans le site ; aucune clé secrète.

### Surveillance
Administration → onglet **Consommation** (administrateur uniquement) : utilisateurs (total, actifs 7 / 30 j), taille de la base et % du quota, documents, contenus publiés, écritures (1 h / 24 h), blocages actifs, incidents, comptes les plus volumineux, limites en vigueur, alertes automatiques (base à 60 / 80 / 95 %, blocages, incidents répétés, activité élevée), levée des blocages. Requêtes de lecture et bande passante : rapports du tableau de bord Supabase (liens dans l'onglet).

## 3. Réglages à faire dans le tableau de bord Supabase

1. **Authentication → Sign In / Providers** : « Allow new users to sign up » **désactivé** (phase de test).
2. **Authentication → Rate Limits** : vérifier des limites basses, par exemple e-mails ≤ 2 à 4 / heure, connexions et vérifications ≤ 30 / 5 min par adresse IP, renouvellements de jeton par défaut.
3. **Organization → Billing** : vérifier que l'offre est **Free** ; ne rien souscrire.
4. **Organization → Usage** : consulter de temps en temps ; Supabase envoie aussi des e-mails à l'approche des quotas.
5. **Storage** : laisser vide (aucun bucket) ; s'il est utilisé un jour, définir une taille maximale et les types autorisés sur chaque bucket.
6. **Edge Functions** : aucune ; ne pas en déployer sans limite d'appel.
7. Facultatif, gratuit : **CAPTCHA** (Authentication → Bot and Abuse Protection, avec Cloudflare Turnstile) — nécessite une petite modification du site, à demander.

## 4. Risques financiers résiduels

Sur l'offre gratuite, aucun de ces risques ne peut produire de facture ; ils peuvent en revanche **interrompre le service** jusqu'au mois suivant ou jusqu'à une action de votre part.

1. **Lectures massives par un tiers** (bande passante, 5 Go / mois en gratuit) : la clé publique permet de lire les contenus publiés. Pas de limite par adresse IP possible dans la base (lectures en transaction lecture seule) ; il faudrait une couche réseau devant Supabase (domaine personnalisé payant ou proxy). Atténuation : peu de contenus publics, réponses bornées, site non indexé.
2. **Attaque sur la connexion** : limitée par les quotas d'authentification de Supabase (à vérifier, point 3.2) ; CAPTCHA possible.
3. **Projet mis en pause** après 7 jours sans activité (offre gratuite) : le relancer depuis le tableau de bord.
4. **Compte invité compromis** : il peut écrire jusqu'à ses quotas (50 Mo, 5 000 documents) puis est bloqué ; supprimer le compte depuis Authentication → Users.
5. **Passage à une offre payante** : seul risque de facture ; uniquement sur votre décision.
