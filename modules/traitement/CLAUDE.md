# Module Traitement – contexte

- Détail à lire avant de toucher une partie (inventaire, modèle de données, règles du magasin, routes) : [TRAITEMENT.md](../../documentation/modules/TRAITEMENT.md).
- Analyse : [ANALYSE-TRAITEMENTS-LONGS.md](../../documentation/conception/ANALYSE-TRAITEMENTS-LONGS.md) ; plan et décisions (Q1…Q23) : [traitements-longs.md](../../documentation/conception/plans/traitements-longs.md), [traitements-longs-questions.md](../../documentation/conception/plans/traitements-longs-questions.md).

## Rôle
- Module **obligatoire** des traitements longs du serveur : magasin durable des tâches en PostgreSQL (table `traitement`, préfixe `tra_`), routes de suivi, reprise au démarrage, purge nocturne, panneau client de suivi.
- Le contrat et la mécanique sont dans le socle (`socle/dotnet/LogiBTP.Socle.Web/Traitements`, détail dans `documentation/modules/SOCLE.md`) : `ITraitementLong`, `ContexteTraitement`, `IMagasinTaches` (+ magasin en mémoire), `ExecuteurTraitements` (une file par base, plafonds), `ServiceTraitements.SoumettreEtAccepterAsync` (réponse `202`), `DiffusionTraitements` (sujet `traitements`). Ce module ne fournit que le magasin `MagasinTachesPg` et le suivi.
- Un module métier déclare un traitement par le contrat du socle, sans référencer ce module (ex. `TraitementTransformationMultiple` du module Document, `TraitementReprise` du cœur).

## Dépendances
- .NET : `LogiBTP.Traitements.Web` → `LogiBTP.Socle.Web`, Npgsql. JS `@logibtp/traitement` → `@logibtp/socle` seul. Jamais du cœur ni d'un autre module.
- Branchement par le cœur : `Program.cs` (`AddModuleTraitement` **avant** `AddTraitements`, qui garde sinon le magasin en mémoire par `TryAdd` ; `AddTraitement<T>()` par traitement ; `IReevaluationDroitsTraitement` = `ReevaluationDroitsBtp` de `Btp/TraitementsBtp.cs` ; `MapModuleTraitement`), routes déclarées dans `SpecialisationDroitsBtp.Routes` (`/api/traitements`, session : contrôle par tâche dans le module) et `EcrituresBtp.Routes` (`arreter`, `relancer`) ; client : `client/src/app/traitements.js` (`declarerTraitement(code, { libelle, lien })`, abonnement global, `IconeTraitements` du bandeau), page `/parametres/traitements` (`pages/traitements.js`, `PanneauTraitements` en administration).

## Repères
- États `ETAT_TRAITEMENT` et erreurs `ERREUR_TRAITEMENT` (`TRAITEMENT_INTROUVABLE`, `TRAITEMENT_NON_ARRETABLE`, `TRAITEMENT_NON_RELANCABLE`) : codes du socle (`socle/js/src/codes.js` ↔ C#), jamais en dur.
- Le magasin ouvre sa propre connexion (celle de `SocieteCourante`) à chaque méthode : il écrit hors de la transaction du traitement ; dates par le `TimeProvider`.
- Une seule attente par `(tra_code, tra_cle)` (index unique partiel) : une demande identique se **rattache** à la tâche en attente ; deux identiques ne tournent jamais ensemble ; prise sous verrou consultatif de transaction et `FOR UPDATE SKIP LOCKED`.
- Arrêt lu en base à chaque battement ; une tâche `EN_COURS` au battement périmé (2 min) passe `INTERROMPU` au démarrage et n'est jamais relancée d'elle-même ; relance manuelle = nouvelle tâche identique.
- `tra_resultat` : JSON court (16 Kio au plus), aucune colonne binaire ; message d'erreur masqué et tronqué.
- Droits : lecture par le demandeur, un compte rattaché, l'administrateur ou qui a le droit du nœud et de l'action d'origine (sinon 404) ; arrêt et relance : demandeur ou administrateur. Les droits du demandeur sont réévalués à la prise de la tâche (hors requête).
- Réglages : section `ModuleTraitement` (`BattementPerime`, `ConservationJours` 30, `HeurePurge` 3 h, `PurgeActive`, `LimiteListe`, `Recentes`).
- Schéma : `db/1.1_traitement.sql` (mineure 1.1, `IF NOT EXISTS`) ; tout nouveau script est une mineure suivante, puis `npm run manifeste`.
- Client : état sans DOM dans `js/src/panneau.js` (testé seul), interface dans `js/ui/panneau-traitements.js` ; textes `traitement.*`, icônes et variables `--traitement-*` par `js/personnalisation/` (couche déclarée dans `client/personnalisation/couches.js`) ; fenêtres `confirmer` / `ouvrirModale`, filtres `creerCombo`, raccourci `actualiser` du groupe `traitements`.
- Reportés (TODO) : multi-instance complet (`LISTEN / NOTIFY`), notification en base de la fin d'un traitement, outil MCP de suivi.

## Tests
- `npm test --workspace @logibtp/traitement` ; `dotnet test modules/traitement/dotnet/LogiBTP.Traitements.Tests` avec `LOGIBTP_TEST_PG` (base jetable créée puis supprimée ; sans la variable, les tests base ne font rien).
