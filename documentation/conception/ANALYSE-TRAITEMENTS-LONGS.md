# Traitements longs du serveur : modèle asynchrone (analyse)

> 28/11/2026. Questions : [traitements-longs-questions.md](plans/traitements-longs-questions.md) ; plan :
> [traitements-longs.md](plans/traitements-longs.md).

## 1. Origine

Les appels de l'API du client (`socle/js/src/api.js` : `appelApi`, `appelBrut`, `appelFichier`) reçoivent des délais
maximaux (PR « délais des appels », session d'origine) : 5 min pour recevoir la réponse (allongées du temps d'envoi
d'un fichier), 30 s de silence pendant la lecture du corps, erreur `ERREUR_API.DELAI_DEPASSE`. Un traitement serveur
de plus de 5 min tenu dans une seule requête affiche donc une erreur alors que le serveur continue (ou, pire, s'annule
avec la requête : le `CancellationToken` de la requête annule la transaction).

Cible : la route **démarre** le traitement et répond `202 Accepted` avec l'identifiant d'une tâche ; une route `GET`
rend l'état (en attente, en cours, avancement, terminé, erreur, résultat) ; la fin est annoncée par le `Diffuseur` du
socle (événements serveur, `GET /api/diffusion`) plutôt que par interrogation répétée.

## 2. Décisions de l'utilisateur (28/11/2026)

- **D1** : garder une trace **en base** des traitements (un redémarrage de l'API les perd sinon).
- **D2** : **une file d'attente par société** (base).
- **D3** : deux traitements **identiques** (même traitement, même périmètre) ne tournent jamais en même temps : le second
  est **mis en file d'attente** derrière le premier (pas de refus 409).
- **D4** : recenser les routes à faire passer au modèle, **commencer par la plus longue**.

## 3. Existant

### 3.1 La reprise de données (`src/LogiBTP.Api/Reprise/`)

- `TachesReprise` (singleton du cœur) : dictionnaire **en mémoire** base → dernière `TacheReprise` ; `Lancer` refuse
  par `409 REPRISE_EN_COURS` s'il y en a une en cours (pas de file), puis `Task.Run(ExecuterAsync)`.
- `ExecuterAsync` : jeton lié à l'arrêt demandé et à `IHostApplicationLifetime.ApplicationStopping` ; portée de
  services de la société par `services.CreerPorteeSociete(societe with { Connexion = … })` ; `UniteEcriture` de la
  portée ; issue : `Terminer` (identifiant d'exécution enregistrée en base, `reprise_execution`) ou `Echouer(code,
  message)` avec message masqué (`Masquage.Texte`, la chaîne peut contenir un mot de passe).
- `TacheReprise` : état sous verrou, avancement poussé par rappel (`Avancer(AvancementReprise)` : étape, élément,
  faits / total, chronos), `Instantane()` pour l'écran, arrêt coopératif (`CancellationTokenSource Arret`).
- Routes : `POST /api/reprise/executer` → `Results.Accepted("/api/reprise/tache", tache.Instantane())` ;
  `GET /api/reprise/tache` (dernière tâche de la base) ; `POST /api/reprise/tache/arreter`. Contrôles rapides **avant**
  le 202 (saisie, base vide, aucune reprise en cours) : les refus restent synchrones (422 / 409).
- Client (`client/src/app/pages/parametres-reprise.js:247`) : **interrogation** par `setTimeout` (`INTERVALLE_SUIVI`),
  ralentie en cas d'erreur ; l'écran reprend le suivi après un rechargement grâce au `tache` de `GET /api/reprise`.
- Limites : mémoire seulement (redémarrage → tâche perdue, le résultat reste en base mais l'écran ne le sait plus) ; une
  tâche par base et par type, codée pour la reprise seule ; pas d'annonce de fin ; un seul processus d'API.

### 3.2 Le Diffuseur (`socle/dotnet/LogiBTP.Socle.Web/Diffusion.cs`)

- Singleton, abonnés en mémoire : base de la société + ensemble de sujets ; `Publier(societe, sujet, donnees)` envoie
  `{ sujet, donnees, le }` à **tous** les abonnés du sujet dans la base (pas de filtre par utilisateur) ; canal borné
  (500, le plus ancien perdu) ; maintien toutes les 25 s. Route déclarée `ModeRoute.Session`.
- Client : `client/src/app/diffusion.js` (`ecouter(sujet, rappel)`, une `EventSource` par sujet, rouverte par le
  navigateur). Utilisé par le planning (`DiffusionPlanning.Sujet`) seulement. **Le module est dans le cœur client**, pas
  dans `socle/js` : un composant commun du socle ne peut pas l'importer (le déplacer dans le socle est un préalable).
- Un événement perdu (navigateur fermé, canal plein, reconnexion) n'est pas rejoué : l'annonce par diffusion doit
  toujours être doublée d'une lecture de l'état (`GET`) à la reconnexion et à l'ouverture de l'application.

### 3.3 Fond existant

- Planificateurs `BackgroundService` par base (modèle : `PlanificateurNotifications`, `PlanificateurRentabilite`,
  `ArchivageGed`, `EnvoiMail`, `FileFlux` de la facturation électronique) : boucle sur `OptionsSocietes.Societes()`,
  `CreerPorteeSociete`, une base en erreur n'arrête pas les suivantes. C'est le modèle à suivre pour l'exécuteur.
- `UniteEcriture` (`socle/dotnet/LogiBTP.Socle.Donnees/UniteEcriture.cs`) : `CommencerAsync` (vraie transaction ou point
  de sauvegarde), `ParElementAsync` (une transaction par élément → `RapportLot<T>`), `ApresValidation`.
- Types d'écriture (`EcrituresBtp.Routes`) : 25 routes de type `Lot`. Droits (`SpecialisationDroitsBtp.Routes`) : la
  reprise est en `ModeRoute.Parametrage`, la diffusion en `ModeRoute.Session`.
- Le socle n'a **pas de scripts SQL** (`socle/` sans dossier `db`) : la table des tâches (D1) vit dans un module.

## 4. Mesures

`logibtp_demo` (5433) est presque vide (8 chantiers, 82 personnes, 52 éléments, aucune pièce) : aucune route n'y dure.
La base volumineuse de développement est `logibtp_reprise` (2,8 Go, reprise d'une base réelle) : 841 chantiers,
57 607 pièces, 1 570 541 lignes, 450 270 faits de rentabilité, 4 976 éléments, 2 088 personnes, aucun mouvement de
stock. Les durées ci-dessous sont **estimées** d'après ces volumes et le code (lecture seule de la base, aucune route
lancée : la mesure réelle est le premier pas de chaque lot de migration, voir § 7).

| Route (`POST`) | Ce qu'elle fait | Estimation sur `logibtp_reprise` | Candidate |
|---|---|---|---|
| `/api/reprise/executer` | reprise MDE / Optim | **heures** (déjà en 202) | oui (migration du mécanisme) |
| `/api/comptabilite/export` | toutes les pièces de la période → écritures (`ReglesEcritures` par pièce), une transaction | **minutes** sur un exercice (≈ 20 000 pièces) | **oui, la plus longue après la reprise** |
| `/api/execution/etats-types/{type}/appliquer` | toutes les pièces en cours du type : une lecture et une écriture d'étapes **par pièce** (N+1) | minutes (milliers de pièces) | oui |
| `/api/documents/plusieurs` | transformation de plusieurs pièces (moteur par pièce) | proportionnel au choix ; minutes au-delà de quelques centaines | oui |
| `/api/rentabilite/recalculer-tout` | **met en file** les 841 chantiers ouverts (rapide) ; le calcul est fait par `PlanificateurRentabilite` à 20 chantiers / 5 s | requête : secondes ; recalcul effectif : ≥ 4 min + calcul | oui (suivre la vidange de la file, annoncer la fin) |
| `/api/ged/indexation` | extraction du texte de 200 documents par appel | minutes (fichiers volumineux, PDF) | oui |
| `/api/ged/retention/appliquer` | archivage des documents échus | dépend du nombre échu | oui |
| `/api/stock/revaloriser` | PMP de tous les articles mouvementés, requêtes **par article** | minutes avec un stock réel (0 ici) | oui |
| `/api/bibliotheque/recalcul` | coefficients et prix de 5 000 éléments, ouvrages recalculés | dizaines de secondes | oui (aussi appelé par `PUT /api/bibliotheque/periodes`) |
| `/api/relances/lots` | préparation d'un lot de relances | secondes à minutes (pièces en attente) | à mesurer |
| `/api/pointage/valoriser`, `/api/pointage/export` | période × salariés | secondes à minutes | à mesurer |
| `/api/stock/inventaires/{id}/generer`, `…/valider` | un lieu : lignes d'inventaire, mouvements | secondes | non, sauf mesure contraire |
| `/api/comptabilite/tiers/generer` | 2 088 tiers en mémoire, une écriture groupée | secondes | non, sauf mesure contraire |
| `/api/mail/traiter`, `/api/notifications/executer`, `/api/facture-electronique/releve`, `…/encaissements/validation`, `…/ereporting/periodes/preparation`, `/api/pointage/synthese/(de)valider`, `/api/stock/marquer`, `/api/ressources/materiels/pleins-carburant`, `/api/relances/lots/{id}/annuler` | déclenchements manuels de traitements bornés ou appels externes | secondes | non, sauf mesure contraire |
| `/api/listes/lot` | lecture paginée (une page) | secondes | non (lecture) |

## 5. Proposition

### 5.1 Découpage

- **Socle** (sans métier, sans SQL) :
  - `LogiBTP.Socle.Web` : contrat d'un traitement (`ITraitementLong` : code du traitement, clé de périmètre, exécution
    avec un rapporteur d'avancement et un jeton d'arrêt, résultat JSON), état d'une tâche, abstraction du magasin des
    tâches (`IMagasinTaches`, implémentée par le module), **exécuteur** `BackgroundService` : une file par base (D2),
    lecture des tâches en attente, portée de la société (`CreerPorteeSociete`), annonce par le `Diffuseur` (sujet commun
    `traitements`), avancement publié au plus une fois par seconde ; magasin **en mémoire** pour les tests.
  - Codes communs (`socle/js/src/codes.js` ↔ `Codes.cs`) : `ETAT_TRAITEMENT` (`EN_ATTENTE`, `EN_COURS`, `TERMINE`,
    `ERREUR`, `INTERROMPU`, `ARRETE`), erreurs (`TRAITEMENT_INTROUVABLE`…), sujet de diffusion.
  - `socle/js` : déplacement de `diffusion.js` (aujourd'hui dans `client/src/app/`) et composant client commun
    `suivreTraitement` (réponse 202 → suivi par diffusion, lecture d'état à la reconnexion, avancement affiché, message
    de fin par `notifier`, promesse résolue avec le résultat).
- **Module** (nouveau, `modules/traitement`, obligatoire) : table des tâches par base (D1), magasin PostgreSQL,
  routes `GET /api/traitements/{id}`, `GET /api/traitements` (mes tâches en cours / récentes), `POST
  /api/traitements/{id}/arreter`, écran ou panneau « Traitements » ; purge des anciennes tâches.
- **Modules métier puis cœur** : chaque route candidate devient un traitement (le module déclare son `ITraitementLong`,
  sa route rend `202`) ; le cœur déclare les routes (`EcrituresBtp.Routes`, `SpecialisationDroitsBtp.Routes`) et les
  écrans appellent `suivreTraitement`. La reprise passe en dernier sur le mécanisme commun.

### 5.2 File, doublons, transactions

- Une file par base (D2) : l'exécuteur prend la plus ancienne tâche `EN_ATTENTE` dont aucune tâche **identique** n'est
  `EN_COURS` (D3) ; la prise est atomique en base (`UPDATE … WHERE etat = 'EN_ATTENTE' … RETURNING`, ou
  `FOR UPDATE SKIP LOCKED`) pour rester juste si l'API a un jour plusieurs instances.
- Identité (D3) : code du traitement + clé de périmètre calculée par le traitement (ex. export comptable : période et
  types ; états-types : type d'ordre ; recalcul de la rentabilité : base entière). Une demande identique à une tâche
  déjà **en attente** (pas encore commencée) : à trancher (Q3).
- L'état de la tâche s'écrit **hors de la transaction du traitement** (connexion propre du magasin) : l'avancement est
  visible pendant le calcul et l'erreur reste inscrite quand la transaction du traitement est annulée.
- Le traitement garde ses transactions par l'unité d'écriture du socle (`db.Unite()`, `ParElementAsync` pour les lots
  par élément) ; jamais de `Database.BeginTransaction`.
- Délai des commandes : la portée de la tâche peut porter un délai plus long que les 30 s par défaut (comme la reprise,
  `RepriseBase.ConnexionCible`).

### 5.3 Redémarrage de l'API (D1)

Au démarrage, pour chaque base : les tâches `EN_COURS` passent `INTERROMPU` (leur transaction a été annulée par la
coupure ; un lot par élément peut avoir validé une partie) ; les tâches `EN_ATTENTE` sont reprises par la file (Q5).
L'arrêt propre (`ApplicationStopping`) annule le jeton des tâches en cours.

### 5.4 Interface

- La réponse `202` porte l'instantané de la tâche (`Location: /api/traitements/{id}`) ; l'écran affiche « en file » ou
  l'avancement, l'utilisateur peut quitter la page : l'annonce de fin arrive partout (abonnement global de
  l'application) et `notifier` affiche le message de fin (succès, erreur, lien vers le résultat).
- Le bouton qui lance un traitement est inactif tant qu'une tâche identique de l'utilisateur est en attente ou en cours.
- Textes, icônes et couleurs par le dictionnaire et le thème (aucun en dur), fenêtres par le socle.

## 6. Points à trancher

Repris avec options et recommandation dans [traitements-longs-questions.md](plans/traitements-longs-questions.md) :
emplacement de la table (module dédié ou module existant), demande identique déjà en attente, degré de parallélisme
d'une file, droits de consultation d'une tâche, confidentialité des événements diffusés, comportement au redémarrage,
durée de conservation, arrêt demandé, plusieurs instances de l'API, routes du premier lot de migration, sort des routes
courtes déclarées `Lot`, avenir du suivi propre de la reprise.

## 7. Mesure à faire avant chaque migration

Avant de faire passer une route au modèle, la mesurer sur `logibtp_reprise` (copie jetable de la base, jamais la base
elle-même pour une écriture) : durée de la requête par `curl -w %{time_total}` contre l'API de développement, consignée
dans le plan. Une route qui reste sous 30 s sur la base volumineuse n'est pas migrée.
