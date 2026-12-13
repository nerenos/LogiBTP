# Module Traitement – référence détaillée

Référence lue à la demande. Analyse : [ANALYSE-TRAITEMENTS-LONGS.md](../conception/ANALYSE-TRAITEMENTS-LONGS.md) ; plan et écarts
de chaque lot : [traitements-longs.md](../conception/plans/traitements-longs.md) ; décisions : [traitements-longs-questions.md](../conception/plans/traitements-longs-questions.md).

## Rôle
Module **obligatoire** (Q1) qui range les tâches des traitements longs du serveur en PostgreSQL. Le contrat d'un traitement
(`ITraitementLong`), l'exécuteur par base, la soumission (réponse `202`) et l'annonce par diffusion sont dans le socle
(`socle/dotnet/LogiBTP.Socle.Web/Traitements`) ; le module fournit le magasin durable (`IMagasinTaches`). Il ne dépend que du
socle. Schéma, magasin, routes de suivi, reprise au démarrage, purge et panneau client ; branché par le cœur (lots 8 et 9,
voir `modules/traitement/CLAUDE.md`).

## Inventaire
- `modules/traitement/db/1.1_traitement.sql` : mineure 1.1 (premier script du module), rejouable sans dommage (`IF NOT EXISTS`).
- `dotnet/LogiBTP.Traitements.Web/MagasinTachesPg.cs` : `IMagasinTaches` sur Npgsql ; chaque méthode ouvre sa propre
  connexion (celle de la `SocieteCourante`), donc hors de la transaction du traitement ; dates fournies par le `TimeProvider`.
- `dotnet/LogiBTP.Traitements.Web/Extensions.cs` : `AddModuleTraitement(configuration?)` (magasin en singleton, **avant** `AddTraitements`
  qui enregistre le magasin en mémoire par `TryAdd` ; service de suivi, reprise, purge) et `MapModuleTraitement` (routes).
- `ServiceSuiviTraitements.cs` (lecture, liste, arrêt, relance ; `VueTache`), `DemarrageTraitements.cs` (reprise au démarrage),
  `PurgeTraitements.cs` (purge nocturne), `OptionsModuleTraitement.cs` (section `ModuleTraitement`).
- `dotnet/LogiBTP.Traitements.Tests/RoutesTraitementsTests.cs` : suivi, droits, reprise, purge (base jetable).
- `dotnet/LogiBTP.Traitements.Tests/MagasinTachesPgTests.cs` : mêmes cas que `MagasinTachesMemoireTests` du socle, plus la
  concurrence ; chaque test crée une base jetable à partir de `LOGIBTP_TEST_PG` (compte pouvant créer une base), y joue le script
  deux fois, puis la supprime ; sans variable les tests ne font rien.

## Client (`modules/traitement/js`, espace `@logibtp/traitement`)
- `src/panneau.js` (réexporté par `src/index.js`) : état sans DOM, testé seul : `compter` (en cours, en attente), `trier`, `actionsPermises` (arrêt : en attente ou en cours arrêtable, droit `peut_arreter` du serveur, arrêt pas déjà demandé ; relance : tâche finie et `peut_relancer` ; résultat : `TERMINE`), `filtrer`, `demandeurs`, `remplacer`.
- `ui/panneau-traitements.js` : `PanneauTraitements(zone, options)` (liste, état et avancement par `etatTraitementHtml` du socle, écoute du sujet `traitements`, arrêt par `confirmer`, relance, lien vers le résultat, `administration: true` pour la page de toute la base avec filtres en `creerCombo`) et `IconeTraitements(bouton, options)` (pastille du nombre de tâches actives, panneau dans une fenêtre `ouvrirModale`). Options fournies par le cœur : `libelle(code)`, `lien(tache)`, `suivre(instantane, tache)`, `erreur(e)`, `api`. Raccourci `actualiser` du groupe `traitements` (`declarerRaccourcis`).
- `personnalisation/fr.json` (clés `traitement.*`), `images/icones.json`, `theme.css` (variables `--traitement-*`), `ui/traitement.css`. Couche déclarée dans `client/personnalisation/couches.js` ; branchement dans l'application : `client/src/app/traitements.js`, `pages/traitements.js`.
- Tests : `npm test --workspace @logibtp/traitement` (`js/test/panneau.test.js`).

## Modèle de données (table `traitement`, préfixe `tra_`)
Identifiant `tra_id` (UUID), ordre de file `tra_ordre` (BIGSERIAL), `tra_code`, `tra_cle` (clé de périmètre), `tra_parametres`
(JSONB), `tra_etat` (CHECK sur `ETAT_TRAITEMENT`), demandeur (`tra_demandeur`, `tra_profil`, `tra_groupe`, `tra_usurpateur`,
`tra_delegation`, `tra_client`), `tra_rattaches` (JSONB : comptes rattachés pendant l'attente, Q2), `tra_noeud` / `tra_action`
(route d'origine), `tra_arretable`, `tra_demande_le`, `tra_commence_le`, `tra_fini_le`, `tra_etape`, `tra_faits`, `tra_total`,
`tra_resultat` (JSONB court, Q14, 16 Kio au plus vérifiés par le magasin), `tra_erreur_code`, `tra_erreur_message` (masqué,
1000 caractères), `tra_arret_demande`, `tra_instance`, `tra_battement` (Q9). Aucune colonne binaire.
Index : `(tra_etat, tra_ordre)` (prise) ; **unique partiel** `(tra_code, tra_cle)` où `EN_ATTENTE` (rattachement, Q2 a) ;
partiel `(tra_code, tra_cle)` où `EN_COURS` (identique en cours, D3) ; `tra_fini_le` (purge) ; `(tra_demandeur, tra_ordre DESC)`.

## Règles du magasin
- Création : `INSERT … ON CONFLICT … DO NOTHING` sur l'index unique des attentes ; en conflit, `UPDATE` du rattachement
  (demandeur ou compte déjà présent : inchangé) ; reprise de la boucle si la tâche est prise entre les deux (concurrence sûre).
- Prise : une transaction qui prend un verrou consultatif de transaction (clé constante, propre à la base) puis une seule
  requête : plus ancienne `EN_ATTENTE` sans identique `EN_COURS`, tant que le nombre de tâches en cours est sous le plafond,
  `FOR UPDATE SKIP LOCKED` ; le verrou évite que deux instances dépassent le plafond ou lancent deux identiques ensemble.
- Avancement : met à jour étape (tronquée à 200), faits, total et battement, rend `tra_arret_demande` (lu en base à chaque
  battement, Q8, Q9). Fin : `TERMINE` ou `ARRETE` seulement depuis `EN_COURS` ; échec depuis `EN_ATTENTE` ou `EN_COURS`.
- Arrêt : une attente passe `ARRETE` ; une tâche en cours arrêtable reçoit l'arrêt demandé ; sinon 409
  `TRAITEMENT_NON_ARRETABLE` ; inconnue : 404 `TRAITEMENT_INTROUVABLE`.
- Interruption (battement antérieur à une date, tâches `EN_COURS`) et purge (tâches finies avant une date) : utilisées par la reprise au démarrage et la purge.

## Reprise et purge
- **Démarrage** (`DemarrageTraitements`, par société) : tâches `EN_COURS` dont le battement a plus de `BattementPerime` (2 min) → `INTERROMPU` (jamais relancées d'elles-mêmes, Q6) ; battement récent = instance vivante, tâche laissée ; `EN_ATTENTE` laissées à la file de l'exécuteur ; une base injoignable est notée sans bloquer l'API.
- **Purge** (`PurgeTraitements`) : chaque nuit (`HeurePurge`, 3 h locale), tâches finies depuis plus de `ConservationJours` (30, Q7) supprimées ; interrompt aussi les battements périmés.
- Réglages (section `ModuleTraitement`) : `BattementPerime`, `ConservationJours`, `HeurePurge`, `PurgeActive`, `LimiteListe` (200), `Recentes` (1 jour : tâches finies gardées dans la liste).

## Routes
Sous `/api/traitements` (extension `MapModuleTraitement`), JSON en snake_case. Le contrôle se fait par tâche dans le service ; la déclaration des droits (`SpecialisationDroitsBtp.Routes`) et des écritures (`EcrituresBtp.Routes`) est celle du cœur (lot 8).
- `GET /traitements` : tâches du compte (demandées ou rattachées), actives ou finies depuis un jour ; toutes celles de la base pour l'administrateur.
- `GET /traitements/{id}` : `id`, `code`, `etat`, `etape`, `faits`, `total`, `pourcentage`, `rattachee` (champs de `InstantaneTache`), `resultat` (JSON décodé), `erreur_code`, `erreur_message`, `demandeur`, `rattaches`, `demande_le`, `commence_le`, `fini_le`, `arretable`, `arret_demande`, `peut_arreter`, `peut_relancer`. Lisible par le demandeur, un compte rattaché, l'administrateur ou qui a le droit du nœud et de l'action enregistrés avec la tâche (`IDroits`, Q4 b) ; sinon 404 `TRAITEMENT_INTROUVABLE`.
- `POST /traitements/{id}/arreter` : demandeur ou administrateur (403 sinon) ; attente → `ARRETE` ; en cours arrêtable → arrêt demandé ; sinon 409 `TRAITEMENT_NON_ARRETABLE`.
- `POST /traitements/{id}/relancer` : demandeur ou administrateur, tâche finie seulement (409 `TRAITEMENT_NON_RELANCABLE`) ; crée une tâche identique (mêmes paramètres, nœud et action) et rend le `202`.

## Tests
`dotnet test modules/traitement/dotnet/LogiBTP.Traitements.Tests` avec `LOGIBTP_TEST_PG` (voir `db/CLAUDE.md`).
