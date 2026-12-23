# LogiBTP – carte des modules

Vue d'ensemble des modules et de leurs liens. Le détail de chaque partie est dans son `CLAUDE.md` :
[socle](socle/CLAUDE.md) · [document](modules/document/CLAUDE.md) · [metre](modules/metre/CLAUDE.md) ·
[liste](modules/liste/CLAUDE.md) · [fiche](modules/fiche/CLAUDE.md) · [ged](modules/ged/CLAUDE.md) ·
[bibliotheque](modules/bibliotheque/CLAUDE.md) · [annuaire](modules/annuaire/CLAUDE.md) ·
[entreprises-fr](modules/entreprises-fr/CLAUDE.md) · [graphe](modules/graphe/CLAUDE.md) ·
[navigation](modules/navigation/CLAUDE.md) · [personnalisation](modules/personnalisation/CLAUDE.md) · [import](modules/import/CLAUDE.md) · [edition](modules/edition/CLAUDE.md) · [reglement](modules/reglement/CLAUDE.md) · [relance](modules/relance/CLAUDE.md) · [mcp](modules/mcp/CLAUDE.md) · [crm](modules/crm/CLAUDE.md) · [authentification](modules/authentification/CLAUDE.md) · [droits](modules/droits/CLAUDE.md) · [calendrier](modules/calendrier/CLAUDE.md) · [notification](modules/notification/CLAUDE.md) · [oauth](modules/oauth/CLAUDE.md) · [mail](modules/mail/CLAUDE.md) · [execution](modules/execution/CLAUDE.md) · [rentabilite](modules/rentabilite/CLAUDE.md) · [pointage](modules/pointage/CLAUDE.md) · [planning](modules/planning/CLAUDE.md) · [stock](modules/stock/CLAUDE.md) · [comptabilite](modules/comptabilite/CLAUDE.md) · [facture-electronique](modules/facture-electronique/CLAUDE.md) · [traitement](modules/traitement/CLAUDE.md) · cœur : [client](client/CLAUDE.md),
[src](src/CLAUDE.md), [db](db/CLAUDE.md).

## Couches et dépendances

Règle : socle (sans métier) → modules (classes mères, méthode patron) → cœur (`src/`, `client/`, `db/`) qui spécialise.
Un module ne dépend jamais du cœur ni, sauf exception ci-dessous, d'un autre module : les liens entre modules passent
par le cœur.

```mermaid
graph TD
  socle[socle] --> document & metre & liste & fiche & ged & bibliotheque & annuaire & entreprises[entreprises-fr] & graphe & navigation & reglement & crm
  graphe --> annuaire
  import[import : aucune dépendance]
  document & metre & liste & fiche & ged & bibliotheque & annuaire & entreprises & graphe & navigation & import & reglement & crm --> coeur[cœur : client + src + db]
```

| Module | JS (`@logibtp/…`) dépend de | .NET | Scripts SQL | Utilisé directement par |
|---|---|---|---|---|
| socle | decimal.js, immer | `LogiBTP.Socle`, `LogiBTP.Socle.Web` | — | tous (sauf import) |
| document | socle | `LogiBTP.Documents(.Web)` → Socle(.Web) | `modules/document/db` 010–013 | cœur (`LogiBTP.Domaine` hérite de `Document`) |
| metre | socle | `LogiBTP.Metres` → Socle | 020 | cœur (moteur BTP, page document, fiche élément) |
| liste | socle | `LogiBTP.Listes(.Web)` | 030–032 | cœur |
| fiche | socle | `LogiBTP.Fiches(.Web)` | 040 | cœur |
| ged | socle, msgreader, postal-mime ; PdfPig (C#, texte des PDF) | `LogiBTP.Ged(.Web)` | 050, 051 | cœur |
| bibliotheque | socle | `LogiBTP.Bibliotheque(.Web)` | 060–062 | cœur |
| annuaire | socle, **graphe** | `LogiBTP.Annuaire(.Web)` | 070 | cœur |
| entreprises-fr | socle | `LogiBTP.EntreprisesFr.Web` | — | cœur |
| graphe | socle | — (JS seul) | — | annuaire, cœur |
| navigation | socle | — (JS seul) | — | cœur (client) |
| personnalisation | socle (Node : composition, greffon Vite, vérification des clés) | `LogiBTP.Personnalisation.Web` → Socle.Web | — | cœur (`client/vite.config.js`, `Program.cs` : `UsePersonnalisation`) ; la résolution des textes (`@logibtp/socle/dictionnaire`, `Dictionnaire.cs`) est dans le socle, utilisée par tous |
| import | — | `LogiBTP.Import` (reprise de base : correspondances, lecteurs SQL Server / MariaDB, moteur, rapport ; NuGet Microsoft.Data.SqlClient, MySqlConnector) | — | cœur (client ; `src/LogiBTP.Api/Reprise`) |
| edition | socle, pdf-lib, @pdf-lib/fontkit, qrcode-generator ; polices Inter et Libre Barcode 39 (`js/polices`) | `LogiBTP.Editions` (Jint : même moteur JS que le navigateur), `LogiBTP.Editions.Web` | 090 | cœur (aperçu, paramétrage, source « document ») |
| reglement (facultatif) | socle | `LogiBTP.Reglements(.Web)` → Socle(.Web) | 080 | cœur (échéances des pièces, page Règlements) |
| relance (facultatif) | socle | `LogiBTP.Relances` → Socle (`.Web` au lot 2) | — (lot 2) | cœur à venir (lot 4 : pièces en attente, contacts, envoi ; plan `plans/relances.md`) |
| traitement (obligatoire) | socle | `LogiBTP.Traitements.Web` → Socle.Web, EF Core Npgsql (pilote Npgsql) | `1.1_traitement` | cœur (`Program.cs` : `AddModuleTraitement` avant `AddTraitements`, `ReevaluationDroitsBtp` ; routes `/api/traitements` déclarées ; client `app/traitements.js`, icône du bandeau, `/parametres/traitements` ; plan `plans/traitements-longs.md` ; référence [TRAITEMENT.md](documentation/modules/TRAITEMENT.md)) ; les modules métier déclarent leurs traitements par le contrat du socle (`ITraitementLong`), sans le référencer |
| mcp | socle | `LogiBTP.Mcp` → Socle ; `LogiBTP.Mcp.Web` → Socle.Web, EF Core Npgsql, ModelContextProtocol.AspNetCore 1.4.2 (SDK MCP officiel) | 099u | Droits (plafond par le contrat `IPlafondAgent` qu'il implémente), Authentification (jetons délégués par le contrat `IJetonsDelegues`, jamais par référence), cœur (`SpecialisationMcpBtp` : nœud `agents`, outils métier aux lots 6–9 ; point `/mcp`, routes `/api/mcp` ; plan `plans/mcp.md` ; référence [MCP.md](documentation/modules/MCP.md)) |
| crm (facultatif) | socle | `LogiBTP.Crm(.Web)` → Socle(.Web), HtmlSanitizer | 095 | cœur (éléments, individus, services ; écrans Suivi) |
| notification | — (.NET seul) | `LogiBTP.Notifications.Web` → Socle.Web | 008 | cœur (sources du planificateur, cloche, boîte) |
| mail | — (règles seules) | `LogiBTP.Mail(.Web)` → Socle(.Web), MailKit, HtmlSanitizer | 007–007c | cœur (comptes, envoi depuis les éléments, GED, suivi ; `/mail`, `/parametres/mail`) |
| oauth | — (.NET seul) | `LogiBTP.OAuth(.Web)` → Socle(.Web) | 004 | cœur (connexions sortantes, `IFournisseurJeton` du socle pour le Mail ; `/parametres/connexions`) |
| execution (facultatif) | — (règles seules) | `LogiBTP.Execution(.Web)` → Socle.Web | 085 | cœur (services, chantiers, ordres de la famille E ; synthèse, parcours) |
| rentabilite (facultatif) | socle | `LogiBTP.Rentabilite(.Web)` → Socle.Web | 099r | cœur (faits des chantiers : pièces, pointages, planning, stock ; rôles des types, taux, coefficients ; pages `/rentabilite`) |
| pointage (facultatif) | — (règles seules) | `LogiBTP.Pointage(.Web)` → Socle.Web | 086 | cœur (salariés, chantiers et chantiers internes, natures MO, ordres ; saisie hebdomadaire) |
| planning (facultatif) | socle | `LogiBTP.Planning(.Web)` → Socle.Web | 089 | cœur (ressources, plages des calendriers, équipes, chantiers, budgets ; page `/planning`) |
| comptabilite (base) | — (règles seules) | `LogiBTP.Comptabilite(.Web)` → Socle.Web | 094–094c | cœur (taux de TVA, tiers et leurs comptes ; pages `/comptabilite/plan`, `/comptabilite/tiers`, `/comptabilite/ventilation`, `/comptabilite/export`, `/parametres/comptabilite`) |
| stock (facultatif) | socle | `LogiBTP.Stock(.Web)` → Socle.Web | 093 | cœur (lieux = chantiers, articles = éléments, mouvements écrits à la validation des pièces ; pages `/stock`, `/parametres/stock`) |
| calendrier | — (règles seules) | `LogiBTP.Calendrier(.Web)` → Socle.Web | 006 | cœur (calendriers des services et ressources, `/parametres/calendriers`) |
| authentification | — (règles seules) | `LogiBTP.Authentification(.Web)` → Socle.Web | 005 | cœur (personne liée = individu d'un salarié ou d'un intérimaire ; pages Connexion et Mon compte) |
| installation | — (.NET seul) | `LogiBTP.Installation` → Socle, Npgsql ; `LogiBTP.Installation.Web` → Socle.Web | manifeste `db/installation/scripts.txt` | cœur (commandes `installation …` de l'API, image Docker, projets Compose `modules/installation/docker`) |
| droits | — (règles seules) | `LogiBTP.Droits(.Web)` → Socle.Web | 009 | cœur (catalogue des nœuds, table des routes ; `IDroits` du socle lu par Document, Fiche, CRM, Authentification ; page `/parametres/droits`) |
| facture-electronique (facultatif) | socle ; développement : saxon-js, xslt3, xmllint-wasm (schematrons FNFE, outil `valider-facture`) | `LogiBTP.FactureElectronique` → Socle, PdfPig ; `LogiBTP.FactureElectronique.Web` → Socle.Web, EF Core Npgsql | 099f–099i | cœur (pièces reçues et émises, tiers, GED, notifications, relances, règlements ; `db/295`–`305`, page `/facture-electronique`, onglet Chronologie) ; référence : [FACTURE-ELECTRONIQUE.md](documentation/modules/FACTURE-ELECTRONIQUE.md) |

Liaisons croisées des modules facultatifs (Exécution, Planning, Pointage, CRM) : portées par le cœur (`Btp/LiaisonsBtp.cs`, spécialisations, `db/202`), jamais d'un module vers un autre.

Branchement serveur : `src/LogiBTP.Api/Program.cs` (`AddModule…` / `MapModule…` de chaque module, sociétés par
sous-domaine via `AddSocietes`). `LogiBTP.Calcul` (moteur BTP) → `LogiBTP.Domaine` → `LogiBTP.Documents` + `LogiBTP.Metres`.

## Spécialisation de chaque module par le cœur

| Module | Client | Serveur | SQL du cœur |
|---|---|---|---|
| document | `editeur-btp.js` (`EditeurDevisBtp`, `ReglesBtp`, `PressePapiersBtp`), `panneaux-btp.js`, `calcul/moteur-btp.js` + `colonnes-btp.js` + `controles-btp.js`, `vues-document.js`, `pages/document.js`, `documents/*` | `SpecialisationBtp`, `DocumentBtp`, `DocumentLigneBtp`, `DocumentCompletBtp`, `LogiBtpContext`, `MoteurDevisBtp` | 100, 110, 150, 160, 162 |
| metre | `DictionnaireBtp`, hôte de `PanneauMetre` (page document, fiche élément) | `MoteurDevisBtp`, compléments de `SpecialisationBtp` | 100 (FK vers les lignes) |
| liste | `vues-liste.js` (`SOURCES_LISTE`, `THEMES_LISTE`, `VUES_LISTE`), `pages/liste.js`, `structure/filtre-rattachement.js` | `SpecialisationListeBtp` | 120, 121 (+ vues de 115, 140, 160) |
| fiche | `fiches/*` (`definitions.js` : `TYPES_FICHE`, `DROITS_FICHE`), `pages/fiche.js` | `SpecialisationFicheBtp` | 130, 131 |
| ged | `ged/ged.js`, `ged/arborescence.js` (`ArborescenceBtp`), `ExplorateurGed` (page GED, fiches, onglet Pièces) | `SpecialisationGedBtp`, `GET /api/structure/documents/{id}/descendants` | catégories 115, 140 ; `f_ged_element_existe` 164 |
| bibliotheque | `bibliotheque/*` (appel, envoi, données), `fiches/fiche-element.js` | `SpecialisationBibliothequeBtp`, `ElementsBibliotheque` | 115, 116 |
| annuaire | `annuaire/*`, `fiches/fiche-annuaire.js`, `pages/graphe.js`, `pages/parametres-annuaire.js` | `ServiceAnnuaire` via `SpecialisationFicheBtp`, `SalariesAnnuaire` | 140, 141, 142 |
| entreprises-fr | `creerFournisseurEntreprises` (`annuaire/annuaire.js`), fiche personne | `AddModuleEntreprisesFr` | — |
| graphe | `structure/graphe-structure.js` (`VueGrapheStructure`) | — | — |
| navigation | `application.js`, `navigation/menus.js`, `navigation/widgets.js`, `pages/*` (`PageBase`) | — | — |
| notification | cloche du bandeau (`Application.majNotifications`), `pages/notifications.js` (`/notifications`, `/parametres/notifications`) | `NotificationsBtp.cs` : `SourceRappelsCrm`, `SourceNotesAPrendre` (`crm-a-prendre`), `SourceHabilitations` | — |
| planning | `pages/planning.js` (`VuePlanningBtp`, panneau à planifier et tâche), `pages/planning-prototype.js` | `SpecialisationPlanningBtp` (calendriers par `CalendriersBtp`, contexte HTTP) | 201 (activation, service des tâches) |
| execution | `pages/execution.js` (`/execution/synthese`, `/execution/chantier/:id`, `/parametres/execution`), `execution/execution.js` (panneau des ordres, lot 1) | `SpecialisationExecutionBtp`, `ExecutionBtp.cs` (ordres, lot 1) | 197, 198 |
| rentabilite | `pages/rentabilite.js` (`/rentabilite` : Liste, `/rentabilite/chantier/:id`, `/rentabilite/faits`, `/rentabilite/rapprochement/:id`, `/rentabilite/changements/:id`, `/parametres/rentabilite`), lien Rentabilité de la fiche chantier | `SpecialisationRentabiliteBtp` (`Btp/RentabiliteBtp.cs` : faits, acomptes en trésorerie, chantiers de la Liste), `ParametresRentabiliteBtp` | 258 (clés étrangères, rôles des types, taux, coefficients, triggers de signalement), 259 (acomptes, contrôles, photos), 260 (situation de production), 261 (matériel, intérimaires) |
| facture-electronique | `pages/facture-electronique.js` (`/facture-electronique` : Flux, Dépôt manuel, Encaissements, E-reporting, Paramètres), `facture-electronique/*` (API, dépôt d'une facture reçue, encaissements, e-reporting), `documents/envoi-fe.js` et `documents/completude-fe.js` (pastille, « Émettre », avoir interne, bandeau de complétude), onglet Chronologie de la page document, liste `fe_recues` (vue 1014) | `SpecialisationFactureElectroniqueBtp` (`Btp/FactureElectroniqueBtp.cs`), `ReceptionFactureBtp`, `AnnuaireFeBtp`, `EmissionFactureBtp` + `EmissionFeDonneesBtp`, `EnvoiFactureBtp`, `RejetFactureBtp`, `StatutEncaisseeBtp`, `EreportingBtp` ; règles `EmissionFeBtp`, `EncaissementFeBtp` (`LogiBTP.Calcul`) | 295–305 (activation, droits, GED, signaux, liste des reçues, annuaire, émission, envoi, rejet, Encaissée, cotraitance, e-reporting, archivage) ; 121, 131 régénérés |
| pointage | `pages/pointage.js` (`/pointage/saisie`, `/parametres/pointage`), liste `pointages` (vues 1010 à 1012) | `SpecialisationPointageBtp` | 199 (clés étrangères, `cha_interne` et chantiers internes, `v_liste_pointages`) |
| mail | `pages/mail.js` (`/mail`, `/mail/nouveau`, `/mail/message/:id`), `pages/parametres-mail.js`, bouton 📧 Envoyer de la page document | `SpecialisationMailBtp` (`Btp/MailBtp.cs` : document → variables, destinataires, pièces « à envoyer » ; pièces GED ; après envoi : GED, statut ENVOYE, note du CRM ; signaux → notifications `mail`) | 206 (clé étrangère OAuth, compte de service `mail_fond`) |
| oauth | `pages/parametres-connexions.js` (`/parametres/connexions`), widget `oauth-alertes` | `SpecialisationOAuthBtp` (`Btp/OAuthBtp.cs` : services de l'utilisateur, destinataires des droits, signaux → notifications `oauth`) | — |
| calendrier | `pages/parametres-calendriers.js` (`@logibtp/calendrier` : contrôles, aperçu des fériés) | `SpecialisationCalendrierBtp` (utilisations), `CalendriersBtp` (calendrier effectif d'un salarié ou d'un matériel, fermetures de son service) | 196 (`srv_cal_id`, `sal_cal_id`, `mat_cal_id`) |
| authentification | `pages/connexion.js`, `pages/compte.js`, session de `Application` (`session`, `deconnecter`, 401 → `/connexion`) | `SpecialisationAuthentificationBtp` (`salarie` → individu, `ind_utilisateur` ; profil par défaut MOBILE) | — |
| droits | `app.acces` / `app.peut` (`api.droits.moi`), propriété `droit` des menus, `pages/parametres-droits.js` | `SpecialisationDroitsBtp` (catalogue : documents par famille, fiches, modules, administration ; table des routes `/api`) | 221 (reprise des droits historiques) |
| crm | `crm/*` (`PanneauSuivi` : onglet Suivi des documents et des fiches), `pages/crm.js`, `crm-note.js`, `crm-suivi.js`, `parametres-crm.js`, menu Suivi | `SpecialisationCrmBtp` | 194 (élément GED `crm_note`, catégorie `crm`) |
| reglement | `pages/reglements.js` (`/reglements?sens=E|D&tiers=`), colonnes réglé / reste de l'onglet Gestion (`fiche-structure.js`) | `SpecialisationReglementBtp` (échéances `document_echeance`) | 175 (clé étrangère des pointages) |
| edition | `editions/modeles.js` (modèles fournis → `db/191`), `editions/polices.js`, `pages/edition.js` (`/edition`), `pages/parametres-editions.js`, bouton 🖨 Aperçu de la page document | `SpecialisationEditionBtp`, `SourceDocumentEdition`, `MapEditionsBtp` (mentions) | 190, 191 |
| import | `import/*` (`formats.js`, `devis-importe.js`, `devis-a-verifier.js`, `depot-import.js`, `rapport-import.js`), `pages/import-optim.js` | — (origine enregistrée par le module Document) | — |

## Liens transverses (fonctionnels)

- **Authentification ↔ tout** : l'intergiciel de session (`UseAuthentificationSession`, après `UseSocietes`) pose l'utilisateur de la requête (`Utilisateur.Poser` → `Utilisateur.Depuis` du socle) ; toutes les routes `/api` exigent une session sauf `/api/sante`, `/api/societe` et les routes publiques de `/api/auth` ; un compte de personne se lie à l'individu d'un salarié ou d'un intérimaire actif, son pseudo est recopié dans `ind_utilisateur` (lu par le CRM).
- **Mail ↔ Document / GED / CRM** (cœur) : envoi depuis un document (pièces `dge_a_envoyer` jointes, courriel `.eml` rangé avec l'élément, étape ENVOI des pièces, statut ENVOYE du document approuvé, note du suivi si le CRM est actif) ; signaux du Mail publiés en notifications.
- **OAuth ↔ consommateurs** (Mail) : contrat du socle `IFournisseurJeton` (jeton d'accès valable, `CONNEXION_A_RECONNECTER`) et `IUtilisationsConnexion` (utilisations d'une connexion) ; aucun module ne dépend de l'autre, le cœur branche les deux.
- **Notifications ↔ modules** : chaque module publie par le cœur (source `ISourceNotifications` du planificateur ou `ServiceNotification.PublierAsync`) ; une boîte par compte ; les notifications d'un module désactivé sont masquées.
- **Référentiel des ressources** (cœur, `db/195`) : salariés, intérimaires et leurs missions, matériels (identifiés ou par nombre), équipes à compositions datées, habilitations des salariés et des matériels, motifs typés, natures de main-d'œuvre → service ; fourni aux modules Planning, Pointage et Exécution par leurs spécialisations (aucun module ne lit ces tables).
- **Activation des modules** (`db/193`, `module_societe`) : `IModulesActifs` / `ExigeModule` du socle, `ModulesSociete` du cœur, `app.moduleActif` côté client (menus, onglets) ; modules facultatifs : Règlements, CRM.
- **CRM ↔ tout** (facultatif) : notes rattachées par (`type_element`, `id_element`) aux tiers, contacts, structure et documents (groupe d'indices), décrits par `SpecialisationCrmBtp` ; responsables, destinataires = individus de notre société, services de `db/193` ; pièces jointes et courriels en GED (élément `crm_note`).

- **Facturation électronique ↔ Document / Annuaire / GED / Règlements / Relances** (facultatif, cœur) : le module ne
  connaît que des flux ; le cœur crée les pièces reçues en brouillon (fournisseur par SIREN, commande de BT-13, chantier),
  construit le modèle EN16931 des pièces de vente validées (tiers `per_fe_*`, marché `mar_fe_role`), range originaux,
  lisibles, CDAR et transmissions d'e-reporting en GED au coffre (catégorie `facture_electronique`, 10 ans, `db/305`),
  déclare Encaissée depuis les pointages des règlements, suspend la relance d'une facture en litige ; avoir interne par
  `AnnulerParAvoirDans` du module Document. Chronologie de chaque pièce : journal `fe_evenement` du module.
- **Document ↔ Règlements** (facultatif) : échéancier des pièces validées (`document_echeance`, module Document) fourni
  au module Règlements par `SpecialisationReglementBtp` ; pointage par règlements et cautions (retenues de garantie) ;
  une échéance pointée ne se modifie plus (`db/175`, `ECHEANCES_POINTEES`).

- **Document ↔ Structure des affaires** (cœur, `db/160`) : `ent_projet_id`, `ent_affaire_id`, `ent_chantier_id`,
  `ent_marche_id` ; parents complétés (`completerRattachement` ↔ `PUT /api/structure/documents/{id}/rattachement`) ;
  marché proposé à la validation d'une commande ; listes filtrées par rattachement (`v_liste_documents`) ; graphe des
  fiches de la structure (module Graphe, `POST /api/structure/documents`).
- **Document ↔ Annuaire** : intervenants du document (`ent_intervenants`, tiers = première ligne, `ent_tiers_id`) et de
  la structure (table `intervenant`, `db/162`, `v_intervenants`) ; rédacteur `ent_redacteur_id` = individu de notre
  société (`individusSociete`).
- **Document ↔ GED** : onglet Pièces (`type_element` = code du type, `id_element` = `ent_groupe_id ?? ent_id`),
  pièces à envoyer (`dge_a_envoyer`, module Mail à venir) ; fichier source d'un import (catégorie `import`).
- **Structure / Document ↔ GED** : arborescence de l'explorateur (`ArborescenceBtp`) : Projet › Affaire › Chantier ›
  Marché › Ventes / Achats / Stock › type de document › documents (dossiers virtuels pour la famille et le type ; dossiers
  liés aux pièces de chaque document, rangés sous le rattachement le plus précis) ; dans
  un regroupement, liens symboliques vers les documents enfants ; depuis un document, ses enfants imbriqués
  (`document_lien`, route `descendants`). Un dépôt dans un dossier lie la pièce à l'élément de ce dossier.
- **Document ↔ Bibliothèque** : appel par code, `BIB:CODE`, F3 ou glisser-déposer entre fenêtres (`AppelBibliotheque`,
  `lig_art_id`) ; envoi des lignes vers la bibliothèque (`EnvoiBibliotheque`, écritures par la fiche `element`) ;
  ouvrages et ensembles de la bibliothèque calculés par le moteur de devis (`calculerOuvrage` ↔
  `ElementsBibliotheque.CalculerOuvrage`).
- **Document ↔ Métré** : `lig_mtr_id`, `lig_qte_source = 'M'`, variables `$$` / `$` / `@@` / `@` (`Portees`,
  `evaluerScriptMetre` : script du métré, `Renvoyer` = quantité) dans le moteur BTP ; la ligne SECTION porte les variables du document.
- **Document ↔ Import** : devis importé vérifié dans `/document/import?jeton=` puis créé ; origine
  (`PUT /api/documents/{id}/origine`, `document_origine`) et onglet Traçabilité (`GET /api/documents/{id}/tracabilite`,
  « Réutiliser l'import » = page du format `?ged=<id>`).
- **Liste ↔ Fiche** : les listes ouvrent les fiches (`app.ouvrirElement`, `ficheDeLigne`), copie `/fiche/<type>/<id>?copie=1` ;
  saisie dans les listes salariés / matériels refusée si la fiche est verrouillée (`FICHE_EN_MODIFICATION`).
- **Fiche ↔ Annuaire / Structure / Bibliothèque** : champs gérés (`gere: true`) délégués à `ServiceAnnuaire`
  (coordonnées, rattachements, liens), à `Intervenants.cs` (intervenants), à `ElementsBibliotheque.AvantEcriture` (prix).
- **Annuaire ↔ salariés** : `salarie.sal_ind_id`, synchronisation `SalariesAnnuaire.Synchroniser` (serveur seul).
- **Annuaire ↔ Entreprises françaises** : la fiche personne importe une entreprise (`rechercherEntreprise`), doublon par
  `parSiret` ; le module Entreprises ne connaît pas l'Annuaire.
- **Bibliothèque ↔ Annuaire** : tarifs fournisseurs (`tarif_fournisseur.tfo_tiers_id` → `personne`).
- **Navigation ↔ tout le client** : routes (`pages/index.js`), `app.naviguer(url, { nouvelleFenetre })`, diffusion entre
  fenêtres `app.publier('enregistre', …)` (canal `logibtp-fenetres`) qui rafraîchit les listes.

## Règles répliquées JS ↔ C# (jeux de cas partagés)

| Partie | JS | C# | Jeux |
|---|---|---|---|
| socle | expressions | `Expression` | `socle/tests/expressions.json` |
| document | `moteur-document.js` | `MoteurDocument.cs` | `modules/document/tests/cas` |
| cœur BTP | `moteur-btp.js` | `MoteurDevisBtp.cs` | `tests/cas` (+ `tests/resultats-js`) |
| metre | évaluateur | `LogiBTP.Metres` | `modules/metre/tests/cas` |
| liste | `requete.js`, `normaliser.js` | `ConstructeurRequete.cs`, `f_sans_accent` | `modules/liste/tests/cas` |
| fiche | `validation.js` | `ValidationFiche.cs` | `modules/fiche/tests/cas` |
| ged | `coffre.js`, `versions.js`, `recherche.js`, `retention.js`, `classification.js`, `acces.js` | `ChaineCoffre.cs`, `RegleVersions.cs`, `NormalisationGed.cs`, `RegleRetention.cs`, `ClassificationGed.cs`, `AccesGed.cs` | `01`–`06` |
| bibliotheque | `calcul.js` | `CalculElement.cs`, `CoefficientsElement.cs`, `PremierTarif.cs`, `PaReference.cs` | `01_calcul`, `02_coefficients`, `03_premier_tarif`, `04_mise_a_jour_pa` |
| annuaire | `identifiants.js`, `coordonnees.js`, `graphe.js` | `Identifiants.cs`, `PlanCoordonnees.cs`, `GrapheAnnuaire.cs` | `01`–`03` |
| entreprises-fr | `correspondance.js` | `Correspondance.cs` | `01_correspondance` |
| crm | `notes.js`, `rappels.js`, `demandes.js`, `validations.js` | `ReglesNote.cs`, `ReglesRappel.cs`, `ReglesDemande.cs`, `ReglesValidation.cs` | `01_note` à `04_validations` |
| authentification | `regles.js` | `ReglesCompte.cs` | `01_pseudo` à `04_compte` |
| comptabilite | `comptes.js`, `ventilation.js` | `ReglesComptes.cs`, `ReglesVentilation.cs` | `01_comptes`, `02_ventilation` |
| calendrier | `calendrier.js` | `ReglesCalendrier.cs` | `01_feries`, `02_travail` |
| mail | `reconnaissance.js` | `ReconnaissanceMail.cs` | `01_reconnaissance` |
| execution | `etats.js` | `ReglesEtats.cs` | `01_etats` |
| planning | `calcul.js`, `charge.js`, `dependances.js` | `ReglesPlanning.cs`, `ReglesCharge.cs`, `ReglesDependances.cs` | `01_calcul`, `02_charge`, `03_dependances` |
| pointage | `controles.js`, `validation.js`, `paie.js` | `ReglesPointage.cs`, `ReglesValidation.cs`, `ReglesPaie.cs` | `01_controles`, `02_validation`, `03_paie` |
| facture-electronique | `cycle-vie.js`, `reception.js`, `completude.js`, `ui/modeles.js` | `ReglesCycleVie.cs`, `ReglesReception.cs`, `ReglesCompletude.cs`, `ReglesParametresFe.cs` | `01_cycle_vie` à `05_completude` (+ `06_ereporting`, C# seul) |
| cœur : facturation électronique | `client/src/calcul/emission-fe.js`, `encaissement-fe.js` | `LogiBTP.Calcul/EmissionFeBtp.cs`, `EncaissementFeBtp.cs` | `tests/emission-fe` (`01_emission`, `03_encaissement`) |
| cœur : ressources | `client/src/app/ressources/regles.js` | `LogiBTP.Domaine/Ressources/ReglesRessources.cs` | `tests/ressources` (`01_habilitations`, `02_missions`) |

Les tests de chaque côté lisent les mêmes fichiers (`@logibtp/socle/testing` ↔ `LogiBTP.Socle.Testing.CasPartages`).

## Modifier plusieurs modules : ordre conseillé

1. Socle ou module (règle générique, classe mère, point d'accroche) avec son jeu de cas JS et C#.
2. Cœur : spécialisation (client et serveur), colonnes BTP (`colonnes-btp.js` ↔ entités), scripts `db/`.
3. Données générées : sources JS puis `npm run generer-vues-liste --workspace client` (116, 121, 131, 141, 150, 161, 163).
4. Bases existantes : appliquer les scripts modifiés à `logibtp` et `logibtp_demo` ; base neuve : volumes de
   `docker-compose.yml`.
5. `npm test`, `npm run exporter-resultats`, arrêt de l'API, `dotnet build LogiBTP.slnx`,
   `LOGIBTP_TEST_PG=… dotnet test LogiBTP.slnx --no-build`.
