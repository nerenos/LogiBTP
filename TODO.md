## Base de données

- [x] **Module de gestion des versions de la base** : fait (plan [versionnement-schema](documentation/conception/plans/versionnement-schema.md),
  lots 0 à 9 : instantané et dérive, versions par module, mineures, majeure et archivage, contrôle de publication ; procédure dans
  [MIGRATIONS.md](documentation/MIGRATIONS.md)). Restes réels, à traiter à part :
  - [x] Colonnes `x_` dans les listes des fiches : fait le 13/12/2026 (db/1.8 : vues `…_champs` reconstruites par `fiche_champ_vue_liste`,
    crochet de la mineure fiche 1.2 ; libellés des champs proposés comme titres). Documents : fait (lot 12).
  - [ ] Essai e2e `e2e/champs-supplementaires.spec.ts` écrit, non lancé (demande l'API complète).
  - [ ] Règles d'écriture des mineures, majeures et contrôle de publication à reporter dans les `CLAUDE.md` du module Installation et de `db/`
    (aujourd'hui dans `documentation/MIGRATIONS.md` seulement).
  - [ ] Aucun module réel n'est passé en majeure : première utilisation de `installation module majeure` à relire (squelette), contrôle de
    publication à lancer avec `--depuis` sur le dépôt de la dernière version publiée (pas d'historique des versions publiées dans le dépôt).
  - [ ] Passage en majeure : scripts de démonstration d'un module non fusionnés ; création placée dans le socle (ne peut pas dépendre d'une mineure
    d'un autre module) ; migration de code dans le module refusée.

## Fonctionnel

### Module Mail

Analyses validées le 23/10/2026 : [ANALYSE-MODULE-MAIL.md](documentation/conception/ANALYSE-MODULE-MAIL.md),
[ANALYSE-MODULE-OAUTH.md](documentation/conception/ANALYSE-MODULE-OAUTH.md).

- [ ] Remplir les boîtes de test `LOGIBTP_TEST_MAIL_*` du `.env` (modèle `.env.exemple` : Gmail, Exchange OVH).
- [ ] Essai réel du module OAuth avec la boîte Gmail de test : déclarer l'application Google (adresse de retour
  `http://localhost:5173/api/oauth/retour`), puis 🔗 Se connecter dans `/parametres/connexions`.
- [ ] Essai réel d'Exchange Online (Microsoft 365) en délégué et en application (certificat) quand un locataire de
  test sera disponible : autorisations IMAP.AccessAsApp / SMTP.SendAsApp et principal de service dans Exchange.
- [ ] Essai réel de l'envoi avec les boîtes de test (Gmail en OAuth 2.0, Exchange OVH par mot de passe) : relever les
  quotas réels des hébergeurs et ajuster les limitations par défaut (`Limites.Defaut`).
- [ ] Envois à brancher quand les fonctions existeront : relevé
  hebdomadaire signé (Pointage M21) ; double authentification par courriel.
- [ ] Création d'un tiers provisoire depuis l'expéditeur d'un courriel reçu ; transfert d'un reçu à un service.
- [ ] Avant la mise en production : vérification de l'application Google par Google (portée restreinte
  `https://mail.google.com/`), sinon reconnexion des boîtes Gmail tous les 7 jours (mode test) ou mot de passe
  d'application.

### Droits et partage

- [ ] **Module de droits** ([analyse](documentation/conception/ANALYSE-MODULE-DROITS.md), lots 1 à 5 réalisés : profils, arbre, refus par défaut des routes, montants de validation, usurpation, listes filtrées, JWT et rafraîchissement rotatif, machines connues, double facteur, exclusion d'IP, identifiants d'API, sécurité web, journaux, .env chiffré, rôles PostgreSQL) :
  droits fins par profil, portée et élément, montants de validation, usurpation, RGPD, JWT avec
  rafraîchissement rotatif, machines connues, double facteur par courriel, exclusion d'IP, identifiants API, deux clés
  (`.env`, données) ; profil par défaut = saisie mobile (A5 révisée) ; à reprendre par le Mail (comptes, boîtes,
  « À rapprocher ») et l'OAuth (reconnexion des connexions).
- [ ] **Compléments MCP** ([plan](documentation/conception/plans/mcp-complements.md)) : lot 24 (propositions de validation de la chaîne aval : `proposer_validation` étendu aux situations, factures d'avancement et avoirs, garde-fou `FACTURATION` actif par défaut et levable par profil, sans script SQL ; corrigé le 05/12/2026 : nœuds retenus en écriture seule, la lecture de la chaîne aval reste permise) fait le 05/12/2026 ; lot 19 (recette de l'essai du 01/12) fait le 04/12/2026 ; lot 23 (avoir brouillon : `creer_avoir` depuis une facture client validée, total ou partiel, motif obligatoire porté par l'objet, `modifier_quantite_avoir`, `modifier_designation_avoir`, `ajouter_texte_avoir`, jamais validé ni transmis) fait le 05/12/2026 ; lot 22 (facture brouillon : `creer_facture`, `saisir_avancement_facture`, `modifier_designation_facture`, `ajouter_texte_facture`, facture d'avancement depuis une commande ou une situation validée, jamais de validation d'office, brouillon non émettable en facture électronique) fait le 05/12/2026 ; lot 21 (situation brouillon : `creer_situation`, `saisir_avancement_situation`, `modifier_designation_situation`, `ajouter_texte_situation`) fait le 04/12/2026 ; lot 20 (outils `_commande` pour la commande brouillon) fait le 04/12/2026 ; lot 18 (métré : `poser_metre`, `retirer_metre` et leurs `_commande`, script évalué par le moteur serveur, refus `MCP_METRE_INVALIDE`) fait le 04/12/2026 ; reste à rejouer `McpRecetteFabricationPoseBaseTests` une fois `modules/bibliotheque/db/1.1_bibliotheque_provisoire.sql` appliqué (le pied `ajouter_pied` rend 500 sur la base 5433) ; `MCP_TVA_AMBIGUE` corrigé (code du taux accepté, valeur partagée = catégorie normale ; recette avec `tva: 20`).
- [ ] **Module MCP** (agents IA au nom d'un utilisateur, [plan](documentation/conception/plans/mcp.md), lots 0 à 14 faits
  le 13/11/2026 : audit des routes, contrats du socle, règles de délégation `modules/mcp`, plafond appliqué par les
  Droits, jetons délégués, point `/mcp`, délégations, journal, outils de lecture du cœur et garde-fous du BTP, activation
  par société, liste blanche exacte, contrôles par identité bornés au plafond, outils d'écriture des devis et origine
  AGENT de l'historique des pièces, règle de ventilation et réappro sous le mini du module Stock, ordres d'exécution filtrés,
  demandes d'appro en unité de stock et ventilation proposée, file des propositions acceptées sous l'identité de l'humain, écrans des délégations, du paramétrage, du journal et des
  propositions, pastille 🤖 des pièces, serveur d'autorisation OAuth 2.1 du point `/mcp`, recettes exposées en prompts MCP et
  bouton « Demander à l'agent » ; documentation : [MCP.md](documentation/modules/MCP.md), [guide](documentation/developpeur/GUIDE-AGENTS-MCP.md)). **Reports MCP regroupés ici** ; restent :
  - OAuth (lot 12) : adresses des documents de client claude.ai et Claude Code pré-renseignées (`099w`) à vérifier par un essai réel
    du connecteur claude.ai (installation exposée en HTTPS public : `/mcp`, `/.well-known/oauth-*`, `/api/mcp/oauth/authorize|token`) ;
    retour en boucle locale : port libre accepté depuis le lot 13 (RFC 8252 § 7.3, `http` sur `127.0.0.1`, `[::1]` ou `localhost`
    déclaré, même hôte, chemin et requête) ; exclusion
    d'adresse du module Authentification non appliquée aux échecs du point de jeton (pas de contrat du socle ; débit borné à 30 / min /
    adresse) ; jetons délégués d'accès de 15 min : une ligne `jeton_delegue` par rafraîchissement, purge des jetons échus à prévoir
    (module Authentification) ; enregistrement dynamique des clients (RFC 7591) non proposé (CIMD seul) ; délégations OAuth listées
    comme les autres (client = nom du document ; `client_oauth` rendu mais pas encore affiché dans Mon compte) ;
  - ventilation (lots 8 et 9) : achats non regroupés entre besoins d'une même demande (un ACHAT arrondi par besoin) ;
    commandes « non affectées » = A_COMMANDE sans lieu de livraison ni demande E_DAP d'origine (une commande livrée à un
    chantier non dépôt n'est jamais proposée) : à confirmer ; `proche_mini` passé en argument (20 par défaut), pas encore
    paramètre du stock (colonne et écran du stock encore à faire : non traité au lot 11) ;
  - ordres filtrés (lot 9) : filtre C# seul (outil serveur) ; une commande avec options ou variantes non choisies est refusée
    par la transformation (`OPTION_NON_TRAITEE`, rendu à l'agent ; choix par `retenir_option`, `ecarter_option`, `choisir_variante` au lot 17 des compléments) ; une OE par commande du marché (pas de regroupement de
    plusieurs commandes : la transformation multiple ne prend pas de lignes choisies) ; service porteur d'un ouvrage sans
    nature servie = services de ses composantes (un ouvrage mixte atelier / pose est retenu par l'un comme par l'autre) ;
  - demandes d'appro (lot 9) : conversion en unité de stock des seuls articles gérés en stock à quantité saisie ; lignes
    de métré ou sans conversion laissées (`METRE`, `STK_UNITE`) ; prix de vente fixé non converti ;
  - appel interne : HTTP local préféré, bascule sur HTTPS local quand l'installation redirige (certificat actif) ; dans ce
    cas le certificat de l'installation doit être reconnu par le conteneur de l'API (autorité LogiBTP), sinon prévoir une
    exception de `UseHttpsInstallation` pour la boucle locale (comme `/api/sante`) ;
  - notification au délégant (premier usage, alerte de quota : `alerte_quota` déjà noté au journal) à faire ; activation du
    module par la page générique `/parametres/modules` (ligne `mcp` de `db/308`) ; purge du journal à un an (Q11) par le
    planificateur ;
  - garde-fou COUTS sur les pièces d'achat (décidé au lot 7) : `lire_document` retire tous les prix et montants d'une pièce
    A ou T (`couts_masques`) ; reste `rechercher` sur une liste de pièces d'achat (montants des colonnes de la vue) : à
    masquer par la restriction de la liste ou par colonne quand COUTS est actif ;
  - outils de lecture dont le nœud est un parent (`documents`, `listes`) : classés par la portée du profil sur ce nœud même ;
    un profil qui n'a de droits que sur `documents/V/…` ne les voit pas dans son catalogue (la route, elle, l'accepterait) ;
    les outils d'écriture du lot 7 sont classés sur le nœud exact du type (`documents/V/V_DEVIS`, `documents/V/V_COMMANDE`) ;
  - liste blanche du lot 7 : `PUT /api/documents/{id}` et `POST …/transformer` restent appelables par un agent hors des
    outils (avec son jeton) ; leurs gardes sont celles du module Document (statut jamais repris du corps, prouvé par
    `McpDocumentsBtpBaseTests` ; intermédiaire validé refusé sans VALIDER). Décider s'il faut, pour un agent, borner
    `transformer` aux règles sans intermédiaire côté serveur (aujourd'hui : dans l'outil seulement) ;
  - copie d'un devis : ses lignes gardent leur origine, donc son tiers est figé (`TIERS_FIGE`, aussi pour un humain) ;
    l'outil `creer_devis` passe par la création avec contenu vers un autre tiers (sans lien COPIE) : décider si une copie
    doit libérer le tiers (règle du module Document, `DocumentService.EnregistrerDans`, et `tiersFige` du client) ;
  - `creer_devis` / `modifier_lignes` : code d'appel d'un élément sans préfixe quand le devis n'a pas de bibliothèque
    (`ent_bib_id` vide : bibliothèque par défaut supposée) ; postes de pied et textes de la bibliothèque non insérés ;
  - origine AGENT : seulement dans `document_historique` (module Document) ; les écritures SQL directes de la structure
    (`Structure.cs`, consultations, stock) et les autres historiques (fiches, CRM, stock) restent à marquer quand leurs
    outils viendront ; « 🤖 via <client> » de l'historique et pastille de la pièce faits au lot 11 pour les pièces seulement
    (`GET /api/documents/{id}/origines`) ; pastille = création par un agent sans écriture humaine depuis (« relue » = réécrite) ;
  - adresse des lignes de `rechercher` : documents (`^[VATSE]_`) et fiches seulement ; autres types d'élément
    (GED, pointage, mouvement de stock…) sans adresse ;
  - garde-fou GED_CONFIDENTIEL : aucun outil GED encore (nœuds et clés à poser avec le premier outil de la GED) ;
  - écrans (lot 11) : modèle SUR_MESURE non proposé à la création (arbre des droits du délégant à monter : `/api/droits/catalogue`
    est réservé à l'administration des profils) ; filtres compte, agent et élément du journal appliqués dans le navigateur sur
    1 000 lignes au plus (période par le serveur) : filtres serveur à ajouter si le journal grossit ; correction d'une proposition
    en JSON brut (écran par exécuteur à prévoir) ; jsdom absent du dépôt : écrans testés par leurs gabarits HTML et fonctions
    pures ; « Mon compte › Agents » sur la page existante `/compte` (ancre `#agents`), pas de route `/mon-compte` ;
  - file des propositions (lot 10) : écran `/agents/propositions/<id>` fait au lot 11 ; messages `erreurs.<CODE>` des
    nouveaux codes (`MCP_PROPOSITION_*`, `MCP_MOTIF_REQUIS`, `MCP_CONTENU_INVALIDE`, `MCP_DEJA_VALIDE`, `MCP_DESTINATAIRE`,
    `MCP_VENTILATION_VIDE`) : non « sûrs » pour `npm run extraire-erreurs` (messages composés ou multiples), le message du
    serveur reste affiché ; propositions échues : état calculé à la lecture
    (jamais écrit), purge à prévoir avec celle du journal ; « à valider » ouvert à tout humain qui a le droit exigé, pas
    seulement au délégant (à confirmer) ; dépassement du montant de validation à l'acceptation : la tâche du Suivi créée par
    `MontantDepasseAsync` est annulée avec la transaction de l'acceptation (seul le refus 422 reste) ;
  - `appliquer_ventilation` : quantités des parts ramenées à l'unité de la ligne au prorata du besoin ; parts COMMANDE en
    S_DEMANDE sans affectation à la commande en cours ; tiers des S_RESERVATION / S_DEMANDE recopié de la demande (celui de
    la transformation) ; A_COMMANDE : fournisseur posé en SQL sur le brouillon (comme une demande de prix copiée) ; réappros sans
    fournisseur principal signalés (`sans_fournisseur`), non commandés ; besoins d'une demande déjà transformée en partie :
    la ventilation repart de la quantité totale de la ligne (pas du reste par étape) ; filtre `NOT lig_solde` des commandes en
    cours de la ventilation à revoir (la case dit que la ligne solde sa ligne parente) ;
  - recettes (lot 13) : « Demander à l'agent » copie seulement le prompt (aucun client n'a d'adresse de nouvelle conversation
    préremplie documentée : option `adresseClient` de `demanderAgent` prête, non branchée) ; référence passée = identifiant
    de l'élément (les outils lisent par identifiant) ; recettes fournies par `db/310` (jamais réécrites au rejeu : une
    évolution de leur texte passe par un nouveau script) ; obtention d'un prompt non journalisée (aucune donnée lue) ;
    bouton masqué sur une fiche ou une pièce en création et tant que les recettes ne sont pas lues (cache d'une minute) ;
    pas d'agent hébergé (lancement planifié des recettes : § 10.3, hors plan) ;
  - `proposer_tiers` : nœud `annuaire` retenu par le garde-fou TIERS (actif par défaut) → dépôt refusé tant qu'il n'est pas
    levé ; `envoyer_document` : droit CREER sur `mail` exigé de l'humain en plus du nœud du type ; non éprouvé en base (pas de
    compte d'envoi dans la base d'essai).
- [ ] **Module de partage de fichiers** (auto-hébergé ou kDrive d'Infomaniak) : lien de téléchargement à la place des
  pièces jointes trop lourdes pour un courriel.

### Chaîne des achats et marchés

Analyse achevée (lots 1 à 7 réalisés, voir « Réalisé »). Restent :

Décisions du 31/10/2026 : `PIED_GLOBAL` gardé (prorata dans le pied de chaque document, somme affichée au pied
global). Lots à venir :

- [ ] Imputation d'un avoir ou d'un trop-perçu sur une facture (partie document faite le 31/10/2026 : onglet Règlements,
  éditions, reste à payer) : écritures avec le module Comptabilité complet.

### Comptabilité

Analyse du 25/10/2026 : [ANALYSE-MODULE-COMPTABILITE.md](documentation/conception/ANALYSE-MODULE-COMPTABILITE.md)
(base en trois lots, puis module complet). Base réalisée : lots 1 (plan, collectifs, comptes des tiers, TVA), 2 (types
comptables, ventilation) et 3 (écritures, export Sage 100).

- [ ] Lot 3, à valider : modèle Sage 100 (colonnes, ANSI, JJMMAA, sens et montant) à reproduire dans le format
  d'import paramétrable de Sage puis à essayer sur un vrai fichier ; modèle personnalisé seulement par l'API
  (`PUT /api/comptabilite/export/modele`), pas d'écran de saisie des colonnes.
- [ ] Écritures des encaissements (acompte encaissé, TVA à l'encaissement ; `ReglesEncaissement.cs`) : à faire valider par
  l'expert-comptable, dont la date de reprise (`encaissements_depuis`, jour d'application du script) ; anciens reçus d'acompte sans TVA à annuler et
  refaire (`ACOMPTE_SANS_TVA`) ; TVA déductible des achats à l'encaissement et délégation de paiement non traitées.
- [ ] **Module Comptabilité complet** : journaux tenus, exercices et clôture, saisie d'écritures, lettrage, règlements
  et TVA sur les encaissements (module Règlements), FEC, contre-passation des pièces modifiées après transfert.

### GED

- [ ] Revue des fins de conservation (DETRUIRE : purge proposée, jamais pour le coffre-fort).
- [ ] Texte des images (OCR) et des .msg non extrait ; résumé automatique (agent IA local).

### Sous-traitance

Analyse du 23/10/2026 : [ANALYSE-MODULE-SOUS-TRAITANCE.md](documentation/conception/ANALYSE-MODULE-SOUS-TRAITANCE.md).

- [ ] DC4 : remplissage du formulaire officiel (PDF de l'administration) à étudier ; aujourd'hui édition propre qui en
  reprend les rubriques (ST17).
- [ ] Engagé et réalisé de la sous-traitance à reprendre dans la rentabilité continue du chantier (Exécution,
  possibilité 1) quand elle existera ; aujourd'hui bloc « Sous-traitance » de l'onglet Gestion du marché de vente (ST30).
- [ ] Faire relire le cadre réglementaire (§ 3 : vigilance, autoliquidation, autofacturation, paiement direct) par
  l'expert-comptable ; écritures du paiement direct, de la délégation et de l'autoliquidation à préciser avec le
  module Comptabilité (ST14, ST15).

### RFE
- [ ] Module Facturation électronique (réception obligatoire depuis le 01/09/2026) : **plan terminé le 12/11/2026**
  (29 lots, [facturation-electronique.md](documentation/conception/plans/facturation-electronique.md) : lignes « Réalisé »
  de chaque lot ; référence [FACTURE-ELECTRONIQUE.md](documentation/modules/FACTURE-ELECTRONIQUE.md)). Reste à faire :
  - [ ] **SQL à appliquer par l'utilisateur** (jamais appliqué par Claude hors des bases jetables des tests), par
    `installation base mettre-a-jour` sur `logibtp` et `logibtp_demo`, dans l'ordre du manifeste : `modules/comptabilite/db/094g`,
    `modules/facture-electronique/db/099f`, `099g`, `099h`, `099i`, `db/121` et `db/131` (régénérés), `db/295` à `db/305` ;
    **avant de relancer l'API** (EF lit `ent_fe_nature`, `ent_fe_differe` ; le contrôle lit `mar_fe_role`). Puis activer le
    module (Paramètres › Modules), régler la plateforme, le régime de TVA et le matricule (onglet E-reporting). Sur une base
    créée par le manifeste, `ctv_categorie_en16931` est vide (094g passe avant les catégories de db/223) : rejouer 094g.
  - [ ] **Non vérifié en navigateur** (vérifié par les tests seulement) : page `/facture-electronique` (Flux, Dépôt manuel,
    Encaissements, E-reporting, Paramètres et cases des options), onglet Chronologie de la page document (statuts posés :
    En litige, Refuser), liste « Factures reçues à traiter » (vue 1014) et glisser-déposer d'un Factur-X ou XML, « Créer la
    facture » d'un courriel, Traçabilité d'une facture de sous-traitance reçue, bouton « Vérifier dans l'annuaire » de la
    fiche personne, bandeau de complétude, pastille, « Émettre », « Envoyer plus tard », « Annuler par avoir interne »,
    champ « Nature (facture électronique) » des Options, « Notre place dans le marché » de la fiche marché, notifications ;
    page de démonstration du module (port 5181). Jeu de démonstration sur l'API réelle :
    `node client/scripts/generer-facture-electronique-demo.mjs [host]` (lot 29, à lancer une fois les scripts appliqués ;
    non exécuté contre une API en développement).
  - [ ] **E-reporting : règles à confirmer** (risque R7, spécifications DGFiP non lues dans le dépôt) : périodicité par régime
    (`ReglesEreporting.Periodicite`), dates limites (aucun envoi automatique), contenu d'une rectificative RE (période entière
    renvoyée), relance d'un rejet en « -E2 », types CO / MO et bloc References (absents du XSD), encaissements négatifs
    refusés par G1.16, catégorie TT-81 (E exonérée en TPS1 / TLB1), encaissements des avoirs non déclarés, acquisitions
    internationales (déclarant BY) non collectées.
  - [ ] **À valider par l'expert-comptable et la PA choisie** : cadres et nature biens / services / mixte (Q8), BT-8 par
    `mentions.tva_debits` ; S5 / S6 / payeur (garantie du marché non contrôlée), S3 B2G non émis ; situations : postes TTC
    hors facture (BT-115 ≠ net à payer, retenue en note ABU, paiement direct non déduit), TVA d'une situation en cumul ;
    Encaissée : part des services d'une mixte prise sur le HT cumulé, montants au prorata du TTC émis ; règle ArchiveOnly des
    avoirs internes ; autoliquidation de la sous-traitance reçue (`per_st_autoliquidation`).
  - [ ] **Contrôle veraPDF du lot 18** à lancer à la main (absent de la machine) : `npm run exporter-resultats --workspace
    modules/edition/js` puis `verapdf --flavour 3b modules/edition/tests/resultats-js/05_pdfa.js.pdf` ; noter le résultat au lot 18.
  - [x] Écrans de paramétrage manquants : faits le 13/12/2026. Onglet Paramètres de `/facture-electronique` : niveau et envoi des
    signaux, code BT-3 par type de pièce de vente, biens / services par nature d'article (`Btp/ParametrageFeBtp.cs`,
    `facture-electronique/parametrage-fe.js`) ; case « Code service obligatoire » de la fiche personne (db/1.9 : CODE_SERVICE_ABSENT
    bloquant). Non vérifiés en navigateur.
  - [ ] Émission, points ouverts : pièce **enregistrée** contrôlée (pas la saisie en cours) ; pièce à 0 € (BG-23 absent du
    Factur-X) ; Factur-X du modèle d'édition par défaut, distinct du PDF de la validation ; tiers jamais vérifié émis quand même
    (adresse = SIREN) ; avertissement PEPPOL-EN16931-R008 (livraison vide) ; moyens LCR et autres : code 1 ; cadres 8 / 9 non
    émis ; ni motif d'exonération à la ligne, ni BT-33, ni rôle du payeur ; BR-FR-14, 27 à 30, CO-10, CO-14 / 15, MV / BD non
    repris dans la complétude ; pièce d'avancement suivie d'autres : annulation refusée ; suspension de relance levée à 205
    seulement ; Encaissée sans notification ni envoi automatique (Q15 (b)) ; récapitulatif de cotraitance produit hors LogiBTP.
  - [ ] Réception, points ouverts : statuts 205 / 211 posés sur la connexion du module pendant la transaction de la validation
    ou du règlement (un échec ensuite laisserait le statut) et en requête HTTP seulement, 211 sans montant ni annulation ;
    facture de sous-traitance sans avancement ligne à ligne ; écarts de prix vus à la validation seulement ; Factur-X glissé sur
    une facture d'achat : nouvelle pièce ; avoir de sous-traitance en A_AVOIR ; 224 rattaché par le numéro seul, facture jointe
    au 224 non lue, demande de paiement sans tâche du CRM ; cadres S6 et S3 non traités à la réception ; nom de la PA inconnu de
    l'annuaire (« PA » ou « PPF »).
  - [ ] GED : élément `EREPORTING` (transmissions d'e-reporting, `db/305`) absent de l'arborescence de l'explorateur (documents
    trouvés par la recherche) ; ouvrir la GED depuis le détail d'une période.
  - [ ] Base jetable complète désignée par `LOGIBTP_TEST_PG` : trois échecs connus hors chantier
    (`IntegrationPostgresTests.Agregats_identiques_au_js` et `Lots_par_cle_identiques_au_js` : colonnes de démonstration
    absentes ; `RelancesBtpTests.Devis_en_mode_tache_cree_la_tache_sans_courriel` : date attendue fixe) ; échecs intermittents
    du chantier corrigés au lot 29 (collection `CollectionBaseFe` et verrou `VerrouBaseTests.FactureElectronique`).

### Import

- [ ] OptimBTP : décider du sort des champs non repris (heures, poste de travaux, compléments de pied, première page
  et texte de fin…).
- [ ] Rattachement automatique du client à l'annuaire.
- [ ] Reprise d'une base MDE ou OptimBTP dans une nouvelle base : plan
  [reprise-mde-optim.md](documentation/conception/plans/reprise-mde-optim.md), lot 17 fait le 13/12/2026 (tables `PP_*` : sens de `PP_ATELIER.MATIERE` inconnu, opérateurs rapprochés des salariés par prénom) ; phase 1, lots 0 à 15, et lot 16 GED et notes faits le 16/11/2026 ; référence `documentation/modules/IMPORT.md`) ; analytique MDE gardé dans le paramètre comptable `reprise_analytique`, à exploiter par l'export Sage 100 ; lettres de types de paiement MDE autres que C et V (table `mode_paiement`) à confirmer sur une base réelle ; bibliothèque (lot 8) : codes `TYPEELEM`, ratios d'unités MDE, quantité des composantes et unités de conversion OPTIM à confirmer sur une base réelle ; structure (lot 9) : fonctions des intervenants, libellés d'états OPTIM et affaires closes sans date à confirmer sur une base réelle ; pièces de vente (lot 10) : remises et PV MDE à confirmer sur une base réelle, postes de pied, métrés, liens de transformation et note CRM des champs d'en-tête non repris ; avancement (lot 11) : sens des colonnes MDE (MTSITUATION, PCAVT) et OPTIM (VSL_MtHT, pièce SIT = facture de la période) à confirmer sur une base réelle, retenues et acomptes déduits au lot 13 ; achats (lot 12) : LGA_QteLivre des réceptions et PSS_MtHT cumulé à confirmer, frais de port OPTIM et liens de lignes non repris ; règlements (lot 13) : sens de COMM_ECHEANCE.CODELOGICIEL / FIN_DOCUMENT.TYPETIERS, TYPECAUTION de PMEDOCRETENUE et compensations OPTIM (VRV_VRV_Id_Avoir) à confirmer sur une base réelle, durée VRG_NbMois perdue (tinyint lu en booléen) ; exploitation (lot 14) : rubriques MDE (CODERUB) et indemnités OPTIM à rapprocher dans `rubrique_pointage` sur une base réelle, heures d'équipe MDE sans salarié non reprises ; stock (lot 14) : unités de durée de PMECHTSUIVMAT, RCS_Mouvement et consommations OPTIM sans article à confirmer sur une base réelle. Scénario e2e `e2e/reprise.spec.ts` à jouer sur le poste ; reprise exécutée dans la requête HTTP (tâche de fond à décider après l’essai sur une grosse base réelle).

### Demandes du 25/10/2026

Analyse et découpage en lots : [ANALYSE-DEMANDES-2026-10.md](documentation/conception/ANALYSE-DEMANDES-2026-10.md) (anomalies B1 à B7, améliorations, lots 0 à 11). À étudier :

- [ ] Poste de travaux (documents ; champ OptimBTP non repris).
- [ ] Tiers par compte (comptabilité) dans le module Liste avec saisie : capacité d'édition des listes à concevoir.
- [ ] Ouvrages fabriqués par l'atelier gérés en stock, ou achetés tout faits (lien avec les tarifs fournisseurs).
- [ ] EcoTaxe.
- [ ] Secteur du chantier et des documents de vente.
- [ ] Demandes de prix d'achat « sur ordre » : déverrouiller plusieurs commandes pendant la durée du chantier en conservant les prix de la demande.

### Traitements longs ([plan](documentation/conception/plans/traitements-longs.md))

- [ ] Traitements longs : lot 24 fait le 29/11/2026 (reprise de données sur le mécanisme commun : `TraitementReprise`, connexion de la source chiffrée dans la tâche, `TachesReprise` retirée) ; reste à jouer une reprise réelle sur une copie jetable de `logibtp_reprise` suivie à l'écran puis interrompue par un redémarrage de l'API (lots 22 et 23 abandonnés le 29/11/2026 : recalcul de 4 976 éléments, période globale la plus lourde, en 3,2 s, routes `PUT /periodes` et `POST /recalcul` synchrones ; lots 20 et 21 abandonnés le 29/11/2026 : aucune base de développement ne compte plus de 2 articles avec événements, 22 ms par article, route `revaloriser` synchrone, à remesurer sur une base chargée ; lots 18 et 19 abandonnés le 29/11/2026 : rétention de 208 documents en 1,4 s, indexation de 200 documents à 12,5 ms par PDF, routes GED synchrones ; lot 17 fait le 29/11/2026 : déclaration client de `documents.plusieurs` ; aucun écran n'appelle `api.transformerPlusieurs`, à brancher sur `suivre` quand l'écran existera ; lots 10 à 15 abandonnés après mesure sous 30 s ; lot 16 fait le 29/11/2026 : `TraitementTransformationMultiple`, `documents.plusieurs`, seuil de 10 sources, route `POST /documents/plusieurs` en 200 ou 202 ; lot 9 fait le 29/11/2026 : `client/src/app/traitements.js`, icône du bandeau, abonnement global, page `/parametres/traitements`, `diffusion.js` du cœur supprimé ; lot 8 fait le 29/11/2026 : `ReevaluationDroitsBtp`, `AddModuleTraitement` / `AddTraitements` / `MapModuleTraitement` dans `Program.cs`, routes `/api/traitements` déclarées ; lot 7 fait le 29/11/2026 : panneau `PanneauTraitements` et `IconeTraitements` du module `traitement` ; lot 6 fait le 29/11/2026 : routes de suivi `MapModuleTraitement`, `ServiceSuiviTraitements`, `DemarrageTraitements`, `PurgeTraitements` ; lot 5 fait le 29/11/2026 : module `traitement`, table `traitement` (`1.1_traitement.sql`), `MagasinTachesPg`, `AddModuleTraitement` ; lot 4 fait le 29/11/2026 : `suivreTraitement`, `boutonTraitement`, `etatTraitementHtml` du socle ; lot 1 fait le 28/11/2026 : codes, contrat `ITraitementLong`, `IMagasinTaches` et magasin en mémoire du socle ; lot 2 fait le 28/11/2026 : `ExecuteurTraitements`, `ServiceTraitements`, `DiffusionTraitements`, `AddTraitements` / `AddTraitement<T>()`, `IReevaluationDroitsTraitement`). Reportés : multi-instance complet (relais de la diffusion par `LISTEN / NOTIFY`, Q9 c), notification en base de la fin d'un traitement (Q23 b), outil MCP de suivi (Q20 c).
- [x] Traitements longs : créer `modules/traitement/CLAUDE.md` et le lier depuis `MODULES.md` (contexte condensé du module, hors procédure des lots) : fait le 13/12/2026.
- [ ] Traitements longs : après `npm install` (worktree d'origine sans `node_modules` propre), repasser `client/src/app/pages/planning.js` de l'import relatif du socle à `@logibtp/socle/diffusion`, et vérifier `npm run build` du client et le parcours manuel du lot 9 (traitement lancé, changement de page, panneau et message de fin).

### Campagne d'usage T1222a ([plan](documentation/conception/plans/usage-t1222a.md), lots 1 à 13 faits le 23/12/2026) : restes

- [ ] Scénarios e2e T1222a à lancer sur le poste (écrits sans exécution) : `e2e/crm-notes.spec.ts` (notes à prendre,
  salarié d'agence) et `e2e/commercial-devis.spec.ts` (demander la validation, marge nette).
- [x] Q3 b : quand un membre prend la note, notifications « à prendre » marquées traitées au passage suivant de la source (fait,
  T1223c lot 14).
- [ ] Q11 a : proposer de retirer les intervenants repris de l'ancien chantier (mémoriser leur origine dans
  `ent_intervenants`).
- [ ] Q21 : adresse « / » avant « Quitter quand même ? » (module Navigation) ; premier caractère perdu après Entrée, à
  rejouer à la prochaine campagne.
- [ ] Onglet Analyse : la marge diffère du total réel du document pour un ouvrage à PV fixe en mode B et pour les
  ouvrages en mode D (l'onglet additionne les composantes, `margeNette` part du montant HT de la ligne vendue).
- [ ] `REMISE_MAX` utilise encore le type de prix de la ligne seule (tranche en option).
- [ ] Liste des individus gardée en cache par fenêtre dans `client/src/app/execution/execution.js`.
- [ ] Envoyer, Validé par le tiers, Rejeter proposés sans le droit VALIDER.

### Campagne d'usage T1223a ([plan](documentation/conception/plans/usage-t1223a.md), lots 1 à 15 faits le 23/12/2026) : restes

- [ ] Scénarios e2e T1223a à lancer sur le poste (écrits sans exécution) : `e2e/crm-notes.spec.ts` (tâche confiée
  notifiée une fois, note ouverte en profil SAISIE sans 403) et `e2e/commercial-situations.spec.ts` (n° de situation
  provisoire puis 1, 2).
- [ ] 409 en ligne sur un document (`garderEnConflit`) : à couvrir en e2e (méthodes privées de la page).
- [ ] Modèle d'édition : colonne « Précédent HT » libellée « Déjà facturé HT » sur une situation (titre de colonne fixe
  aujourd'hui, sans condition).
- [ ] Q26 (1) : « Nouveau » crée la pièce aussitôt (tous types, `PageDocument.nouveau`) ; ne la créer qu'au choix du
  tiers ou du marché demanderait de revoir la création (non reproduit tel quel : facture 1838).
- [x] Q26 (3) : solde du tiers (dû, échu, retenues, prochaine relance) : onglet « Solde » de sa fiche (fait, T1223d plan 2 lot 10).
- [ ] Q3 a : partir d'une situation en brouillon (non retenu ; avertissement seulement).
- [x] Q8 : validation seule du bon de réception par le magasinier quand il ne dépasse pas la commande (fait, T1223c lot 6).
- [ ] Q11 : marges visibles des profils SAISIE (décision de paramétrage).
- [ ] Q13 : lister les comptes ayant VALIDER sur un type pour proposer un valideur sans responsable de service.
- [ ] Q15 : notifier le salarié planifié.
- [ ] Q20 b : infobulle de « Copier » sur un devis en brouillon (remplacée par le message de la copie : le bouton de la
  liste ne connaît pas l'état de la ligne).
- [ ] Marge nette : agent `revue-parite` à lancer sur `calcul/marge.js` ↔ `MargeNette.cs` (parité vérifiée par le jeu
  commun seulement).
- [ ] Gênes non traitées de l'audit (§ 4) : objet par défaut non sélectionné, doublon « Matériaux Rhône-Alpes »,
  annuaire de la commande fournisseur, F4 dans la grille, quantité « 1 » du magasin, échéance au format ISO, verrou
  sans expiration, pastille illisible du planning.

### Retest T1223c ([audit](documentation/audits/usage-2026-12-23-T1223c.md), [plan](documentation/conception/plans/usage-t1223c.md), lots 1 à 19 faits le 23/12/2026) : restes

À rejouer sur la base demo ou à l'écran :
- [ ] Vus à l'écran le 23/12/2026 (captures), non corrigés : infobulle « avant remise de pied » posée sur la colonne « Déjà facturé », absente de la
  présentation « Avancement » ; dates en AAAA-MM-JJ (aperçu d'échéance, « relevé le »).
- [ ] Marge nette : DV2026-00198 (cause retenue d'après le code : le collage pose `lig_origine_id`).
- [ ] Réception : M6 (« À recevoir » illisible) et N5 (commande « Soldée » à tort, CF2026-00105) non rejoués ; le statut
  SOLDE (`f_document_statut`) ne compte que les pièces validées et les soldes. Résumé de l'entête et fenêtre Transformer.
- [ ] Grille : gêne « Tab sort de la ligne » sur Nature / quantité (cellules non éditables sautées) ; la perte d'un libellé
  de Titre (C-N1) ne s'est pas reproduite.
- [ ] À contrôler à l'écran : infobulle « avant remise de pied » ; boutons du magasinier sans écriture et refus d'une
  réception en excédent ; widget « Mes tâches » ; entête « Copie de », liste sans droit, erreur technique.

Scénarios e2e (rejoués le 23/12/2026 : commercial, achats, stock, ordres, sous-traitance, terrain et `crm-notes`, 102 sur 103) :
- [ ] Rejoués le 31/12/2026 sur `logibtp_demo` (Chromium, 221 tests) ; montants attendus de `commercial-chantier-complet` et
  `sous-traitance-paiement-direct` remis à jour. Restent en échec :
  - Révision de prix sur un marché à plusieurs commandes : TVA descendue dans les sections (`PostesMarche.DescendreTva`), sans test.
  - `metres-tranches-document` : PV d'un Titre à quantité vide dans la grille (3 × 100 € attendu, montant 300 € juste).
  - `droits` : compte restreint `testeur` (`e2e/.env`) à créer dans `logibtp_demo`, profil sans droit sur les fiches salarié.
- [x] `ordres-demandes`, « Nacelle » : fenêtre « Document modifié entre-temps » par-dessus la validation, vue une fois
  sur quatre passages (à reproduire) (fait, plan 6 lot 13 : non reproduit sur deux passages).
- [ ] Non joué : nettoyage des anciens dépôts (`E2E_NETTOYER_DEPOTS=1 npx playwright test e2e/nettoyage-depots.spec.ts`).
- [ ] Demande de validation : la démonstration ne désigne aucun responsable de service (responsable proposé non vérifié).
- [ ] Outillage : Playwright attend Chromium 1254, l'environnement distant fournit le 1243.

Reports :
- [ ] Suppression d'un brouillon : dans la liste, le bouton suit SUPPRIMER sur un type au moins (le module Liste ne sait
  pas le masquer par ligne) ; le serveur refuse selon le type.
- [ ] Colonnes de liste sans vue SQL (« Reste dû » des factures fait, T1223d plan 2 lot 9) : « Copie de »
  des devis (Q16), nombre d'écarts bloquants sur « En erreur ».
- [x] Grille : Alt+Entrée et Ctrl+Entrée sans effet pendant la saisie d'une cellule ; à décider : valider puis insérer (fait, plan 6 lot 2).
- [ ] « Déjà facturé / Reste » : seuls les postes HT en % ou coefficient sont répartis (pas un poste en montant sans
  avancement, ex. révision de prix).
- [ ] Unités : dans la composition d'un ouvrage (fiche de l'élément), ni conversion ni message « Pas de conversion connue ».
- [ ] Magasinier sans écriture sur les documents : transformer une commande en réception, supprimer ou dévalider restent
  soumis au profil (voulu par le lot 6).
- [ ] Retenue : SI2026-00026 et SI2026-00027, validées, gardent leur retenue sur le HT (avoir si besoin).
- [ ] Fenêtre de validation d'avancement : les situations reprises par une facture ne sont pas listées (Q7).
- [ ] Tâches : une note terminée à la main (hors demande de validation) garde ses notifications « Confiée à vous » ou
  « Message reçu » à traiter.

### Campagne de nuit T1223d, plan 2 Vente ([audit](documentation/audits/usage-2026-12-24-T1223d.md), [plan](documentation/conception/plans/usage-t1223d-2-vente.md), lots 1 à 13 faits le 24/12/2026) : restes

- [ ] Avenant créé depuis le marché : la vue de colonnes par défaut d'une commande n'a que le PV net (non saisissable) ;
  passer par la vue « Complet » pour taper un prix.
- [ ] « Nouvel indice » : une facture n'a pas de demande (elle s'annule par avoir) ; une pièce déjà transformée exige
  FORCER, la demande ne le dit pas.
- [ ] Récapitulatif du marché : situé et facturé d'une commande sont ramenés au net par le rapport HT net / HT des lignes ;
  un écart d'un centime avec les pièces reste possible à plusieurs remises.
- [x] Causes non trouvées, à rejouer : S7-3 (deux prix après Ctrl+←), S7-4 (métré au clavier), S7-7 (ouvrage à 0,0000),
  S10-9 (rentabilité : acompte payé à 0, reste à facturer) (fait, plan 6 lot 13).
- [ ] S10-11 : lien « Nouvelle condition » (administrateur) depuis la liste des conditions de paiement.
- [ ] Gênes S7 : sélection revenue à la ligne 1 après l'enregistrement, « prix client » refusé sur un PV fixe malgré « écrit sur 6 ligne(s) »,
  coefficient de remise pris pour un pourcentage, montant et marge absents de la liste des devis, message de doublon qui
  désigne l'original, client et montant absents de la fenêtre de validation d'un devis.
- [ ] Gênes S10 : Entrée dans un combo de la grille quitte la ligne, échéancier au format ISO, « Répartir » sert
  d'anciennes échéances d'autres pièces, ligne de demande d'acompte sans unité, marché absent de « Marchés à facturer ».

### Campagne de nuit T1223d, plan 3 Achat ([audit](documentation/audits/usage-2026-12-24-T1223d.md), [plan](documentation/conception/plans/usage-t1223d-3-achat.md), lots 1 à 10 faits le 25/12/2026) : restes

- [x] Comparatif des offres : ni unité ni délai de livraison par fournisseur (fait, plan 6 lot 6).
- [ ] Objet d'une pièce copiée ou transformée : repris tel quel, à distinguer de l'original.
- [ ] Imputation d'un règlement : le point décimal n'est pas accepté comme la virgule.
- [x] Dernier prix négocié avec le fournisseur absent de la saisie d'une commande (fait, plan 6 lot 6).
- [ ] S8-7 : écart de prix facture / commande signalé à la validation seulement ; date abrégée « 24/12 » perdue avec Tab.

### Campagne de nuit T1223d, plan 4 Stock, exécution, SAV ([audit](documentation/audits/usage-2026-12-24-T1223d.md), [plan](documentation/conception/plans/usage-t1223d-4-stock-execution.md), lots 1 à 7 faits le 25/12/2026) : restes

- [x] S12-4 : proposition d'approvisionnement sans fournisseur : l'écran ne dit pas d'ajouter un tarif à l'article (fait, plan 6 lot 7).
- [ ] S11-2 : provenance d'une ligne (achat, stock, sous-traitance) invisible sur la ligne ; S11-6 : pas de vue
  « avancement de la commande par ligne ».
- [ ] S14-4 : la tâche de validation d'une facture SAV à revoir avec les responsables désignés (plan 1, lot 3).
- [x] S12-3 : articles EPI et outillage de la démonstration (fait, plan 5 lot 7 : `scripts/demo/completer-donnees-demo.sql`).
- [ ] Bon SAV : pièces d'un article suivi par lot ou numéro de série, non essayées dans un navigateur.

### Campagne de nuit T1223d, plan 5 Transverse ([audit](documentation/audits/usage-2026-12-24-T1223d.md), [plan](documentation/conception/plans/usage-t1223d-5-transverse.md), lots 1 à 7 faits le 25/12/2026) : restes

Démonstration :
- [x] Appliquer aux bases de démonstration `scripts/demo/completer-donnees-demo.sql`, `nettoyer-pieces-e2e.sql` puis `node scripts/demo/completer-demo.mjs`.

Restes relus le 25/12/2026 : [analyse et questions](documentation/conception/plans/usage-t1223d-restes-questions.md) et [plan 6](documentation/conception/plans/usage-t1223d-6-restes.md).

Restes du plan 6 (lots 1 à 13 faits le 25/12/2026) :
- [ ] Rentabilité : les situations reprises après un avoir avant le 25/12/2026 n'ont pas de lien vers leur commande ; leur facture
  reste comptée au budget (S10-9). Rattrapage des bases existantes à décider (`document_lien`, puis recalcul du chantier).
- [ ] Pièces du poste non rejouées : TS2026-00060 à 0, CF2026-00105 (M6, N5), DV2026-00198.
- [ ] `modules/document/CLAUDE.md` dit encore « Verrou sans expiration » : un verrou se libère après 12 h (Q14).

Retest T1225a ([audit](documentation/audits/usage-2026-12-25-T1225a.md), [corrections et restes](documentation/conception/plans/usage-t1225a.md)) :
B1, B2, B4 (avertissement, total), N1, N11 et N13 corrigés le 25/12/2026 ; B3 déjà corrigé par le plan 6.
- [ ] Q1 à Q3 faits sans test sur base (requêtes) : à vérifier sur la base (validation d'avancement dans l'ordre, avoir sans origine, congé sur semaine validée).
- [ ] Choisir le chargé d'affaires de AFF-2026-001, AFF-2026-002 et AFF-GEST-2026 (aucun individu rapproché par db/256).
- [ ] N16 : confirmer sur SI29 / SI30 que ce sont des factures mixtes (part des services affichée), avant tout envoi.
- [ ] Intervention SAV saisie au bureau : reprendre le chantier et le client de l'équipement choisi.
- [ ] Rejouer les constats NON REJOUABLE et NON CONCLUANT, le gérant, le métreur, le chef d'équipe et le touche-à-tout.

Campagne T1231a, séance A ([analyse, plan et résultat](documentation/conception/plans/usage-t1231a.md)) : lots 1 à 9 faits le 01/01/2027.
- [ ] `logibtp` : appliquer `db/1.31` puis `db/1.32`, rejouer `db/121` et `db/191` (accord écrit), **avant** de relancer l'API de cette version ; fait sur `logibtp_demo` le 01/01/2027.
- [ ] Compte `testeur` à créer (2 scénarios de `droits.spec.ts`) ; tests sur base en échec avant ces lots : `PvLeveeReservesTests` (service d'édition absent du montage) et `ReservesReceptionTests` (réserves ouvertes : 2 au lieu de 1).
- [ ] Ordres : double insertion d'étapes `exe_ordre_etape` refusée par la base lors d'appels simultanés (journal de l'API pendant les e2e).
- [ ] Situation : « précédent » et « période » du pied incluent les options avancées (moteur, `InfoSituation`, à vérifier en JS et C#).
- [ ] PA posé par le moteur faute de saisie : après rechargement, changer le PV en fait un vrai PA (marge fausse) ; à distinguer en base.
- [ ] Sortie de stock déjà corrigée : sa dévalidation n'est pas bloquée (le retour resterait) ; onglet Options : saisie perdue à la tabulation.
- [ ] Séances B à F de la campagne à jouer.

Campagne B1225B (autre poste, [corrections](documentation/conception/plans/usage-b1225b.md)) : U1 et U2 faits le 26/12/2026.
- [ ] Après fusion : appliquer `db/1.18` et `db/1.19` (accord écrit), relancer API + client, rejouer la campagne (M26 non reproduit).
- [ ] U3 : M11 et M15 faits le 01/01/2027 (T1231a, M17 et M18). Q8 (tarif du fournisseur choisi), M25 + Q9 (début = prochain jour ouvré), G18 (marché d'un autre chantier proposé). M17, M20, M23, M24 et M27 faits le 27/12/2026.
- [ ] Gênes G1–G26 et idées I1–I9 de l'analyse : par écran, après la prochaine campagne.

« Validé » et « Envoyé » distincts (B1227A, Q3) : fait le 27/12/2026, [détail](documentation/conception/plans/usage-b1227a.md).
- [ ] Après fusion : appliquer `db/1.28` puis rejouer `db/300` et `db/121` (accord écrit), avant de relancer l'API.

Campagne B1226A (autre poste, [corrections](documentation/conception/plans/usage-b1226a.md)) : lots 1 à 9 faits le 26/12/2026, restes ci-dessous.
- [ ] B5 + Q3 (reste) : statut « Validé » de l'avoir d'annulation ; gardé « Annulé » car les sommes `NOT annule` (v_document_valable)
  compensent la facture et son avoir ensemble ; il part maintenant en FE quand la facture y est partie.
- [ ] M44 (reste) : période par ligne et en TTC.

Campagne B1226B (retest de B1226A, [corrections](documentation/conception/plans/usage-b1226b.md)) : lots 1 à 9 faits le 27/12/2026, restes ci-dessous.
- [ ] Après fusion : appliquer `db/1.23` à `db/1.27`, `modules/crm/db/1.1` et `1.2`, `modules/comptabilite/db/1.1`, rejouer `db/255`, `176`, `191`, `300`, `121` (accord écrit), relancer API + client,
  rejouer les écrans et les e2e (dont `achats-consultation.spec.ts`, fenêtre « Retenir »).
- [ ] Pièces validées avant le lot 2 (RF2026-00055, FF2026-00032 de la base testée) : non corrigées, montants à reprendre par avoir.
- [ ] Délégation de paiement : part prise en charge par le client sans écriture comptable ; `EditionsBtp.ResteAPayer` ne la déduit pas.

Campagne B1227A, partie 1 ([corrections](documentation/conception/plans/usage-b1227a.md)) : faite le 27/12/2026 dans la même PR, restes ci-dessous.
- [ ] Après fusion : vérifier CH-2026-117 (engagé de CST2026-00039) après le recalcul.
- [ ] CRM : prospect créé depuis la note (les autres restes, B1225B à B1227A, sont faits : plan § « Restes »).

Campagnes B1227B et B1228A ([corrections](documentation/conception/plans/usage-b1227b-b1228a.md)) : lots 1 à 11 faits le 28/12/2026, restes ci-dessous.
- [ ] Après fusion : recréer la base à zéro ; donner le profil Magasinier aux comptes du magasin.
- [ ] Vérifier AV2026-00010 (B1227B) ; sens du « 0 » de la pastille « Compteurs » du matériel.

Unité de l'interface (relevé § « Écarts par critère » de l'audit) : gabarit commun des pages « maison », chantier à analyser à part.
- [ ] R3 Boutons : création nommée d'après la pièce (« Document ▾ », « Ordre ▾ », « + » sans texte) ; un seul « Enregistrer » en haut
  à droite des pages de paramétrage (9 formes aujourd'hui).
- [ ] R5 Listes : recherche, tri, filtres, compteur, export et état vide unique sur les écrans hors liste générée (Relances, 12 écrans de stock et d'exécution, paramétrage) ; « 100+ lignes » en haut et N en bas.
- [ ] R6 Fiches et pièces : onglet d'ouverture identique ; onglet Règlements masqué sur devis, commande, livraison ; mode et
  fermeture des fiches lot, inventaire, équipement ; brouillon numéroté au clic (voir Q26 (1) de T1223a).
- [ ] R10 Fenêtres : focus sur le choix sûr (« Modifications non enregistrées »), bouton nommé par l'action (Transformer, Copier).
- [ ] R13 Statuts : même pastille dans l'entête de pièce que dans la liste ; « OUVERT », « DISPO », « REBUT » en casse normale ;
  « En facturation » tronqué ; « Envoyé » d'une réception ou d'une facture fournisseur.
- [ ] R15 Présentation : une taille de titre (19,2, 22 et 28 px) ; colonnes essentielles visibles à 1440 et 1024 px ; mots coupés ;
  police à chasse fixe des fils ; panneaux superposés à 390 px.
- [ ] R16 Navigation (✕ Fermer des pages « maison » fait, plan 6 lot 11) : retour ; aperçu et « Note… » dans l'application ; Exécution › Paramètres.

Gênes des scénarios, par zone (relevées par l'audit du 24/12, à revérifier après les plans 1 à 5) :
- [ ] Grille : Échap annule la saisie d'une cellule sans prévenir ; taux de remise de pied non saisissable.
- [ ] Bibliothèque : la copie d'un article garde l'historique.
- [ ] Ventes : ligne d'une demande d'acompte sans unité, « Reste à facturer » d'une situation déjà facturée, marché « En cours » alors
  qu'il est facturé et réceptionné, coordonnées du client remplacées par celles du contact, « Enregistrer » sans modification qui
  incrémente la version, ▶ « document suivant » pris pour un lancement.
- [ ] Achats et sous-traitance : délais des offres non repris dans la commande ; règlement non réparti sans alerte ; fenêtre de
  validation d'un devis sans client ni montant ; intervenants d'autres lots repris en paiement direct ; TTC de la commande (TVA) et
  du marché (autoliquidation) différents sans explication ; vue « le client paie X à nous, Y au sous-traitant ».
- [ ] Stock : écarts d'inventaire absents des mouvements ; reste d'une commande qui compte les réceptions en brouillon
  (RT-N3) ; sortie TS2026-00060 valorisée à 0.
- [ ] Exécution : colisage créé vide et non supprimable ; demande d'approvisionnement créée vide ; Synthèse « Terminé » sans signaler
  le reste.
- [ ] SAV : compte rendu perdu si l'on quitte ; liste du bureau inutilisable sur téléphone.
- [ ] Pointage et RH : équipiers en saisie libre seulement, sans type « absence » au terrain (S13-6) ; « Congés et absences » absent
  du menu du terrain ; période d'export par défaut ; rubrique ZONE absente de l'export ; widgets de factures à l'accueil de la RH ;
  habilitations absentes de l'accueil et de la cloche (données à vérifier).
- [ ] Rentabilité : « Réalisé » différent entre la liste et le détail (CH-2026-111) ; pas de colonne de marge dans la liste ;
  rattachement d'une facture payée modifiable, « Aucun » sur le chantier qui garde le projet et l'affaire.
- [x] e2e `fiches-lignes-documents` : jamais vert ; s'arrête à « Styles des lignes » (passer une ligne en Titre par la colonne Type), les 6 cas suivants
  ne sont donc pas joués (fait, plan 6 lot 1).
- [ ] Non vérifié à l'écran : question sur les composantes au même niveau que l'ouvrage (règle testée seule).

## Interface

### Ergonomie ([analyse du 31/10/2026](documentation/conception/ANALYSE-ERGONOMIE.md), décisions Q1–Q16 prises)

- [ ] Barres d'outils (suite de E1) : débordement replié dans un menu « ⋯ » en petite largeur (aujourd'hui : retour à la ligne des groupes).
- [ ] Choix en liste (I1, suite) : sélection multiple faite pour les destinataires du courriel d'une pièce (lot 8) ; reste la
  diffusion GED et les autres écrans, qui suivent le même appel (`choisirDestinataires`).
- [ ] Champs mois (`<input type="month">`, 13 écrans) : même saisie abrégée que les dates, à étudier.
### Personnalisation
- [ ] **Données système en base** (§ 8) : libellés `donnees.<table>.<code>.<colonne>` appliqués par le serveur
  (`installation personnalisation appliquer`, démarrage, mise à jour) sans écraser une valeur modifiée par la société
  (table `personnalisation_applique`).
- [ ] **Serveur** : notifications, courriels automatiques, éditions (Jint : `initialiserDictionnaire`) et messages
  d'exception lus par `Dictionnaire.cs`.
- [ ] **Phase 2** (§ 9) : stockage par base, génération des fichiers par société, page `/parametres/personnalisation`,
  repérage des clés à l'écran en mode débogage.
- [ ] Images de l'application à ajouter au répertoire : icônes PNG 192 / 512 de la PWA, logo de la page de connexion et de la borne.

- [ ] Écart de PA avec la bibliothèque (plan fiches-lignes-documents, lot 9, fait le 20/11/2026 côté client) : la conversion du PA
  de la ligne vers l'unité de stock est faite par le client (`bibliotheque/ecart-pa.js`, conversions de l'élément) ; une route
  du cœur qui la rejouerait côté C# (`UnitesLignesBtp`) reste à décider si un agent ou une édition doit l'utiliser. Hors ligne :
  pas d'indicateur.

- [ ] Zones d'entête des documents (plan fiches-lignes-documents, lots 10 et 11, faits le 20 et le 21/11/2026) : registre, colonnes `x_`,
  paramétrage, lecture et écriture avec le document (`DocumentComplet.Zones`, `DefinitionType.Zones`), saisie dans l'onglet Entête, contrôle
  des obligatoires à la validation, reprise à la copie / au nouvel indice / à la transformation faits. Lot 12 (21/11/2026) : colonnes `x_` de la liste des documents (source
  `documents` sur `v_liste_documents_zones`, db/1.4, libellé de la zone proposé comme titre) et `{{document.x_…}}` des éditions (dictionnaire
  complété). Colonnes `x_` des ordres faites le 13/12/2026 (db/1.8 : source « ordres » sur `v_liste_ordres_zones`). Reste : menu Paramètres et
  droit propre (l'écran est dans la page Paramètres des documents) ; toute reprise de `v_liste_documents` ou `v_liste_ordres` qui ajoute des colonnes
  doit rappeler `SELECT document_zone_vue_liste(NULL)`.

- [ ] Fiches et lignes de documents (plan fiches-lignes-documents, lots 1 à 13 faits le 21/11/2026) : restes.
  - [ ] Exécuter `e2e/fiches-lignes-documents.spec.ts` sur un poste avec compte administrateur (écrit sans exécution, sélecteurs à ajuster : création d'une
    tranche par la colonne Type, choix des colonnes de la liste des devis, code d'élément de la démo pour l'écart de PA).
  - [ ] Taille des styles de lignes non appliquée dans les éditions ; couleurs du thème (`--nom`) non résolues côté serveur dans les PDF (omises).
  - [x] Colonnes `x_` de `v_liste_ordres` et des listes des fiches : faites le 13/12/2026 (db/1.8, fiche 1.2).
  - [ ] Titre court d'un onglet saisi au paramétrage des champs supplémentaires (décision Q1 c) : sans support aujourd'hui.
  - [ ] `db/CLAUDE.md` cite `267_devis_relance.sql` comme dernière définition de `v_liste_documents` : c'est `287_liste_derniere_relance.sql` (puis `v_liste_documents_zones`, db/1.4) ; à corriger par un humain.

- [ ] Métrés de tranche et du document (plan metres-tranches-document, lots 1 à 8 faits le 23/11/2026) : restes.
  - [ ] Exécuter `e2e/metres-tranches-document.spec.ts` sur un poste (écrit sans exécution : sélecteurs du panneau Métré, déplacement de la ligne sous la tranche par Ctrl+flèches).
  - [ ] Reprise MDE (Q17) : lancer sur une base réelle `SELECT TYPELIG, COUNT(*), SUM(CASE WHEN CLEMETRE IS NOT NULL THEN 1 END), SUM(CASE WHEN QUANTITE NOT IN (0, 1) THEN 1 END) FROM PMEDOCDEVCLILIG GROUP BY TYPELIG` (et les autres tables `…LIG`) pour confirmer que la quantité d'une tranche T multiplie ses lignes dans MDE ; rejouer `RepriseBaseTests` (MSSQL) avec les nouvelles assertions du métré du document.
  - [ ] Écrans non vérifiés en navigateur : colonne Qté et PU d'une tranche, plan « × n », bouton « Métré » du document, conversion des définitions `$` à la création d'un métré de tranche.

- [ ] Mode hors ligne : appel de la bibliothèque (F3) limité aux recherches déjà faites en ligne (réponses gardées par le
  service worker) ; à étudier : copie locale des éléments consultés ou d'une bibliothèque choisie pour la recherche hors
  ligne. Écrans hors document (fiches, pointage…) : consultation seulement.

- [ ] Écrans encore construits avec des `<select>` (affichés en combos par `activerCombos` du socle) : les réécrire
  directement avec `creerCombo` au fil des évolutions (concepteur et menu de filtre des listes, onglets de la
  bibliothèque, panneaux du document, annuaire, graphe…). Séparateurs à proportion (onglet Analyse, arbres de la
  bibliothèque) : restés propres (part en % et non largeur).
