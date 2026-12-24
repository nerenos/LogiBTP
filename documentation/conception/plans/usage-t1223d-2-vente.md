# T1223d, plan 2 : Vente

> Priorité : **BLOQUANT** (S7-1) puis l'argent mal compté ou mal protégé (S10-1, S10-2, S7-2, S7-8, S10-6, U-1).
> Index : [usage-t1223d.md](usage-t1223d.md). Questions : Q3, Q4, Q5 (b sauf PV fixe), Q6, Q10, Q14 (part vente), Q15,
> Q16, Q17, Q20 de [usage-t1223d-questions.md](usage-t1223d-questions.md). Après le plan 1 (droits) de préférence, sans
> dépendance de code.

| Lot | Titre | Module | Dépend de | Statut |
|---|---|---|---|---|
| 1 | Copie d'un document sans origine de lignes (tiers modifiable) | `modules/document` | — | FAIT (24/12/2026) |
| 2 | Retenue non libérée : pointage refusé | `modules/reglement` | — | FAIT (24/12/2026) |
| 3 | Retenue : bouton Libérer, base affichée, échéance de retenue | cœur | 2 | FAIT (24/12/2026) |
| 4 | Acompte déduit dès le brouillon de la facture d'avancement | cœur (serveur, client) | — | FAIT (24/12/2026) |
| 5 | Mode de calcul propre à chaque ouvrage (règle répliquée) | cœur (`calcul` JS + C#, `db`) | — | FAIT (24/12/2026) |
| 6 | Précision du PV unitaire reprise de la bibliothèque | cœur (serveur, `calcul`) | 5 | FAIT (24/12/2026) |
| 7 | Ctrl+S : champ actif validé avant l'enregistrement | cœur (client) | — | FAIT (24/12/2026) |
| 8 | Unité changée, marge négative, mention de l'onglet Analyse | cœur (client) | — | FAIT (24/12/2026) |
| 9 | Avoirs en négatif, échéance « à imputer » (vente et achat) | cœur (`db`, client) | — | FAIT (24/12/2026) |
| 10 | Solde client : onglet de la fiche tiers, reste dû des factures | cœur | 9 | FAIT (24/12/2026) |
| 11 | Avenant au marché ; transformations proposées à tort | cœur | — | FAIT (24/12/2026) |
| 12 | Situations : création par le marché, cumul TTC, libellés, déjà facturé unique | cœur | 11 | FAIT (24/12/2026) |
| 13 | Nouvel indice demandé au gérant ; e2e S10 ; tests de non-régression ; TODO | cœur, e2e, docs | 1 à 12 | FAIT (24/12/2026) |

**Fichiers partagés** (jouer les lots l'un après l'autre) : `client/src/app/pages/document.js` (lots 4, 7, 8, 11, 12,
13) ; `client/personnalisation/fr.json` (lots 3 à 13) ; `src/LogiBTP.Api/Btp/OperationsLignesBtp.cs` (lots 5, 6) ;
`client/src/calcul/moteur-btp.js` et `src/LogiBTP.Calcul/MoteurDevisBtp.cs` (lots 5, 6).

**Règles répliquées** : lot 5 (mode par ouvrage) et lot 6 si la précision change un calcul du moteur ; cas dans
`tests/cas/` (prochain numéro libre après `27_*`), `revue-parite` après chacun. Lot 4 : poste posé par le serveur, comme
la retenue (`PostesMarche`), puis calculé par les deux moteurs sans changement de règle.

**SQL** : lot 5 `db/1.13_mode_calcul_ouvrage_ligne.sql` ; lot 9 rejouable de liste à rejouer si la vue change.

---

## Lot 1 : copie sans origine de lignes (module Document)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `modules/document/dotnet/LogiBTP.Documents.Web/DocumentService.cs` (copie ; `RenumeroterTemporaire`
  `:1288-1300` ; `TIERS_FIGE` `:406-410`), `PersistanceDocument.cs:72`, `modules/document/js/ui/presse-papiers.js:65`
  (collage : même règle), `modules/document/dotnet/LogiBTP.Documents.Tests/`, `modules/document/js/test/`.
- **Contenu** (S7-1, BLOQUANT ; TODO « marge non affichée sur le nouvel indice d'un devis copié ») : à la **copie**,
  `lig_origine_id` reste vide (le lien est porté par `ent_copie_de_id`) ; la transformation garde son origine. Le tiers
  d'une copie change donc librement. Le collage de lignes d'un autre document ne pose pas non plus d'origine, et le
  collage dans un nouveau devis est accepté (« Presse-papiers vide ou non compatible », à reproduire en tête de lot).
- **Critère de fin** : test : copier un devis transformé, changer de client, enregistrer → 200 ; transformer un devis →
  le tiers reste figé (`TIERS_FIGE`) ; `npm test` et `dotnet test modules/document` verts ; ligne du TODO close.

## Lot 2 : retenue non libérée, pointage refusé (module Règlement)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `modules/reglement/dotnet/LogiBTP.Reglements.Web/ServiceReglement.cs` (`ControlerPointages`
  `:333-355` ; échéance et sa nature `:10-15`, `:86`), `modules/reglement/js/src/codes.js` ↔ `Codes.cs`,
  `modules/reglement/dotnet/LogiBTP.Reglements.Tests/` (dont `CodesTests`).
- **Contenu** (Q3 a, S10-2) : une échéance de nature RETENUE sans date d'exigibilité (réserves non levées, retenue non
  libérée) ne se pointe pas : erreur `RETENUE_NON_EXIGIBLE`, message « Retenue de garantie non libérée : levez les
  réserves sur le marché ». La part cautionnée (exigible avec la pièce) reste pointable comme aujourd'hui.
- **Critère de fin** : tests : pointage d'une retenue non datée refusé ; retenue datée ou part cautionnée acceptée ;
  parité des codes ; `dotnet test modules/reglement` vert.

## Lot 3 : retenue, bouton Libérer, base affichée (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `src/LogiBTP.Api/Btp/RetenuesMarche.cs` (`:23-98`), onglet Retenue du marché (client, à repérer depuis
  `RetenuesMarche`), `client/src/app/documents/reglements-document.js` (échéancier : échéance de retenue),
  `src/LogiBTP.Api/Btp/PostesMarche.cs` (libellé du poste), `client/personnalisation/fr.json`, tests du cœur.
- **Contenu** (S10-3, U-5, S10) : bouton « Libérer la retenue » sur l'onglet Retenue (pose « Réserves levées le » et
  date l'échéance, refusé avec le motif tant que la réception a des réserves) ; la date d'une échéance de retenue ne se
  saisit plus dans l'échéancier (lecture seule, infobulle vers le marché) ; la base est écrite partout : poste du pied
  « Retenue de garantie 5 % du TTC », onglet Retenue, fenêtre de validation.
- **Critère de fin** : test : libération refusée avec réserves, acceptée après levée, l'échéance devient pointable (lot
  2) ; capture de l'onglet Retenue.

## Lot 4 : acompte déduit dès le brouillon (cœur)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `src/LogiBTP.Api/Btp/Acomptes.cs` (déduction calculée `:189`, déductions écrites `:293`, lignes du
  pied `:139-141`), `src/LogiBTP.Api/Btp/PostesMarche.cs` (pose à la création et à l'enregistrement),
  `src/LogiBTP.Api/Btp/SpecialisationBtp.cs` (enregistrement et validation), `client/src/app/documents/avertissements.js:60-75`,
  `client/personnalisation/fr.json`, `src/LogiBTP.Api.Tests/`, `e2e/commercial-situations.spec.ts`.
- **Contenu** (Q4 a, S10-1) : la déduction de l'acompte est posée en poste du pied (montant fixe, après TVA) **dès la
  création et à chaque enregistrement** du brouillon d'une facture d'avancement, par le même calcul que la validation,
  qui ne fait plus que la confirmer. Le net à payer, l'échéancier, l'impression et la fenêtre de validation sont donc
  justes en brouillon. Si le poste ne peut pas être posé côté serveur sans écart client/serveur, repli prévu (Q4 b) : la
  fenêtre demande la déduction prévue au serveur et annonce « Net après acompte ».
- **Critère de fin** : test : facture d'avancement d'un marché à acompte de 20 %, net du brouillon = net validé (cas
  S10 : 1 687,77) ; aucun écart client/serveur à l'enregistrement ; e2e situations vert.

## Lot 5 : mode de calcul propre à chaque ouvrage (cœur, règle répliquée)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `db/1.13_mode_calcul_ouvrage_ligne.sql` (nouveau : `ALTER TABLE document_ligne ADD COLUMN
  lig_mode_calcul_ouvrage CHAR(1) NULL CHECK (… IN ('D','V'))`), `db/installation/scripts.txt`,
  `client/src/calcul/colonnes-btp.js`, entité de ligne C# (`src/LogiBTP.Domaine`), `client/src/calcul/moteur-btp.js`
  (`:48`, prix de l'ouvrage `:275-297`, `ventiler` `:337-372`), `src/LogiBTP.Calcul/MoteurDevisBtp.cs` (`_mode` `:46`,
  `:72`, `:315`, `:376-382`), `src/LogiBTP.Api/Btp/OperationsLignesBtp.cs` (insertion d'un ouvrage `:740-757`),
  `tests/cas/28_mode_ouvrage_ligne.json` (nouveau), `client/src/calcul/CLAUDE.md` (une ligne).
- **Contenu** (Q5 b, sauf PV fixe ; S7-2) :
  - Mode effectif d'un ouvrage = `lig_mode_calcul_ouvrage` s'il est posé, sinon `ent_mode_calcul_ouvrage` ; le mode B
    reste du document seul (un document en B ignore le mode de ligne).
  - **Exception PV fixe** : un ouvrage à PV fixe garde son PV fixe et sa ventilation suit le mode du document, comme
    aujourd'hui (le mode de ligne ne joue pas).
  - Insertion depuis la bibliothèque : la ligne reçoit le mode de la composition (`mode` du JSON de composition,
    `fiche-element.js:306-307`) ; « Prix bibliothèque » le repose sur une ligne déjà posée.
  - Lignes existantes, ouvrages saisis à la main et reprises : colonne vide, donc rien ne change pour eux.
  - Affichage : le mode de l'ouvrage dans le détail de la ligne (panneau de calcul), modifiable.
- **Cas de test** : document en V avec un ouvrage en D (PV = PR × FG × Bénéf., cas OUV01 : 53,19), un ouvrage sans mode
  (somme des PV), un ouvrage en D à PV fixe (PV fixe gardé, ventilation en V) ; document en B (mode de ligne ignoré).
- **Critère de fin** : `npm test`, `npm run exporter-resultats`, `dotnet test LogiBTP.slnx` verts ; `revue-parite`
  sans écart ; un devis existant recalculé donne les mêmes montants (aucune ligne n'a de mode).

## Lot 6 : précision du PV unitaire reprise de la bibliothèque (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `src/LogiBTP.Api/Btp/OperationsLignesBtp.cs` (insertion), `client/src/app/bibliotheque/donnees.js:79`,
  `client/src/app/fiches/fiche-element.js:33`, `modules/document/js/src/moteur-document.js:529-530` (lecture, pas de
  changement de règle), `client/src/app/analyse-calcul.js` (PV de l'onglet Analyse), `tests/cas/29_precision_pv.json`
  (nouveau).
- **Contenu** (Q6 a, S7-8, arrondi du retest) : à l'insertion d'un article ou d'un ouvrage, `lig_precision_pv` = nombre
  de décimales utiles du PV de la bibliothèque, de 2 à 4 ; les montants restent à `ent_precision_montant`. L'onglet
  Analyse calcule avec la même précision que la grille (fin de l'écart 15,00 / 16,20).
- **Critère de fin** : cas : 250 vis à 0,0648 → montant 16,20 dans la grille et l'analyse ; un article à 12,50 garde 2
  décimales ; parité verte.

## Lot 7 : Ctrl+S, champ actif validé avant l'enregistrement (cœur, client)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/pages/document.js` (`actionDe(e, 'document')` `:334`, raccourcis `:994`),
  `client/src/app/fiches/fiches.js` (même raccourci sur les fiches, à vérifier), `client/test/` (test du raccourci).
- **Contenu** (U-1) : avant d'enregistrer par le raccourci, le champ qui a le focus est validé (fin de saisie : `change`
  déclenché, grille sortie du mode édition), comme le fait le clic sur le bouton.
- **Critère de fin** : test : objet modifié puis Ctrl+S sans quitter le champ → la requête envoie la nouvelle valeur ;
  idem dans une cellule de la grille.

## Lot 8 : unité changée, marge négative, mention de l'Analyse (cœur, client)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/editeur-btp.js` (fenêtre « Convertir le prix ? » `:743-770`),
  `client/src/app/documents/avertissements.js`, `client/src/app/documents/marge-affichee.js`,
  `client/src/app/analyse-calcul.js` (bandeau), `client/personnalisation/fr.json`.
- **Contenu** :
  - M4 : quand la quantité est modifiable, le choix par défaut (bouton principal, focus) est « Convertir le prix et la
    quantité » ; 3 m² → 1 pl à 64,50 au lieu de 3 pl à 6,45.
  - Q17 (S10-8, S11) : point à vérifier « marge nette négative » (ou nulle) dans la fenêtre de validation d'une vente,
    réservé à VALIDER (Q18 c de T1222a).
  - M9 : mention « hors remises et postes du pied » en tête de l'onglet Analyse (règle du lot 12 de T1223a gardée).
- **Critère de fin** : `npm test` vert ; captures de la fenêtre de conversion et de la validation à marge négative.

## Lot 9 : avoirs en négatif, échéance « à imputer » (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : vues de liste des pièces (`db/121_listes_parametrage.sql`, `db/1.4_documents_liste_zones.sql` :
  colonne de montant, à confirmer), liste des pièces d'un chantier (S16-4), `client/src/app/documents/reglements-document.js`,
  `client/personnalisation/fr.json`, tests de liste (`src/LogiBTP.Api.Tests/`).
- **Contenu** (Q15 ; S10-6 vente, S16-4 achat) : un avoir (vente ou achat) s'affiche en négatif dans toutes les listes et
  dans les totaux qui les additionnent (CH-2026-003 : 674,70 et non 699,90) ; son échéance est libellée « à imputer » et
  non « à encaisser ». Cause exacte (signe absent de la vue ou du rendu) relevée en tête de lot.
- **Critère de fin** : test : liste des pièces d'achat d'un chantier avec un avoir, total juste ; rejouable rejoué sur la
  base de test.

## Lot 10 : solde client (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/fiches/fiche-annuaire.js` (nouvel onglet), route de lecture des échéances d'un tiers
  (`modules/reglement`, `FiltreEcheances` existant ; route rattachée au nœud `reglement`), relances (date de la
  prochaine relance : `client/src/app/relances/`), colonne « Reste dû » de la liste des factures, `client/personnalisation/fr.json`.
- **Contenu** (Q16 ; S10-4, M14 de T1223c) : onglet « Solde » de la fiche tiers : dû, échu, retenues non exigibles, par
  pièce, avec le total ; date de la prochaine relance (« Aucune relance due » dit jusqu'à quand) ; colonne « Reste dû »
  dans la liste des factures.
- **Critère de fin** : SCI Les Érables : dû 7 515,14, échu 2 116,00, retenues non exigibles 558,32 (chiffres de l'audit),
  sans calcul à la main ; test de la route.

## Lot 11 : avenant au marché, transformations proposées à tort (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : fiche du marché (onglet Gestion, client), `src/LogiBTP.Api/Btp/AvancementMarche.cs` (récapitulatif),
  `client/src/app/documents/transformation.js` (menu Transformer), `src/LogiBTP.Api/Btp/SpecialisationBtp.cs`
  (contrôle de la commande d'un marché), `client/personnalisation/fr.json`, `e2e/commercial-situations.spec.ts`.
- **Contenu** (Q14, part vente ; S10-10) : bouton « Avenant » sur le marché : commande client créée rattachée au marché
  (`ent_marche_id`, même client, objet « Avenant n° N »), visible dans le récapitulatif et reprise par la situation
  suivante ; « Transformer en situation » n'est plus proposé sur une commande de marché (aujourd'hui proposé puis 422).
- **Critère de fin** : e2e : avenant de 520 HT créé depuis le marché, compté dans le récapitulatif et la situation
  suivante ; le menu de la commande n'offre plus la situation.

## Lot 12 : situations (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : bouton de création de la liste générée (types qui exigent un marché), `client/src/app/pages/document.js`
  (création d'une situation), totaux d'une situation (`modules/document/js/ui/panneaux.js:676-680`, lecture), fiche du
  marché (en-tête et onglet Gestion : déjà facturé / reste), décodage du libellé de titre (S10-7),
  `client/personnalisation/fr.json`.
- **Contenu** (Q20, M13, RT-N2, S10-7, C-N2) :
  - Ventes > Situations > nouveau : ouvre le choix du marché au lieu de créer une situation vide (même chose pour la
    facture d'avancement).
  - Sur une situation : « Cumul TTC » au lieu de « Net à payer », sans échéance.
  - Libellés en entités HTML (« R&#233;novation ») : à rejouer d'abord ; décodés à la création depuis le marché.
  - Une seule valeur de « Déjà facturé / Reste » sur la fiche du marché, l'onglet Gestion et la situation (après la
    remise de pied, règle de T1223c lot 3).
- **Critère de fin** : e2e situations : création depuis le menu des ventes passe par le marché ; les trois écrans
  affichent 18 840,65 / 3 324,82 (cas du retest).

## Lot 13 : nouvel indice demandé, e2e S10, non-régression, TODO (cœur, e2e, docs)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/pages/document.js` (menu d'une pièce validée), `client/src/app/documents/demande-validation.js`
  (demande de dévalidation), `e2e/commercial-chantier-complet.spec.ts` (nouveau), `TODO.md`, `documentation/JOURNAL-LOTS.md`,
  `documentation/modules/CLIENT.md`.
- **Contenu** :
  - Q10 (S7-5) : action « Nouvel indice » visible du profil de saisie sur une pièce validée : sans DEVALIDER, elle crée
    une demande « dévalider pour nouvel indice » (même chaîne que le lot 3 du plan 1) ; avec DEVALIDER, elle dévalide.
  - e2e S10 : devis, commande, marché 5 %, acompte 20 %, trois situations et factures, avoir et indice B, situation
    finale ; montants de l'audit vérifiés au centime.
  - Tests de non-régression de l'audit (S10-1, S10-2, U-1, S7-2, S7-8, S10-6) s'ils ne sont pas déjà posés par les lots.
  - TODO : restes du plan, GENE des scénarios de vente.
- **Critère de fin** : e2e vert en local (`playwright.local.config.ts`) ; TODO à jour.
