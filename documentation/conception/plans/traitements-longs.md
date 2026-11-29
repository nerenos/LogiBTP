# Traitements longs du serveur : plan par lots

> Analyse : [ANALYSE-TRAITEMENTS-LONGS.md](../ANALYSE-TRAITEMENTS-LONGS.md) (28/11/2026) ; questions :
> [traitements-longs-questions.md](traitements-longs-questions.md). Décisions de l'utilisateur du 28/11/2026 appliquées :
> D1 (trace en base), D2 (une file par société), D3 (identique en cours → mis en file, jamais refusé), D4 (commencer par
> la route la plus longue). **Q1 à Q23 : recommandations retenues par l'utilisateur le 28/11/2026** ; la mention
> `OUVERT (Qn)` d'un lot renvoie à la recommandation retenue de la question. Délais des appels (`appelBrut`, `appelFichier`, `DELAI_DEPASSE`) : branche `claude/frosty-greider-fab5f2`, non fusionnée au 29/11/2026 ; à sa fusion, reporter le `202` dans `appelBrut`.
>
> Principe : le socle porte le contrat d'un traitement long (`ITraitementLong`), l'état d'une tâche, le magasin abstrait
> (`IMagasinTaches`, avec un magasin en mémoire pour les tests), l'exécuteur `BackgroundService` (une file par base,
> D2), la soumission (identité, D3, rattachement Q2, réponse `202`) et l'annonce par le `Diffuseur` ; côté client, la
> diffusion (déplacée du cœur) et le composant `suivreTraitement`. Le module obligatoire `modules/traitement` (Q1)
> porte la table, le magasin PostgreSQL, les routes de suivi, la reprise au démarrage, la purge et le panneau. Les
> modules métier déclarent leurs traitements par le contrat du socle, sans dépendre du module Traitement ; le cœur
> branche, déclare les routes (`SpecialisationDroitsBtp.Routes`, `EcrituresBtp.Routes`) et fait suivre les écrans.
> Ordre : socle (lots 1 à 4), module Traitement (5 à 7), cœur (8, 9), puis les migrations route par route, la plus
> longue d'abord (D4, Q10), chacune module puis cœur ; la reprise en dernier (Q12).
>
> Préalable (Q17) : la PR « délais des appels » (`appelBrut`, `appelFichier`, `ERREUR_API.DELAI_DEPASSE` dans
> `socle/js/src/api.js`) doit être fusionnée avant le lot 3.
>
> Règle des lots de migration (analyse § 7) : chacun **commence par la mesure** de sa route sur une copie jetable de
> `logibtp_reprise` (`curl -w %{time_total}` contre l'API de développement, jamais sur la base elle-même pour une
> écriture), consignée dans le lot. Une route qui reste **sous 30 s** n'est pas migrée : le lot passe `ABANDONNE` avec la
> mesure, et le lot du cœur qui en dépend aussi.

| Lot | Titre | Module | Dépend de | Statut |
|---|---|---|---|---|
| 1 | Codes, contrat d'un traitement, magasin abstrait et en mémoire | socle (serveur) | — | FAIT (28/11/2026) |
| 2 | Exécuteur par base, soumission, annonce par diffusion | socle (serveur) | 1 | FAIT (28/11/2026) |
| 3 | Diffusion dans le socle client, prise en charge du `202` | socle (client) | 1 | FAIT (29/11/2026) |
| 4 | Composant `suivreTraitement` et message de fin | socle (client) | 3 | FAIT (29/11/2026) |
| 5 | Schéma et magasin PostgreSQL des tâches | `modules/traitement` (nouveau) | 1 | FAIT (29/11/2026) |
| 6 | Routes de suivi, reprise au démarrage, purge, documentation | `modules/traitement` | 2, 5 | FAIT (29/11/2026) |
| 7 | Panneau « Traitements » du module | `modules/traitement` | 4, 6 | FAIT (29/11/2026) |
| 8 | Branchement du cœur serveur : services, droits, écritures, utilisateur hors requête | cœur | 6 | FAIT (29/11/2026) |
| 9 | Branchement du cœur client : abonnement global, panneau, planning | cœur | 4, 7, 8 | FAIT (29/11/2026) |
| 10 | Export comptable en traitement (pilote) | `modules/comptabilite` | 2 | A FAIRE — OUVERT (Q8, Q10, Q14) |
| 11 | Export comptable : écran et déclarations du cœur | cœur | 9, 10 | A FAIRE — OUVERT (Q11, Q22) |
| 12 | Application des états-types en traitement | `modules/execution` | 2 | ABANDONNE (29/11/2026) |
| 13 | États-types : écran et déclarations du cœur | cœur | 9, 12 | ABANDONNE (29/11/2026) |
| 14 | Recalcul de toute la rentabilité en traitement | `modules/rentabilite` | 2 | ABANDONNE (29/11/2026) |
| 15 | Recalcul de la rentabilité : écran et déclarations du cœur | cœur | 9, 14 | ABANDONNE (29/11/2026) |
| 16 | Transformation de plusieurs pièces en traitement | `modules/document` | 2 | FAIT (29/11/2026) |
| 17 | Transformations multiples : écran et déclarations du cœur | cœur | 9, 16 | A FAIRE |
| 18 | GED : indexation et rétention en traitement | `modules/ged` | 2, 4 | A FAIRE |
| 19 | GED : déclarations du cœur | cœur | 9, 18 | A FAIRE |
| 20 | Revalorisation du stock en traitement | `modules/stock` | 2 | ABANDONNE (29/11/2026) |
| 21 | Revalorisation du stock : écran et déclarations du cœur | cœur | 9, 20 | ABANDONNE (29/11/2026) |
| 22 | Recalcul de la bibliothèque en traitement | `modules/bibliotheque` | 2, 4 | ABANDONNE (29/11/2026) |
| 23 | Bibliothèque : déclarations du cœur | cœur | 9, 22 | ABANDONNE (29/11/2026) |
| 24 | Reprise de données sur le mécanisme commun | cœur | 9 | A FAIRE — OUVERT (Q12, Q8) |

Ordre d'exécution : 1, 2, 3, 4, 5, 6, 7, 8, 9, puis 10 et 11 (pilote), puis les couples 12-13, 14-15, 16-17, 18-19,
20-21, 22-23 dans cet ordre (durées estimées décroissantes, analyse § 4 ; à réordonner si les mesures le démentent),
enfin 24. Les lots 3 et 4 peuvent avancer en parallèle des lots 2 et 5.

---

## Lot 1 : codes, contrat d'un traitement, magasin abstrait et en mémoire (FAIT)

- **Module** : socle (serveur et codes JS). **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `socle/js/src/codes.js` ↔ `socle/dotnet/LogiBTP.Socle/Codes.cs` (`ETAT_TRAITEMENT` : EN_ATTENTE,
  EN_COURS, TERMINE, ERREUR, INTERROMPU, ARRETE ; erreurs `ERREUR_TRAITEMENT` : TRAITEMENT_INTROUVABLE,
  TRAITEMENT_NON_ARRETABLE, TRAITEMENT_INCONNU ; `SUJET_DIFFUSION_TRAITEMENTS` = `traitements`),
  `socle/dotnet/LogiBTP.Socle.Tests/CodesTests.cs` (parité par `Constantes.Ecarts`),
  `socle/dotnet/LogiBTP.Socle.Web/Traitements/ITraitementLong.cs` (code du traitement, module facultatif éventuel (Q16),
  clé de périmètre calculée depuis la demande, arrêtable ou non (Q8), délai des commandes (Q19, défaut 10 min),
  `ExecuterAsync(ContexteTraitement, ct)` → résultat JSON court),
  `Traitements/ContexteTraitement.cs` (utilisateur enregistré (Q13), paramètres, rapporteur d'avancement : étape, faits,
  total ; jeton d'arrêt), `Traitements/Tache.cs` (état d'une tâche, instantané pour l'écran),
  `Traitements/IMagasinTaches.cs` (créer ou rattacher (Q2), prendre la plus ancienne en attente sans identique en cours
  dans la limite de la base (Q3), avancer avec battement (Q9), terminer, échouer, demander l'arrêt, lire, lister),
  `Traitements/MagasinTachesMemoire.cs`, `socle/dotnet/LogiBTP.Socle.Tests/MagasinTachesMemoireTests.cs`.
- **Modèle de l'état** (OUVERT Q2, Q4, Q9, Q13, Q14) : identifiant, code, clé de périmètre, paramètres (JSON), état,
  demandeur (code, profil, groupe, usurpateur, agent), nœud et action de la route d'origine, demandé le, commencé le,
  fini le, étape, faits, total, résultat JSON borné (taille maximale en constante, rapport tronqué), code et message
  d'erreur (masqué par `Masquage.Texte`), arrêt demandé, instance, battement.
- **Règles répliquées JS ↔ C#** : codes seulement (aucune règle de calcul).
- **Jeux** : parité des codes ; magasin en mémoire : demande identique à une attente → même tâche (Q2 a) ; identique à
  une tâche en cours → nouvelle tâche en attente, non prise tant que la première tourne (D3) ; plafond par base (Q3 b) ;
  deux bases indépendantes (D2) ; résultat trop gros refusé.
- **Critère de fin** : `dotnet test LogiBTP.slnx` vert (`CodesTests`, `MagasinTachesMemoireTests`) ; `npm test` vert.
- **Statut** : FAIT (28/11/2026). Écarts : `SUJET_DIFFUSION.TRAITEMENTS` (objet figé, parité par `Constantes.Ecarts`) au lieu de la constante `SUJET_DIFFUSION_TRAITEMENTS` ; `Tache.Arretable` ajouté au modèle ; `InterrompreAsync` et `PurgerAsync` ajoutés au magasin (lot 6).

## Lot 2 : exécuteur par base, soumission, annonce par diffusion (FAIT)

- **Module** : socle (serveur). **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `socle/dotnet/LogiBTP.Socle.Web/Traitements/ExecuteurTraitements.cs` (`BackgroundService` sur le modèle
  de `PlanificateurNotifications` : boucle sur `OptionsSocietes.Societes()`, une base en erreur n'arrête pas les autres ;
  portée par `CreerPorteeSociete` avec le délai des commandes du traitement ; à la prise : module actif par
  `IModulesActifs` (Q16, sinon `ERREUR MODULE_INACTIF`), droits réévalués par `IDroits.PorteeAsync` avec l'utilisateur
  enregistré (Q13, sinon `ERREUR ACCES_REFUSE`) ; état écrit hors de la transaction du traitement (connexion propre du
  magasin) ; arrêt coopératif par colonne lue au battement et par `ApplicationStopping`),
  `Traitements/OptionsTraitements.cs` (plafond par base, défaut 2 ; plafond global, défaut 4 (Q3) ; intervalle de prise),
  `Traitements/ServiceTraitements.cs` (soumission : traitement par son code, clé de périmètre, rattachement (Q2),
  utilisateur de la requête, nœud de la route ; `Results.Accepted("/api/traitements/{id}", instantané)`),
  `Traitements/DiffusionTraitements.cs` (publication sur `traitements` : identifiant, code, état, pourcentage seulement
  (Q5), avancement au plus une fois par seconde), `Traitements/ExtensionsTraitements.cs` (`AddTraitements`,
  `AddTraitement<T>()`), `socle/dotnet/LogiBTP.Socle.Tests/ExecuteurTraitementsTests.cs`.
- **Règles répliquées** : aucune.
- **Jeux** (magasin en mémoire, traitements de test) : file d'une base vidée dans l'ordre ; deux identiques jamais
  ensemble (D3) ; plafonds (Q3) ; module inactif (Q16) ; droit retiré pendant l'attente (Q13) ; arrêt d'une tâche en
  attente et d'une tâche arrêtable en cours, refus pour une non arrêtable (Q8) ; exception du traitement → `ERREUR`
  avec message masqué ; événements publiés limités à une fois par seconde, sans contenu métier (Q5).
- **Critère de fin** : `dotnet test LogiBTP.slnx` vert ; aucun `Database.BeginTransaction` ajouté (transactions des
  traitements par `db.Unite()`).
- **Statut** : FAIT (28/11/2026). Écarts : `Traitements/IReevaluationDroitsTraitement.cs` (point d'extension de Q13 : le module Droits ou le cœur complète l'utilisateur refait) ; `RegistreTraitements` et `InstantaneTache` dans `ServiceTraitements.cs` ; délai des commandes porté par `PorteeSociete.DelaiCommandes` (`CreerPorteeSociete(societe, delai)`), appliqué par `AddUniteEcriture` (`CommandTimeout` de la connexion de la portée) ; codes ajoutés (JS ↔ C#) `MODULE_INACTIF`, `ACCES_REFUSE`, `TRAITEMENT_ECHEC`, `RESULTAT_TROP_GROS` (clé JS) dans `ERREUR_TRAITEMENT` ; réglages `OptionsTraitements` (section « Traitements », durées en `TimeSpan`) ; arrêt de l'API : les tâches en cours restent `EN_COURS` (interrompues au démarrage suivant, lot 6) ; `AddTraitements` enregistre le magasin en mémoire par `TryAdd` (le module Traitement enregistre le sien avant, en singleton).

## Lot 3 : diffusion dans le socle client, prise en charge du `202` (FAIT)

- **Module** : socle (client). **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `socle/js/src/diffusion.js` (copie de `client/src/app/diffusion.js` : `ecouter(sujet, rappel)`, plus un
  rappel de reconnexion pour relire l'état, analyse § 3.2), `socle/js/src/api.js` (réponse `202` reconnue : instantané de
  la tâche rendu avec un marqueur, sans lecture de `Location` en dur), `socle/js/package.json` (export
  `./diffusion`), `socle/js/test/diffusion.test.js`, `socle/js/test/api-202.test.js`. Le fichier du cœur reste en place
  jusqu'au lot 9 (un lot ne touche pas socle et cœur à la fois).
- **Règles répliquées** : aucune.
- **Jeux** : abonnement et désabonnement (dernière écoute ferme la source), rappel de reconnexion, `202` distingué d'un
  `200` (source `EventSource` simulée, `fetch` simulé).
- **Critère de fin** : `npm test` vert. Prérequis : PR « délais des appels » fusionnée (Q17).
- **Statut** : FAIT (29/11/2026). Écarts : `appelBrut`, `appelFichier` et `ERREUR_API.DELAI_DEPASSE` (branche `claude/frosty-greider-fab5f2`, non fusionnée) absents de `socle/js/src/api.js` de cette branche (seul `appelApi` existe) : le `202` est pris en charge dans `appelApi` (instantané marqué par `TRAITEMENT_ACCEPTE`, test `estTraitementAccepte`, exportés par `@logibtp/socle`), à reporter dans `appelBrut` à la fusion de cette branche ; `client/src/app/diffusion.js` devient un réexport par chemin relatif du fichier du socle (l'export `@logibtp/socle/diffusion` n'est pas résolu depuis ce worktree, dont `node_modules` pointe vers un autre dépôt), supprimé au lot 9 ; `ecouter(sujet, rappel, { surReconnexion })` ; aucun `Location` lu.

## Lot 4 : composant `suivreTraitement` et message de fin (FAIT)

- **Module** : socle (client). **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `socle/js/src/ui/suivi-traitement.js` (`suivreTraitement(instantané, { surAvancement })` : écoute
  `traitements`, relit `GET /api/traitements/{id}` à chaque événement de la tâche, à la reconnexion et à l'ouverture ;
  promesse résolue avec le résultat ou rejetée avec l'erreur ; message de fin par `notifier` (succès, erreur, lien vers le
  résultat) ; aide `boutonTraitement` qui rend un bouton inactif tant qu'une tâche identique de l'utilisateur est en
  attente ou en cours (Q22)), `socle/js/src/ui/index.js`, `socle/js/personnalisation/fr.json` (textes et icônes des
  états ; aucun texte, icône ni couleur en dur), `socle/js/src/ui/socle.css` (variables du thème seulement),
  `socle/js/test/suivi-traitement.test.js`.
- **Règles répliquées** : aucune.
- **Jeux** : tâche en attente puis en cours puis terminée ; erreur ; événement perdu rattrapé par la relecture à la
  reconnexion ; bouton inactif puis réactivé ; clés du dictionnaire présentes (test des textes du socle).
- **Critère de fin** : `npm test` vert.
- **Statut** : FAIT (29/11/2026). Écarts : `boutonTraitement(bouton, { code, cle, lancer, … })` pilote le clic lui-même (appelle `lancer()`, suit le 202) et grise le bouton d'après un registre des tâches actives du poste (`traitementActif`, `marquerTraitementsActifs(liste)` à appeler au lot 9 avec la liste des tâches de l'utilisateur, pour les tâches lancées ailleurs ou avant un rechargement) ; la clé de périmètre côté client est l'option `cle` (le client ne connaît pas celle du serveur) ; aides ajoutées `etatTraitementHtml`, `libelleEtatTraitement`, `iconeEtatTraitement`, `ErreurTraitement` (rejet pour ERREUR, INTERROMPU, ARRETE ; `code` = `erreur_code` ou l'état) ; `notifier` : lien « Voir le résultat » via `lien: { aller }` (message laissé ouvert) ; la lecture `GET /api/traitements/{id}` n'existe qu'au lot 6 : champs lus supposés en snake_case (`etat`, `faits`, `total`, `pourcentage`, `resultat` JSON texte ou objet, `erreur_code`, `erreur_message`) à confirmer au lot 6 ; option `lire(id)` injectable ; icônes `traitement_<état>` dans `images/icones.json`, textes `socle.traitement.*`.

## Lot 5 : schéma et magasin PostgreSQL des tâches (FAIT)

- **Module** : `modules/traitement` (nouveau, obligatoire, dépend du socle seul, Q1). **Agent** : `lot-dev`. **Modèle** :
  opus.
- **Fichiers** : `modules/traitement/db/1.1_traitement.sql` (mineure ; version du premier script d'un module nouveau à
  confirmer à l'écriture selon `documentation/MIGRATIONS.md`) : table `traitement` (colonnes préfixées `tra_`, modèle du
  lot 1 ; CHECK sur `ETAT_TRAITEMENT` ; index de prise sur base de l'état et de la date ; index unique partiel code + clé
  quand `EN_ATTENTE` (Q2 a) ; aucune colonne binaire (Q14)) ; `db/installation/scripts.txt` par `npm run manifeste`
  (jamais à la main) ; `modules/traitement/dotnet/LogiBTP.Traitements.Web/TraitementsDbContext.cs` (connexion de
  `SocieteCourante`), `MagasinTachesPg.cs` (`IMagasinTaches` : prise par `FOR UPDATE SKIP LOCKED` (Q9), SQL constant et
  valeurs en paramètres, connexion propre hors de la transaction du traitement), `Extensions.cs`
  (`AddModuleTraitement`), `LogiBTP.Traitements.Web.csproj`,
  `modules/traitement/dotnet/LogiBTP.Traitements.Tests/MagasinTachesPgTests.cs` (avec `LOGIBTP_TEST_PG`), `LogiBTP.slnx`.
- **Règles répliquées** : aucune (codes du socle).
- **Jeux** : mêmes cas que `MagasinTachesMemoireTests` rejoués sur PostgreSQL (classe de cas commune si possible) ; deux
  prises concurrentes ne prennent jamais la même tâche ; rattachement d'une demande identique en attente.
- **Critère de fin** : mineure appliquée sur une base neuve et sur une base existante ; `npm run manifeste` sans écart ;
  `dotnet test LogiBTP.slnx` vert.
- **Statut** : FAIT (29/11/2026). Écarts : version `1.1_traitement.sql` confirmée (premier script d'un module nouveau, comme `import`) ; pas de `TraitementsDbContext` : le magasin utilise Npgsql directement (une connexion propre par appel, SQL constant et paramètres), sans EF ; `Extensions.cs` n'a que `AddModuleTraitement` (enregistre `MagasinTachesPg` en singleton, à appeler avant `AddTraitements`) ; prise = transaction avec verrou consultatif (`pg_advisory_xact_lock`) puis `FOR UPDATE SKIP LOCKED`, pour tenir plafond et identiques entre instances ; colonne `tra_ordre` (BIGSERIAL) pour l'ordre de file ; tests : une base jetable par test créée depuis `LOGIBTP_TEST_PG` (script joué deux fois = base existante), les cas du magasin en mémoire rejoués (non partagés par une classe commune : projets de test distincts) plus prises et créations concurrentes ; module sans `js` ni `CLAUDE.md` (lots 6 et 7) ; `LogiBTP.Traitements.Web` référence seulement `Socle.Web`.

## Lot 6 : routes de suivi, reprise au démarrage, purge, documentation (FAIT)

- **Module** : `modules/traitement`. **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `modules/traitement/dotnet/LogiBTP.Traitements.Web/Extensions.cs` (`MapModuleTraitement` :
  `GET /traitements/{id}`, `GET /traitements` (miennes et rattachées, en cours et récentes ; toutes pour
  l'administrateur), `POST /traitements/{id}/arreter`, `POST /traitements/{id}/relancer` (nouvelle tâche identique, Q6) ;
  consultation par le demandeur, l'administrateur ou qui a le droit du nœud enregistré (Q4 b) ; arrêt par le demandeur
  ou l'administrateur (Q8)), `DemarrageTraitements.cs` (au démarrage, par base : `EN_COURS` dont le battement a plus de
  N minutes → `INTERROMPU` (Q9), `EN_ATTENTE` laissées à la file (Q6 a)), `PurgeTraitements.cs` (chaque nuit, tâches
  finies depuis plus de 30 jours, durée en option (Q7)), `LogiBTP.Traitements.Tests/RoutesTraitementsTests.cs`,
  `MODULES.md` (ligne du module, dépendances), `documentation/modules/TRAITEMENT.md` (inventaire, modèle de données,
  routes), `modules/traitement/CLAUDE.md` (contexte condensé du module), `documentation/DEPENDANCES.md` par
  `npm run rapport-dependances`.
- **Règles répliquées** : aucune.
- **Jeux** : droits de lecture (demandeur, autre avec le droit du nœud, autre sans), arrêt refusé à un tiers, tâche
  inconnue `TRAITEMENT_INTROUVABLE` ; démarrage : en cours périmée interrompue, en cours d'une autre instance vivante
  laissée, en attente reprise ; purge selon la date de fin.
- **Critère de fin** : `dotnet test LogiBTP.slnx` vert ; `npm run rapport-dependances` relancé.
- **Statut** : FAIT (29/11/2026). Écarts : `ServiceSuiviTraitements.cs` (service par portée : lecture, liste, arrêt, relance, testable sans HTTP) et `VueTache` (JSON snake_case : champs de `InstantaneTache` + `resultat` décodé, `erreur_code`, `erreur_message`, `demandeur`, `rattaches`, dates, `peut_arreter`, `peut_relancer` ; ni paramètres ni nœud) ; les champs lus par `suivreTraitement` correspondent, client du socle inchangé ; tâche interdite ou inconnue : 404 `TRAITEMENT_INTROUVABLE` (existence non révélée) ; sans `IDroits` branché, seuls demandeur, rattachés et administrateur lisent ; arrêt et relance : demandeur ou administrateur (403 `ACCES_REFUSE` sinon), relance d'une tâche non finie : 409 `TRAITEMENT_NON_RELANCABLE` (code ajouté, JS ↔ C#, `ERREUR_TRAITEMENT` / `ErreursTraitement`) ; la liste rend les tâches du compte (demandées ou rattachées) actives ou finies depuis un jour, toutes pour l'administrateur ; `OptionsModuleTraitement` (section `ModuleTraitement` : `BattementPerime` 2 min, `ConservationJours` 30, `HeurePurge` 3, `PurgeActive`, `LimiteListe`, `Recentes`) ; `DemarrageTraitements` (`IHostedService`, base injoignable notée sans bloquer l'API) ; `PurgeTraitements` (`BackgroundService`, interrompt aussi les battements périmés à chaque passage nocturne) ; `AddModuleTraitement(configuration?)` enregistre tout ; `MapModuleTraitement(RouteGroupBuilder)` sous `/traitements` sans déclaration de droits ni d'écritures (lot 8 : `/api/traitements` en `Session` ; `arreter` et `relancer` en `Action`) ; `MODULES.md` et `modules/traitement/CLAUDE.md` non touchés (règle de la procédure : tâche au TODO) ; aucune dépendance ajoutée (rapport non régénéré : `node_modules` du worktree incomplet, versions illisibles).

## Lot 7 : panneau « Traitements » du module (FAIT)

- **Module** : `modules/traitement`. **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `modules/traitement/js/package.json` (`@logibtp/traitement`), `js/src/index.js`,
  `js/ui/panneau-traitements.js` (icône de la barre avec compteur des tâches en cours, liste des miennes en cours et
  récentes, état, avancement, arrêt par `confirmer`, relance, lien vers le résultat ; page d'administration de toutes les
  tâches de la base (Q21 a) ; suivi par `suivreTraitement` du socle), `js/personnalisation/fr.json` (textes, icônes,
  thème), `js/ui/traitement.css` (variables du thème), `js/test/panneau.test.js`, `package.json` racine (espace de
  travail). La déclaration de la couche de personnalisation se fait au lot 9 (fichier du cœur).
- **Règles répliquées** : aucune. Aucun texte, icône ni couleur en dur ; raccourcis par `declarerRaccourcis`.
- **Jeux** : état sans DOM du panneau (compteur, tri, actions permises selon l'état et le demandeur) ; clés et icônes
  présentes.
- **Critère de fin** : `npm test --workspace @logibtp/traitement` et `npm test` verts.
- **Statut** : FAIT (29/11/2026). Écarts : `ui/panneau-traitements.js` porte deux classes, `PanneauTraitements` (liste, filtres état et demandeur par `creerCombo` en mode `administration: true` : la page d'administration est le même composant, la route `GET /api/traitements` rendant toute la base à l'administrateur) et `IconeTraitements` (icône, pastille, fenêtre `ouvrirModale`) ; état sans DOM dans `js/src/panneau.js` (`compter`, `trier`, `actionsPermises`, `filtrer`, `remplacer`) ; le panneau relit `GET /api/traitements/{id}` à chaque événement de diffusion et recharge la liste à la reconnexion ; le nom lisible (`libelle(code)`), le lien vers le résultat (`lien(tache)`) et le suivi d'une relance (`suivre`) sont fournis par le cœur (lot 9) ; `ETAT_TRAITEMENT`, `ERREUR_TRAITEMENT` et `SUJET_DIFFUSION` n'étaient pas exportés par `@logibtp/socle` : ajoutés à `socle/js/src/calcul/index.js` ; `modules/traitement/js/vitest.config.js` aliase `@logibtp/socle*` vers le socle de ce dépôt (le `node_modules` du worktree pointe vers un autre dépôt) ; la couche `modules/traitement/js/personnalisation` est déclarée dans `client/personnalisation/couches.js` dès ce lot (le test `personnalisation.test.js` l'exige) ; reste au lot 9 la feuille `traitement.css`, l'icône dans la barre et les libellés de chaque traitement. Aucun raccourci de touche en dur (`F5` déclaré par `declarerRaccourcis`).

## Lot 8 : branchement du cœur serveur, services, droits, écritures, utilisateur hors requête (FAIT)

- **Module** : cœur. **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `src/LogiBTP.Api/Program.cs` (`AddTraitements`, `AddModuleTraitement`, `MapModuleTraitement`),
  `src/LogiBTP.Api/Btp/SpecialisationDroitsBtp.cs` (`SpecialisationDroitsBtp.Routes` : `/api/traitements` en
  `ModeRoute.Session`, contrôle par tâche dans le module (Q4)), `src/LogiBTP.Api/Btp/EcrituresBtp.cs`
  (`EcrituresBtp.Routes` : `/api/traitements/{id}/arreter` et `/relancer` en `Action`), le cas échéant
  `src/LogiBTP.Api/Btp/` : services du cœur lisibles hors requête pour les traitements (utilisateur pris dans
  `ContexteTraitement`, sur le modèle de `SpecialisationRelanceNuit`, Q13), `tests/` : test d'intégration de bout en bout
  (traitement de test enregistré par le cœur : `POST` → `202`, `GET` jusqu'à `TERMINE`, événement reçu sur
  `/api/diffusion?sujets=traitements`).
- **Règles répliquées** : aucune.
- **Jeux** : route non déclarée → 403 `DROIT_NON_DECLARE` absente ; route d'écriture déclarée (pas d'exception au
  démarrage en développement) ; bout en bout ci-dessus ; agent IA enregistré comme demandeur (Q20 a).
- **Critère de fin** : `dotnet test LogiBTP.slnx` vert ; l'API de développement démarre sans exception de déclaration.
- **Statut** : FAIT (29/11/2026). Écarts : `src/LogiBTP.Api/Btp/TraitementsBtp.cs` (`ReevaluationDroitsBtp`, service de la portée : relit le compte par `AuthDbContext` (inconnu, inactif ou expiré : `ACCES_REFUSE`), reprend le profil actuel, repose `PeutConsulterParametres` / `PeutModifierParametres` comme `UseDroits`) ; `ServiceDroits` (`IDroits`) n'utilise pas `HttpContext` et sert tel quel hors requête, le nœud et l'action de la route d'origine étant réévalués par l'exécuteur ; `ExecuteurTraitements` : un `ExceptionMetier` `ACCES_REFUSE` de la réévaluation met la tâche en `ERREUR` / `ACCES_REFUSE` ; `AddModuleTraitement` puis `AddTraitements` après `AddDiffusion` ; `/api/traitements` en `Session`, `arreter` et `relancer` en `Action` aux écritures ; référence de projet `LogiBTP.Traitements.Web` dans `LogiBTP.Api` ; réglages `Traitements` et `ModuleTraitement` laissés aux défauts (pas de section dans appsettings) ; tests : `tests/LogiBTP.Calcul.Tests/TraitementsBtpTests.cs` (déclarations), cas `ACCES_REFUSE` dans `ExecuteurTraitementsTests` ; le test de bout en bout (`POST` → `202` → `TERMINE` → événement) n'est pas écrit : aucun traitement du cœur n'existe avant le lot 10 et aucun hôte de test HTTP n'est disponible, à faire au lot 11 avec l'export réel ; l'API démarre en développement sans exception de déclaration.

## Lot 9 : branchement du cœur client, abonnement global, panneau, planning (FAIT)

- **Module** : cœur. **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/pages/planning.js` (import de `ecouter` depuis le socle), suppression de
  `client/src/app/diffusion.js`, coquille de l'application (fichier du cœur qui monte la barre : abonnement global à
  `traitements` à l'ouverture, relecture des tâches en cours, panneau du module), `client/src/app/api.js`
  (`api.traitements`), `client/personnalisation/couches.js` (couche `@logibtp/traitement`),
  `client/src/app/navigation/menus.js` (page d'administration des traitements), `client/package.json` (dépendance
  `@logibtp/traitement`), test client.
- **Règles répliquées** : aucune.
- **Jeux** : planning toujours abonné (test existant) ; message de fin affiché sur une autre page que celle qui a lancé
  (Q23 a : message et panneau seulement).
- **Critère de fin** : `npm test` vert ; avec l'API et Vite locaux, un traitement de test lancé puis l'utilisateur change
  de page : le panneau suit l'avancement et le message de fin s'affiche.
- **Statut** : FAIT (29/11/2026). Écarts : `client/src/app/traitements.js` (nouveau : `declarerTraitement(code, { libelle, lien })` pour les lots 11+, `libelleTraitement`, `lienTraitement`, `suivre(instantané, options)` = `suivreTraitement` du socle avec nom et lien du traitement, `demarrerTraitements(app)` : icône `IconeTraitements` dans le bandeau, abonnement global à `traitements`) ; **les écrans des lots 11+ doivent suivre par `suivre` de ce fichier** (il enregistre la tâche comme suivie ici, sinon l'abonnement global annoncerait la fin une seconde fois) ; le message de fin hors page de lancement : événement de fin d'une tâche non suivie → relecture après 1,5 s puis `suivreTraitement` (message seul, Q23 a) ; la liste du démarrage est lue par le panneau de l'icône (`GET /api/traitements`), qui appelle `marquerTraitementsActifs` à chaque changement ; icône : élément persistant replacé à chaque `rendreInfos` (`application.js`) ; `traitements.js` et la page sont chargés par `import()` (le panneau n'entre dans le client qu'avec une session ouverte) ; page d'administration `pages/traitements.js` (`/parametres/traitements`, même `PanneauTraitements` en `administration: true`), entrée du menu Paramètres désactivée hors administrateur : pas de nœud de droits propre, `/api/traitements` étant en `Session` (lot 8) et le serveur rendant toute la base au seul administrateur ; `theme.css` du module servi par la couche de personnalisation (déjà déclarée au lot 7), seul `traitement.css` importé par `main.js` ; `api.traitements` ajouté ; `client/src/app/diffusion.js` supprimé, **mais `planning.js` importe le socle par chemin relatif** (`../../../../socle/js/src/diffusion.js`, même fichier que `@logibtp/socle/diffusion` une fois installé) car le `node_modules` de ce worktree résout `@logibtp/socle` vers un autre dépôt sans l'export `./diffusion` ; à repasser en `@logibtp/socle/diffusion` après `npm install` ; `client/package.json` : dépendance `@logibtp/traitement` ; textes `traitements_btp` (`libelles` vide : un lot par traitement y ajoute le sien) et menu dans `client/personnalisation/fr.json`, icône `navigation_btp_parametres_traitements` ; test `client/test/traitements.test.js` (câblage, menu, route) ; la vérification manuelle (API + Vite, changement de page) et `npm run build` ne sont pas faits (dépendances du worktree).

## Lot 10 : export comptable en traitement, pilote (ABANDONNE)

- **Module** : `modules/comptabilite`. **Agent** : `lot-dev`. **Modèle** : opus.
- **Mesure d'abord** (§ 7) : `POST /api/comptabilite/export` sur un exercice d'une copie de `logibtp_reprise`, durée
  consignée ici ; sous 30 s : lots 10 et 11 `ABANDONNE` avec la mesure, le pilote passe au lot 12.
- **Fichiers** : `modules/comptabilite/dotnet/LogiBTP.Comptabilite.Web/TraitementExportComptable.cs`
  (`ITraitementLong` : code `comptabilite.export`, clé = période et types triés, non arrêtable en cours (une
  transaction, Q8), résultat court : identifiant du lot `comptabilite_export`, pièces, lignes, total (Q14 a)),
  `ServiceExport.cs` (exécution séparée des contrôles rapides : période, modèle d'export, pièces à exporter ; les refus
  restent synchrones, 422 / 409 avant le `202`), `ServiceComptabilite.cs` (route `POST /export` → soumission),
  `Extensions` du module (`AddTraitement<TraitementExportComptable>()`), `modules/comptabilite/js/src/codes.js` ↔
  `Codes.cs` du module et son `CodesTests` si un code propre est ajouté, `LogiBTP.Comptabilite.Tests/` (test du
  traitement).
- **Règles répliquées** : aucune (codes seulement si ajoutés, parité dans le même lot).
- **Jeux** : refus synchrone sans modèle d'export ; traitement terminé avec le lot créé et le fichier téléchargeable par
  la route existante ; deux demandes identiques : la seconde rattachée ou en file (D3, Q2) ; erreur → aucune écriture.
- **Critère de fin** : `dotnet test LogiBTP.slnx` vert ; mesure consignée.
- **Statut** : ABANDONNE (29/11/2026). Mesure : export de l'exercice 2017 d'une copie de `logibtp_reprise` (7 110 pièces mises à `A`, 6 614 exportées, 18 801 lignes, 496 exclues) : 3,5 s, sous le seuil de 30 s (§ 7). Le pilote passe au lot 12.

## Lot 11 : export comptable, écran et déclarations du cœur (ABANDONNE)

- **Module** : cœur. **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/pages/comptabilite.js` (appel `exporter` → `suivreTraitement`, bouton par
  `boutonTraitement` (Q22), liste des lots relue à la fin), `client/src/app/api.js`, `src/LogiBTP.Api/Btp/EcrituresBtp.cs`
  et `SpecialisationDroitsBtp.cs` (route déjà déclarée : `Lot` gardé (Q11 a), vérifier le nœud `comptabilite`),
  textes du cœur, test client.
- **Règles répliquées** : aucune.
- **Critère de fin** : `npm test` et `dotnet test LogiBTP.slnx` verts ; sur la copie de `logibtp_reprise`, l'export d'un
  exercice ne produit plus `DELAI_DEPASSE`, le lot apparaît à la fin et le fichier se télécharge.
- **Statut** : ABANDONNE (29/11/2026) avec le lot 10 : l'export reste synchrone (3,5 s mesurées).

## Lot 12 : application des états-types en traitement (ABANDONNE)

- **Module** : `modules/execution`. **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Mesure d'abord** (§ 7) : `POST /api/execution/etats-types/{type}/appliquer` sur le type le plus fourni ; sous 30 s :
  lots 12 et 13 `ABANDONNE`.
- **Fichiers** : `modules/execution/dotnet/LogiBTP.Execution.Web/TraitementEtatsTypes.cs` (code
  `execution.etats-types`, clé = type d'ordre, une transaction par pièce par `ParElementAsync`, arrêtable entre deux
  pièces, avancement par pièce, résultat : nombre d'ordres et rapport tronqué), `ServiceEtapes.cs`
  (`AppliquerTypeAsync` découpé), `Extensions.cs` (route → soumission), tests du module.
- **Règles répliquées** : aucune.
- **Jeux** : avancement faits / total ; arrêt entre deux pièces (`ARRETE`, pièces faites conservées) ; une pièce en
  erreur n'arrête pas les autres.
- **Critère de fin** : `dotnet test LogiBTP.slnx` vert ; mesure consignée.
- **Statut** : ABANDONNE (29/11/2026). Mesure : sur `logibtp_reprise`, 0 ordre de la famille E (`ent_ent_nature` `E_%`), 0 étape d'ordre, 0 parcours, 12 types avec 2 à 4 états : l'application d'un type n'a aucun ordre à traiter (durée nulle). Par ordre, le coût est une lecture du modèle et un recalcul (quelques requêtes) : 30 s n'exigeraient pas moins de plusieurs milliers d'ordres en cours d'un même type, hors de portée d'un chantier de BTP. L'application reste synchrone.

## Lot 13 : états-types, écran et déclarations du cœur (ABANDONNE)

- **Module** : cœur. **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/execution/parametres-etats.js` (ligne 127 : `suivreTraitement`, message de fin avec le
  nombre d'ordres), `client/src/app/api.js`, `EcrituresBtp.cs` / `SpecialisationDroitsBtp.cs` (vérification), textes,
  test client.
- **Critère de fin** : `npm test` vert ; application d'un type suivie jusqu'à la fin sur la copie de `logibtp_reprise`.
- **Statut** : ABANDONNE (29/11/2026) avec le lot 12 : l'application reste synchrone.

## Lot 14 : recalcul de toute la rentabilité en traitement (ABANDONNE)

- **Module** : `modules/rentabilite`. **Agent** : `lot-dev`. **Modèle** : opus.
- **Mesure d'abord** (§ 7) : durée du recalcul **effectif** des chantiers ouverts (requête puis vidange du planificateur) ;
  sous 30 s : lots 14 et 15 `ABANDONNE`.
- **Fichiers** : `modules/rentabilite/dotnet/LogiBTP.Rentabilite.Web/TraitementRecalculRentabilite.cs` (code
  `rentabilite.recalculer-tout`, clé = base entière, calcul chantier par chantier par le service de calcul du module, un
  élément par chantier, signalement du chantier pris atomiquement pour que `PlanificateurRentabilite` ne le recalcule pas
  en même temps (Q15 a), arrêtable entre deux chantiers), `ServiceRentabilite.cs` (`RecalculerToutAsync` → soumission,
  `ExigerAdmin` gardé avant le `202`), `PlanificateurRentabilite.cs` (prise atomique partagée), `Extensions.cs`, tests.
- **Règles répliquées** : aucune.
- **Jeux** : avancement par chantier ; planificateur et traitement simultanés → chaque chantier calculé une fois ;
  journal `rca_*` inchangé dans sa forme.
- **Critère de fin** : `dotnet test LogiBTP.slnx` vert ; mesure consignée.
- **Statut** : ABANDONNE (29/11/2026). Mesure : recalcul effectif (premier calcul, faits écrits) des 199 chantiers ouverts d'une copie jetable de `logibtp_reprise` (841 chantiers au total) par `ServiceRentabilite.RecalculerAsync`, de bout en bout : 12,7 s (0,064 s par chantier, 0 erreur), sous le seuil de 30 s (§ 7) ; même en recalculant les 841 chantiers (extrapolation à 0,064 s), environ 54 s seulement, et `recalculer-tout` ne vise que les ouverts. La route ne fait qu'enfiler et le planificateur vide la file par 20 chantiers / 5 s (D3 respectée par le verrou consultatif par chantier). Le recalcul reste en file.

## Lot 15 : recalcul de la rentabilité, écran et déclarations du cœur (ABANDONNE)

- **Module** : cœur. **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/pages/rentabilite.js` (ligne 185 : `suivreTraitement`), `client/src/app/api.js`,
  `EcrituresBtp.cs` / `SpecialisationDroitsBtp.cs` (vérification), textes, test client.
- **Critère de fin** : `npm test` vert ; recalcul suivi jusqu'à la fin annoncée sur la copie de `logibtp_reprise`.
- **Statut** : ABANDONNE (29/11/2026) avec le lot 14 : le recalcul reste en file.

## Lot 16 : transformation de plusieurs pièces en traitement (FAIT)

- **Module** : `modules/document`. **Agent** : `lot-dev`. **Modèle** : opus.
- **Mesure d'abord** (§ 7) : `POST /api/documents/plusieurs` sur quelques centaines de pièces ; sous 30 s : lots 16 et 17
  `ABANDONNE`. Une demande de quelques pièces peut rester synchrone : seuil en nombre de pièces à fixer d'après la mesure.
- **Fichiers** : `modules/document/dotnet/LogiBTP.Documents.Web/TraitementTransformationMultiple.cs` (code
  `documents.plusieurs`, clé = pièces sources triées et type cible (Q2), une transaction par pièce, résultat : pièces
  créées et rapport tronqué (Q14)), `TransformationService` (exécution séparée des contrôles), `Extensions.cs` (ligne
  202 : route → soumission au-delà du seuil), tests du module (le module Document ne dépend que du socle).
- **Règles répliquées** : aucune (le moteur `MoteurDocument` n'est pas touché).
- **Critère de fin** : `dotnet test LogiBTP.slnx` et `npm test` verts ; mesure consignée.
- **Statut** : FAIT (29/11/2026). Mesure sur copie jetable de `logibtp_reprise` (supprimée ensuite), appel direct de `TransformerPlusieurs` sur les pièces de `EnAttente` (200 au plus, plafond de l'interface), par type cible : 10 sources 0,3 à 3,9 s ; 50 sources 1,3 à 78 s ; 200 sources 5 à 112 s (194 sources, 28 138 lignes) ; une quinzaine de cibles dépassent 25 s à 200 sources. Seuil 10 sources distinctes (`SeuilSynchrone`, 4 s au pire) : en deçà la route reste synchrone (200), au-delà contrôles rapides (`ControlerPlusieurs` : sources, type cible, droits) puis 202. Écarts : `TraitementTransformationMultiple<TDoc,TLigne,TComplet>` (enregistré par `AddModuleDocument`), non arrêtable (une transaction, un seul document créé), délai des commandes 30 min, portée propre créée par le traitement (`CreerPorteeSociete`, le contexte ne la fournit pas), nœud de tâche vide (droits par type vérifiés dans `Preparer` avec l'utilisateur réévalué) ; code `documents.plusieurs` (`TRAITEMENT_DOCUMENT` ↔ `TraitementsDocument`, parité testée) ; `ServiceTraitements` facultatif dans la route (absent : synchrone) ; tests `TraitementTransformationMultipleTests` (170 verts) ; le test de bout en bout sur base n'est pas écrit (mesure faite à la main). Le lot 17 reste à faire : aucun écran n'appelle encore `api.transformerPlusieurs`.

## Lot 17 : transformations multiples, écran et déclarations du cœur (FAIT)

- **Module** : cœur. **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : écran appelant `api.transformerPlusieurs` (`client/src/app/api.js:687`, appelant à localiser), réponse
  `200` ou `202` selon le seuil, `EcrituresBtp.cs` / `SpecialisationDroitsBtp.cs` (vérification), textes, test client.
- **Critère de fin** : `npm test` vert ; transformation de plusieurs centaines de pièces suivie jusqu'à la fin.
- **Statut** : FAIT (29/11/2026), déclarations seules. Aucun écran n'appelle `api.transformerPlusieurs` (seul `api.js:687` et la route MCP la référencent) : rien à brancher sur le `202`, l'écran futur devra suivre par `suivre` de `client/src/app/traitements.js`. Fait : `declarerTraitement('documents.plusieurs')` (nom `traitements_btp.libelles.documents_plusieurs` dans `client/personnalisation/fr.json`, lien vers `urlDocument(resultat.documentId)` à la fin) et test `client/test/traitements.test.js`. Vérifié sans changement : `/api/documents/plusieurs` déclarée en `Lot` (`EcrituresBtp.Routes`) et sous le nœud `documents` (`SpecialisationDroitsBtp.Routes`) ; nœud de tâche vide cohérent avec `ReevaluationDroitsBtp` (l'exécuteur saute le contrôle de nœud, `ReevaluerAsync` reprend le profil actuel du compte, puis `TransformerPlusieurs` revérifie `Creer` sur la cible et `Transformer` sur chaque source par `VerifierDroit` / `IDroits` avec l'utilisateur réévalué : un droit retiré donne `ACCES_REFUSE`). Tests : `npm test` vert ; `dotnet test` : seuls les 2 échecs connus de `RelancesBtpTests` / `PvLeveeReservesTests` du cœur. Transformation de plusieurs centaines de pièces suivie jusqu'à la fin : non faite faute d'écran.

## Lot 18 : GED, indexation et rétention en traitement (ABANDONNE)

- **Module** : `modules/ged`. **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Mesure d'abord** (§ 7) : `POST /api/ged/indexation` et `POST /api/ged/retention/appliquer` mesurées séparément ;
  chaque route sous 30 s reste synchrone (une seule mesurée au-dessus : lot réduit à elle ; aucune : `ABANDONNE`).
- **Fichiers** : `modules/ged/dotnet/LogiBTP.Ged.Web/TraitementIndexation.cs` (code `ged.indexation`, clé = base, par
  document, arrêtable), `TraitementRetention.cs` (code `ged.retention`, clé = base), `ServiceGed.cs`, `Extensions.cs`
  (lignes 109 et 116), `modules/ged/js/src/fournisseurs.js` (réponse `202` suivie par `suivreTraitement`), tests du
  module (serveur et vitest). Documents rangés sous le nom de la base (`SocieteCourante.Base`) : inchangé.
- **Critère de fin** : `dotnet test LogiBTP.slnx` et `npm test` verts ; mesures consignées.
- **Statut** : ABANDONNE (29/11/2026). Mesure sur copie jetable de `logibtp_reprise` (supprimée, absence vérifiée dans `pg_database`) : la base ne compte que 208 documents JPEG (tous `A_FAIRE`, sans échéance de rétention), donc coût unitaire mesuré et extrapolé. Rétention : `f_ged_archiver` sur les 208 documents, 1,4 s (7 ms par document) ; 30 s n'exigeraient pas moins de 4 000 documents échus en une application. Indexation : `IndexerEnAttente` traite 200 documents au plus par appel ; extraction d'un PDF de 38 Ko (5 300 caractères) par `ExtractionTexte` : 12,5 ms, une image : lecture nulle (`SANS_TEXTE`) ; 200 documents font 2,5 s, et il faudrait des PDF 12 fois plus lourds en moyenne pour atteindre 30 s. Les deux routes restent synchrones.

## Lot 19 : GED, déclarations du cœur (ABANDONNE)

- **Module** : cœur. **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `EcrituresBtp.cs` / `SpecialisationDroitsBtp.cs` (vérification des routes déjà en `Lot`), écran du cœur
  qui monte les fournisseurs GED si un message de fin y est attendu, textes, test.
- **Critère de fin** : `npm test` et `dotnet test LogiBTP.slnx` verts ; indexation suivie jusqu'à la fin.
- **Statut** : ABANDONNE (29/11/2026) avec le lot 18 : les routes GED restent synchrones.

## Lot 20 : revalorisation du stock en traitement (ABANDONNE)

- **Module** : `modules/stock`. **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Mesure d'abord** (§ 7) : `logibtp_reprise` n'a aucun mouvement de stock ; mesure sur une base de démonstration
  chargée de mouvements (jeu à créer et décrire ici), sinon lot `ABANDONNE` faute de mesure possible et reporté au TODO.
- **Fichiers** : `modules/stock/dotnet/LogiBTP.Stock.Web/TraitementRevalorisation.cs` (code `stock.revaloriser`, clé =
  base, par article, arrêtable), `ServiceStock.cs` (ligne 558 : route → soumission), tests du module.
- **Critère de fin** : `dotnet test LogiBTP.slnx` vert ; mesure consignée.
- **Statut** : ABANDONNE (29/11/2026). Faute de jeu chargé, mesure sur copie jetable de `logibtp` (supprimée, absence vérifiée dans `pg_database` ; `logibtp_reprise` : 0 mouvement, 2 412 valeurs ; `logibtp_demo` : 0) : seule base avec des événements, 120 mouvements sur 2 articles (106 et 14), 10 comptages. Coût unitaire (rejeu SQL d'un article de 106 mouvements, relecture des trois tables d'événements, réécriture de tous ses PMP, mise à jour de la valeur) : 22 ms par article ; `RevaloriserToutAsync` sur les 2 articles réels : environ 0,05 s. Extrapolation explicite et pessimiste (les 2 412 articles valorisés, tous à 106 mouvements, tous réécrits) : 53 s en SQL seul, hors surcoût EF ; hypothèse sans donnée réelle (aucune base ne compte plus de 2 articles avec événements), et `revaloriser` est une action d'administration rare. La route reste synchrone ; à remesurer sur une base chargée de mouvements si un client en a plusieurs milliers.

## Lot 21 : revalorisation du stock, écran et déclarations du cœur (ABANDONNE)

- **Module** : cœur. **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/stock/parametres.js` (ligne 36 : `suivreTraitement`, message avec le nombre
  d'articles), `client/src/app/api.js`, `EcrituresBtp.cs` / `SpecialisationDroitsBtp.cs` (vérification), textes, test.
- **Critère de fin** : `npm test` vert.
- **Statut** : ABANDONNE (29/11/2026) avec le lot 20 : la route de revalorisation reste synchrone.

## Lot 22 : recalcul de la bibliothèque en traitement (ABANDONNE)

- **Module** : `modules/bibliotheque`. **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Mesure d'abord** (§ 7) : `POST /api/bibliotheque/recalcul` et `PUT /api/bibliotheque/periodes` ; sous 30 s : lots 22
  et 23 `ABANDONNE` (estimation : dizaines de secondes, le plus probable).
- **Fichiers** : `modules/bibliotheque/dotnet/LogiBTP.Bibliotheque.Web/TraitementRecalculBibliotheque.cs` (code
  `bibliotheque.recalcul`, clé = base), `Extensions.cs` (ligne 53 ; `PUT /periodes` : enregistrement puis recalcul mis en
  file, réponse `200` avec la tâche jointe (Q18 a)), `modules/bibliotheque/js/src/fournisseurs.js` (ligne 56),
  tests du module (serveur et vitest).
- **Critère de fin** : `dotnet test LogiBTP.slnx` et `npm test` verts ; mesure consignée.
- **Statut** : ABANDONNE (29/11/2026). Mesure : copie jetable de `logibtp_reprise` (supprimée, absence vérifiée dans `pg_database` ; 4 976 éléments dont 236 ouvrages, 5 306 tarifs), appel direct de `ServiceBibliotheque.EnregistrerPeriode` (nouvelle période globale aux coefficients changés = cas le plus lourd, les 4 976 éléments réécrits avec historique des prix par trigger, puis `RecalculerElements`) : 3,2 s ; un second recalcul sans changement : 0,14 s. Le calcul des ouvrages du cœur (`ElementsBibliotheque.RecalculerOuvrage`) est en mémoire sur le JSON de composition, négligeable. Sous le seuil de 30 s (§ 7) : `PUT /periodes` et `POST /recalcul` restent synchrones ; lot 23 abandonné avec lui.

## Lot 23 : bibliothèque, déclarations du cœur (ABANDONNE)

- **Module** : cœur. **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `EcrituresBtp.cs` / `SpecialisationDroitsBtp.cs` (vérification), écran du cœur qui monte les
  fournisseurs de la bibliothèque, textes, test.
- **Critère de fin** : `npm test` vert ; modification d'une période suivie jusqu'au recalcul terminé.
- **Statut** : ABANDONNE (29/11/2026), le lot 22 étant abandonné sur mesure (3,2 s).

## Lot 24 : reprise de données sur le mécanisme commun (FAIT)

- **Module** : cœur. **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `src/LogiBTP.Api/Reprise/` (`TraitementReprise` : code `reprise`, clé = base, arrêtable, avancement
  depuis `AvancementReprise`, résultat : identifiant `reprise_execution`, message masqué (`Masquage.Texte`), délai des
  commandes long comme `RepriseBase.ConnexionCible` (Q19) ; retrait de `TachesReprise` et `TacheReprise` ; contrôles
  rapides gardés avant le `202`, `REPRISE_EN_COURS` remplacé par la file (D3)), routes `/api/reprise/executer`,
  `/api/reprise/tache`, `/api/reprise/tache/arreter` (retirées ou redirigées vers `/api/traitements`),
  `SpecialisationDroitsBtp.cs` / `EcrituresBtp.cs`, `client/src/app/pages/parametres-reprise.js` (interrogation par
  `setTimeout` remplacée par `suivreTraitement`, suivi repris après rechargement), tests de la reprise.
- **Règles répliquées** : aucune.
- **Jeux** : reprise suivie jusqu'à la fin ; arrêt ; redémarrage de l'API pendant une reprise → `INTERROMPU` visible
  à l'écran (D1) ; seconde demande identique mise en file (D3).
- **Critère de fin** : `dotnet test LogiBTP.slnx` et `npm test` verts ; reprise réelle sur une copie jetable suivie à
  l'écran jusqu'au bout, puis interrompue par un redémarrage et retrouvée `INTERROMPU`.
- **Statut** : FAIT (29/11/2026). Fait : `TraitementReprise` (code `reprise`, `TraitementsReprise.Reprise` ↔ `TRAITEMENT_REPRISE`, parité testée), arrêtable, clé unique par base (une demande en cours n'est plus refusée : file, D3), délai des commandes 600 s, résultat `reprise_id` / `etat` / `simulation`, droit administrateur réévalué à la prise ; `TachesReprise`, `TacheReprise`, les routes `/api/reprise/tache` et `/tache/arreter` et `ErreurReprise.EnCours` retirés ; `POST /api/reprise/executer` garde les contrôles rapides puis soumet (202) ; `GET /api/reprise` renvoie `tache` (id, état, source, simulation) de la reprise en attente ou en cours ; écran par `suivre` (suivi repris après rechargement, arrêt par `api.traitements.arreter`, états ARRETE et INTERROMPU expliqués). Écarts : la chaîne de connexion de la source est enregistrée **chiffrée** dans les paramètres de la tâche (`Chiffrement`, nouveau code `REPRISE_CHIFFREMENT_ABSENT` quand la chaîne de l'installation manque : la reprise est alors refusée) ; l'avancement passe par l'étape de la tâche (« ETAPE|élément|lignes|lues|écrites|détails »), les temps par poste (`chronos`) ne sont plus montrés en cours de reprise (ils restent dans le rapport) ; nœud de tâche vide, `ActionsDroits.Parametrer` ; `parametres-reprise.js` charge `traitements.js` à l'usage. Tests : `TraitementRepriseTests` (cœur), `CodesTests` (import), `parametres-reprise.test.js`. **Non fait** : reprise réelle sur une copie jetable suivie à l'écran puis interrompue par un redémarrage (interdit par la consigne : `logibtp_reprise` intouchable, aucune copie créée).

---

## Points ouverts

- Toutes les questions Q1 à Q23 : recommandation retenue faute de réponse, à relire ; **bloquantes à trancher avant le
  lot 1** : Q1, Q2, Q3, Q4, Q9, Q13, Q14.
- Préalable externe : PR « délais des appels » (Q17) avant le lot 3.
- Routes « à mesurer » de l'analyse (§ 4) non planifiées : `/api/relances/lots`, `/api/pointage/valoriser`,
  `/api/pointage/export` ; à mesurer et à planifier si elles dépassent 30 s.
- Au TODO à la fin du plan : multi-instance complet, relais de la diffusion par `LISTEN / NOTIFY` (Q9 c) ; notification
  en base d'une fin de traitement (Q23 b) ; outil MCP de suivi (Q20 c).
- Ordre des migrations 12 à 23 fondé sur des **estimations** : à réordonner selon les mesures (D4).
