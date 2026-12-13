# Compléments des outils MCP du cœur BTP : plan par lots

> Source : [ANALYSE-MCP-COMPLEMENTS.md](../ANALYSE-MCP-COMPLEMENTS.md) ; questions et décisions du 04/12/2026 :
> [mcp-complements-questions.md](mcp-complements-questions.md). Référence : [MCP.md](../../modules/MCP.md), plan d'origine [mcp.md](mcp.md).
>
> Principes repris : un agent n'écrit que des brouillons ; validation, envoi et création de référentiel par la file des
> propositions ; garde-fous (COUTS, TIERS…) et plafond de la délégation ; recalcul serveur ; origine AGENT dans l'historique.
> Toute route d'écriture appelée par un nouvel outil entre dans `PlafondMcp.RoutesEcriture` (liste blanche).

## Décisions retenues (rappel)

| Q | Décision |
|---|---|
| Q1 | (a) Tout le périmètre, chaîne aval comprise (situations, factures, avoirs : brouillons ou propositions, jamais de validation directe ; une facture ne valide jamais une commande d'office). Chaîne aval en dernier, sous-questions `OUVERT` ci-dessous. |
| Q2 | (b) Un outil par opération ; `modifier_lignes` garde ses opérations actuelles, aucune nouvelle valeur de `op`. |
| Q3 | (b) Deux appels ; chaque outil d'ajout rend le `lig_id` créé. |
| Q4 | (b) PV fixé ; déboursé (PA, coefficients) facultatif, refusé sous COUTS. |
| Q5 | Unité du référentiel (refus sinon), **nature obligatoire**, TVA par `TauxParDefaut` sauf taux donné. |
| Q6 | (c) TVA désignée par valeur ; taux du type listés dans la réponse de `lire_document`. | **Correctif du 04/12/2026 (recette du lot 19)** : « 20 » désignait trois taux (T20, AL20, IC20) donc `MCP_TVA_AMBIGUE` en pratique ; `tva` accepte aussi le code du taux (`ttv_code`, insensible à la casse) et, pour une valeur partagée, retient le taux unique de catégorie normale `N` (ou le seul `ttv_defaut` parmi les normaux) ; `MCP_TVA_AMBIGUE` seulement si l'ambiguïté subsiste.
| Q7 | (a) Titre : libellé, `parent_id` ou `apres_id`, TVA facultative portée par le titre. |
| Q8 | (b) Texte libre, texte de bibliothèque, postes de pied de bibliothèque ; jamais de pied libre. |
| Q9 | (a) Arguments d'entête dans `creer_devis` + outil `modifier_entete` (liste fermée, tiers jamais modifié). |
| Q10 | (a) TVA d'entête appliquée aux nouvelles lignes seulement. |
| Q11 | (b) `modifier_prix` : PV fixé / retour au calculé, et PA + coefficients hors COUTS (refus sous COUTS). |
| Q12 | (b) Colonne `ele_provisoire` (mineure du module Bibliothèque) ; article provisoire validé comme un tiers provisoire ; création par proposition acceptée par un humain. |
| Q13 | (a) `lister_vues` enveloppe `GET /api/listes/vues`, nœud `listes`. |
| Q14 | (a) `supprimer_brouillon` + garde serveur par point d'accroche du module Document (agent limité à ses pièces sans écriture humaine depuis ; sinon proposition). |
| Q15 | (a) `lire_tiers`, `lire_affaire`, `lire_element` ; pièces d'un chantier / affaire / tiers par `rechercher` sur une vue filtrée (argument `filtres` existant). |
| Q16 | (b) Décalage ajouté à la route du module Bibliothèque + signal de troncature. |
| Q17 | (c) Options (marquer / démarquer), choix (retenir / écarter, variante) et lignes de métré. |
| Q18 | (b) Outils distincts par type de pièce pour la commande brouillon. |

## Ordre et dépendances

Modules d'abord (lots 1 à 3), puis cœur (lots 4 à 24). Aucun lot de module ne dépend d'un lot du cœur.

```
1 (Bibliothèque : décalage) ──────────────────────────► 13
2 (Bibliothèque : provisoire) ─► 4 (cœur : article provisoire) ─► 15
3 (Document : accroche suppression) ──────────────────► 11
5 (cœur : socle des outils, TVA) ─► 6, 7, 8, 9, 10, 12, 16, 18
16 ─► 17
6, 7, 8, 9, 10, 12 ─► 19 (recette de l'essai du 01/12)
10, 12, 17 ─► 20 (commande brouillon) ─► 21 ─► 22 ─► 23 ─► 24 (chaîne aval)
14 : sans dépendance
```
Règles communes à tous les lots du cœur :
- Codes d'erreur nouveaux dans `ErreursMcpBtp` (`src/LogiBTP.Domaine/Codes.cs`) et `client/src/app/codes.js`, parité par les tests de codes du cœur ; aucun littéral (remplacer au passage `TypesRefuses = ["POSTE_PIED", "TEXTE"]` par les constantes du module Bibliothèque quand le lot y touche).
- Descriptions d'outils par clé `mcp_btp.outils.<nom>` dans `src/LogiBTP.Api/Btp/McpTextes.json` ; aucun texte en dur.
- Un outil d'écriture = un enregistrement atomique (verrou, lecture, PUT avec la version lue, verrou rendu), comme `ModifierAsync` ; réponse avec le `lig_id` créé ou touché et les avertissements.
- Aucune règle de calcul des moteurs miroirs (`MoteurDocument`, `MoteurDevisBtp`) n'est modifiée par ce chantier : le serveur recalcule. Si un lot en découvre le besoin, il s'arrête et la règle fait l'objet d'un lot dédié (JS + C# + cas de jeu).
- Fin de lot : `dotnet test LogiBTP.slnx` vert, `npm test` vert si un fichier JS est touché, `documentation/modules/MCP.md` et bloc « Module MCP » de `TODO.md` mis à jour, `graphify update .`.

---

## Lot 1 : Bibliothèque, décalage et signal de troncature de la recherche

- Module : `modules/bibliotheque`
- Agent : `lot-dev` ; modèle : `sonnet`
- Fichiers : `modules/bibliotheque/dotnet/LogiBTP.Bibliotheque.Web/Extensions.cs` (route `GET /elements`, l. 56), `modules/bibliotheque/dotnet/LogiBTP.Bibliotheque.Web/ServiceBibliotheque.cs` (`Rechercher`, `Take(50)` l. 740), `modules/bibliotheque/dotnet/LogiBTP.Bibliotheque.Web/Donnees.cs` (`ElementRechercheDto` si enveloppe), `modules/bibliotheque/js/src/fournisseurs.js` (fournisseurs mémoire et HTTP, même contrat), `modules/bibliotheque/dotnet/LogiBTP.Bibliotheque.Tests/BibliothequeTests.cs`, test JS du fournisseur, `documentation/modules/BIBLIOTHEQUE.md`.
- Dépendances : aucune.
- Règles JS / C# : contrat de pagination identique dans le fournisseur mémoire JS et le service C# (paramètre `decalage` facultatif, lecture de 51 pour 50 rendus).
- Tests : sans décalage, résultat inchangé pour les appelants actuels (client, cœur) ; décalage 50 rend la page suivante ; signal levé à 51 résultats, absent à 50.
- Point `OUVERT` (L1) : forme du signal de troncature sans casser les appelants actuels (en-tête de réponse, ou enveloppe `{ elements, tronque }` seulement quand `decalage` est fourni).
- Critère de fin : tests du module verts ; l'éditeur de devis et `rechercher_bibliotheque` actuels inchangés (recherche manuelle d'un élément dans le client).
- Tranché (L1) : enveloppe `{ elements, tronque }` seulement quand `decalage` est fourni ; sans `decalage`, tableau inchangé.
- Statut : `FAIT`

## Lot 2 : Bibliothèque, article provisoire (`ele_provisoire`)

- Module : `modules/bibliotheque`
- Agent : `lot-dev` ; modèle : `opus`
- Fichiers : `modules/bibliotheque/db/1.1_bibliotheque_provisoire.sql` (colonne `ele_provisoire boolean not null default false`, première mineure du module, voir `documentation/MIGRATIONS.md`), `db/installation/scripts.txt` (régénéré par `npm run manifeste`, jamais édité), `modules/bibliotheque/dotnet/LogiBTP.Bibliotheque.Web/Donnees.cs` (entité, DTO), `modules/bibliotheque/dotnet/LogiBTP.Bibliotheque.Web/ServiceBibliotheque.cs` (création provisoire en service, validation qui lève le provisoire), `modules/bibliotheque/dotnet/LogiBTP.Bibliotheque/Codes.cs` et `modules/bibliotheque/js/src/codes.js` (codes nouveaux), `modules/bibliotheque/js/src/fournisseurs.js` (colonne dans le fournisseur mémoire), `modules/bibliotheque/dotnet/LogiBTP.Bibliotheque.Tests/BibliothequeTests.cs`, `documentation/modules/BIBLIOTHEQUE.md`.
- Dépendances : aucune.
- Règles JS / C# : codes `Codes.cs` ↔ `codes.js` (parité par `CodesTests` du module) ; colonne alignée entre entité et fournisseur mémoire.
- Tests : création provisoire (code unique, unité du référentiel) ; validation qui lève `ele_provisoire` ; base montée = base neuve (test d'instantané des mineures) ; manifeste à jour.
- Contrainte : pas de route nouvelle si la validation passe par l'enregistrement existant de l'élément ; si une route est indispensable, elle est déclarée au lot 4 (droits et type d'écriture), lot à enchaîner immédiatement.
- Points `OUVERT` :
  - L2a : un article provisoire est-il proposé par la recherche de bibliothèque (éditeur, `rechercher_bibliotheque`), et marqué ?
  - L2b : la validation d'une pièce contenant un article provisoire est-elle bloquée, avertie ou libre ?
  - L2c : validation par fusion avec un article existant (report des lignes, comme `fusionnerTiers`) ou seulement levée du provisoire ?
  - L2d : famille obligatoire à la création, ou choisie à la validation ?
- Critère de fin : tests du module verts, `npm run manifeste` sans écart, script appliqué sur la base de développement.
- Tranché (04/12/2026) : L2a à L2d, voir « Décisions du 04/12/2026 » ; routes ajoutées `POST /elements/provisoire`, `POST /elements/{id}/validation`, `POST /elements/{id}/fusion` (à déclarer au lot 4 : droits et type d'écriture).
- Statut : `FAIT`

## Lot 3 : Document, point d'accroche avant suppression

- Module : `modules/document`
- Agent : `lot-dev` ; modèle : `sonnet`
- Fichiers : `modules/document/dotnet/LogiBTP.Documents.Web/SpecialisationDocument.cs` (méthode virtuelle de contrôle avant suppression, par défaut sans effet, sur le modèle d'`ApresHistoriqueAsync`), `modules/document/dotnet/LogiBTP.Documents.Web/DocumentService.cs` (appel dans la suppression, avant les contrôles d'écriture), `modules/document/dotnet/LogiBTP.Documents.Web/Extensions.cs` (route `DELETE /documents/{id}` l. 140, inchangée sauf besoin), tests du module `LogiBTP.Documents.Tests`, `documentation/modules/DOCUMENT.md`.
- Dépendances : aucune.
- Règles JS / C# : aucune (serveur seul) ; le module ignore l'origine AGENT.
- Tests : accroche par défaut sans effet (suppressions existantes inchangées) ; accroche qui refuse → 403/409 sans suppression ni historique.
- Critère de fin : tests du module verts ; suppression d'un brouillon depuis le client inchangée.
- Statut : `FAIT`

## Lot 4 : Cœur, article provisoire dans l'application

- Cœur : `client/`, `src/`
- Agent : `lot-dev` ; modèle : `sonnet`
- Fichiers : `client/src/app/bibliotheque/bibliotheque.js` (pastille provisoire, action de validation), `client/src/app/bibliotheque/appel.js`, textes de l'interface (module Personnalisation, clés `texte()`), `src/LogiBTP.Api/Btp/SpecialisationDroitsBtp.cs` et `src/LogiBTP.Api/Btp/EcrituresBtp.cs` (seulement si le lot 2 a ajouté une route), test client de la bibliothèque, `documentation/modules/BIBLIOTHEQUE.md` (partie cœur).
- Dépendances : 2.
- Règles JS / C# : aucune.
- Tests : affichage et validation d'un article provisoire (test client) ; `SpecialisationDroitsBtp` sans route orpheline.
- Critère de fin : `npm test` et `dotnet test LogiBTP.slnx` verts ; démarrage de l'API en développement sans exception `VerifierRoutesEcriture`.
- Statut : `FAIT`

## Lot 5 : Cœur MCP, socle des outils d'une opération et TVA par valeur

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `opus`
- Fichiers : `src/LogiBTP.Api/Btp/McpDocumentsBtp.cs` (extraction d'un enregistrement d'une opération rendant le `lig_id`, à partir de `ModifierAsync`), `src/LogiBTP.Api/Btp/OperationsLignesBtp.cs` (résolution d'un taux par valeur dans les taux du type, refus si absent ou ambigu ; `TauxParDefaut` l. 158 inchangé), `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs` (`lire_document` : liste des taux de TVA du type), `src/LogiBTP.Domaine/Codes.cs` + `client/src/app/codes.js` (codes TVA inconnue / ambiguë), `src/LogiBTP.Api/Btp/McpTextes.json`, `tests/LogiBTP.Calcul.Tests/McpDocumentsBtpTests.cs`.
- Dépendances : aucune.
- Règles JS / C# : parité des codes seulement.
- Tests : `20`, `10`, `5.5` résolus ; valeur absente refusée ; valeur ambiguë refusée ; `lire_document` liste les taux ; `modifier_lignes` existant inchangé (tests actuels verts).
- Critère de fin : tests verts ; aucune nouvelle valeur de `op` dans `modifier_lignes`.
- Statut : `FAIT`

## Lot 6 : Cœur MCP, `ajouter_ligne_libre`

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `opus`
- Fichiers : `src/LogiBTP.Api/Btp/OperationsLignesBtp.cs` (ligne ELEMENT sans `lig_art_id`, `lig_pv_fixe` vrai, `lig_pv`), `src/LogiBTP.Api/Btp/McpDocumentsBtp.cs`, `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs` (catalogue, schéma, nœud `documents/V/V_DEVIS`, classe BROUILLON), `src/LogiBTP.Domaine/Codes.cs` + `client/src/app/codes.js`, `src/LogiBTP.Api/Btp/McpTextes.json`, `tests/LogiBTP.Calcul.Tests/McpDocumentsBtpTests.cs`.
- Dépendances : 5.
- Règles : désignation encodée comme aujourd'hui (`HtmlEncode`) ; unité du référentiel des unités, refus sinon ; nature obligatoire ; TVA par valeur (lot 5) sinon `TauxParDefaut` ; PV fixé obligatoire ; PA et coefficients facultatifs, refusés sous COUTS (refus explicite, jamais masqué) ; `parent_id` ou `apres_id` ; réponse avec `lig_id`.
- Tests : ligne libre posée sous un titre et rendue avec son `lig_id` ; unité inconnue refusée ; nature absente refusée ; PA sous COUTS refusé ; PA hors COUTS accepté et recalculé ; total recalculé par le serveur.
- Critère de fin : tests verts ; une ligne libre posée par l'outil s'ouvre et se recalcule dans l'éditeur sans écart.
- Statut : `FAIT`

## Lot 7 : Cœur MCP, `ajouter_titre`

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `sonnet`
- Fichiers : `src/LogiBTP.Api/Btp/OperationsLignesBtp.cs` (titre : libellé, `parent_id` pour un sous-titre ou `apres_id`, TVA facultative par valeur), `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs`, `src/LogiBTP.Api/Btp/McpTextes.json`, `src/LogiBTP.Domaine/Codes.cs` + `client/src/app/codes.js` si code nouveau, `tests/LogiBTP.Calcul.Tests/McpDocumentsBtpTests.cs`.
- Dépendances : 5.
- Règles : `TauxParDefaut` lit déjà le taux du titre le plus proche ; aucune quantité de tranche.
- Tests : titre racine, sous-titre, titre après une ligne ; titre avec TVA puis ligne libre qui l'hérite (avec le lot 6, sinon élément de bibliothèque) ; `parent_id` non titre refusé.
- Critère de fin : tests verts ; `lig_id` du titre rendu et réutilisable comme `parent_id`.
- Statut : `FAIT`

## Lot 8 : Cœur MCP, `ajouter_texte` (libre et de bibliothèque)

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `sonnet`
- Fichiers : `src/LogiBTP.Api/Btp/OperationsLignesBtp.cs` (`TypesRefuses` l. 51 : retrait de TEXTE pour cet outil seulement, constantes de codes), `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs`, `src/LogiBTP.Api/Btp/McpTextes.json`, `tests/LogiBTP.Calcul.Tests/McpDocumentsBtpTests.cs`.
- Dépendances : 5.
- Règles : texte libre encodé (`HtmlEncode`) ; texte de bibliothèque par `element_id` de type TEXTE ; `ajouter` de `modifier_lignes` continue de refuser TEXTE.
- Tests : texte libre, texte de bibliothèque, élément non TEXTE refusé, `modifier_lignes` refuse toujours TEXTE.
- Critère de fin : tests verts.
- Statut : `FAIT`

## Lot 9 : Cœur MCP, `ajouter_pied` (postes de pied de bibliothèque)

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `opus`
- Fichiers : `src/LogiBTP.Api/Btp/OperationsLignesBtp.cs` (POSTE_PIED pour cet outil, base `lig_pied_base_id`, position par `Placer` l. 193), `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs`, `src/LogiBTP.Api/Btp/McpTextes.json`, `src/LogiBTP.Domaine/Codes.cs` + `client/src/app/codes.js`, `tests/LogiBTP.Calcul.Tests/McpDocumentsBtpTests.cs`.
- Dépendances : 5.
- Règles : élément POSTE_PIED de bibliothèque seulement (jamais de pied libre) ; placé en pied du document ou d'une tranche ; valeur facultative ; garde-fou COUTS si le pied porte sur le déboursé.
- Tests : remise, prorata, retenue de garantie posées en pied du document et d'un titre ; pied libre impossible (schéma) ; élément non POSTE_PIED refusé ; totaux recalculés.
- Point résolu (L9, valeur modifiable par l'agent) : la valeur d'un pied (taux, montant) est-elle modifiable par l'agent, ou toujours celle de la bibliothèque ?
- Critère de fin : tests verts ; pied posé par l'outil identique à un pied posé dans l'éditeur (mêmes totaux).
- Statut : `FAIT`

## Lot 10 : Cœur MCP, `modifier_prix`

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `opus`
- Fichiers : `src/LogiBTP.Api/Btp/OperationsLignesBtp.cs`, `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs`, `src/LogiBTP.Api/Btp/McpTextes.json`, `src/LogiBTP.Domaine/Codes.cs` + `client/src/app/codes.js`, `tests/LogiBTP.Calcul.Tests/McpDocumentsBtpTests.cs`.
- Dépendances : 5.
- Règles : PV fixé (`lig_pv_fixe` vrai) sur ligne ou ouvrage, retour au calculé (`fixe: false`) ; PA et coefficients modifiables hors COUTS, refusés sous COUTS.
- Tests : PV fixé puis retour au calculé ; PA sous COUTS refusé ; coefficients hors COUTS recalculés ; ligne titre ou texte refusée.
- Critère de fin : tests verts.
- Statut : `FAIT`

## Lot 11 : Cœur MCP, `supprimer_brouillon` et garde serveur

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `opus`
- Fichiers : `src/LogiBTP.Api/Btp/SpecialisationBtp.cs` (surcharge de l'accroche du lot 3 : appel par un agent → pièce créée par un agent sans écriture humaine depuis, règle de la pastille), `src/LogiBTP.Api/Btp/McpDocumentsBtp.cs`, `src/LogiBTP.Api/Btp/McpPropositionsBtp.cs` (proposition de suppression pour les autres brouillons, exécuteur), `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs` (outil BROUILLON, route `DELETE /api/documents/{id}` en liste blanche), `src/LogiBTP.Domaine/Codes.cs` + `client/src/app/codes.js`, `src/LogiBTP.Api/Btp/McpTextes.json`, `tests/LogiBTP.Calcul.Tests/McpDocumentsBtpTests.cs`, `tests/LogiBTP.Calcul.Tests/McpPropositionsBtpTests.cs`.
- Dépendances : 3.
- Règles : l'agent supprime seulement ses brouillons non retouchés par un humain ; sinon l'outil dépose une proposition ; appel direct de la route par l'agent hors outil soumis à la même garde ; refus `DOCUMENT_LIE` inchangé.
- Tests : brouillon de l'agent supprimé ; brouillon retouché par un humain → proposition ; brouillon humain → proposition ; appel direct `DELETE` par l'agent sur une pièce humaine refusé ; suppression humaine inchangée.
- Critère de fin : tests verts.
- Statut : `FAIT`

## Lot 12 : Cœur MCP, entête (`creer_devis` + `modifier_entete`)

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `sonnet`
- Fichiers : `src/LogiBTP.Api/Btp/McpDocumentsBtp.cs` (`CreerDevisAsync` l. 92, nouvel outil d'entête), `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs`, `src/LogiBTP.Api/Btp/McpTextes.json`, `src/LogiBTP.Domaine/Codes.cs` + `client/src/app/codes.js`, `tests/LogiBTP.Calcul.Tests/McpDocumentsBtpTests.cs`.
- Dépendances : 5.
- Règles : liste fermée (chantier, affaire, marché, validité, TVA par défaut par valeur, textes d'introduction et de fin, références client) ; tiers jamais modifié (`TIERS_FIGE`) ; statut, numéro, indice contrôlés inchangés ; TVA d'entête pour les nouvelles lignes seulement ; cohérence chantier / affaire / marché laissée aux contrôles existants.
- Tests : création avec entête complète ; modification de chaque champ ; champ hors liste refusé ; tiers refusé ; changement de TVA sans effet sur les lignes posées, effet sur la ligne suivante.
- Critère de fin : tests verts.
- Statut : `FAIT`

## Lot 13 : Cœur MCP, `lister_vues` et curseur de `rechercher_bibliotheque`

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `sonnet`
- Fichiers : `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs` (`lister_vues` en LECTURE sur `GET /api/listes/vues`, nœud `listes`, filtre par contexte ; `SchemaBibliotheque` l. 45 avec décalage, signal `tronque`), `src/LogiBTP.Api/Btp/McpTextes.json`, `tests/LogiBTP.Calcul.Tests/McpBtpTests.cs`.
- Dépendances : 1.
- Règles : vues visibles du délégant seulement ; contrat de suite aligné sur `rechercher`.
- Tests : vues filtrées par type ; vue d'un autre utilisateur non partagée absente ; deux pages de bibliothèque et signal de troncature.
- Critère de fin : tests verts.
- Statut : `FAIT`

## Lot 14 : Cœur MCP, lectures de fiches (`lire_tiers`, `lire_affaire`, `lire_element`)

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `sonnet`
- Fichiers : `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs` (nœuds exacts par type, clés sensibles TIERS / RGPD, adresses par `AdressesApp.UrlFiche`), `src/LogiBTP.Api/Btp/ElementsBibliotheque.cs` (composition d'un ouvrage, prix retirés sous COUTS), `src/LogiBTP.Api/Btp/McpTextes.json`, `tests/LogiBTP.Calcul.Tests/McpBtpTests.cs`, `documentation/modules/MCP.md` (pièces d'un chantier / affaire / tiers par `rechercher` + `filtres`).
- Dépendances : aucune.
- Tests : tiers sous TIERS / RGPD masqué ; affaire avec chargé d'affaires (`aff_responsable_ind_id`) ; ouvrage avec composition, déboursé retiré sous COUTS ; nœud refusé → 403.
- Critère de fin : tests verts.
- Statut : `FAIT`

## Lot 15 : Cœur MCP, `proposer_article` et exécuteur `creer_article_provisoire`

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `sonnet`
- Fichiers : `src/LogiBTP.Api/Btp/McpPropositionsBtp.cs` (sur le modèle de `ProposerTiersAsync` / `CreerTiersAsync`, articles proches en avertissement, `Executeurs` l. 441), `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs`, `src/LogiBTP.Api/Btp/McpTextes.json`, `src/LogiBTP.Domaine/Codes.cs` + `client/src/app/codes.js`, `tests/LogiBTP.Calcul.Tests/McpPropositionsBtpTests.cs`.
- Dépendances : 2, 4.
- Règles : proposition au nœud `bibliotheque`, droit CREER ; l'humain corrige le contenu avant d'accepter ; l'exécuteur crée l'article `ele_provisoire` ; pas de rattachement automatique d'une ligne libre à l'article créé.
- Tests : proposition déposée avec avertissements de proches ; acceptation → article provisoire ; refus de l'humain sans effet ; code en double refusé.
- Critère de fin : tests verts.
- Statut : `FAIT`

## Lot 16 : Cœur MCP, options (`marquer_option`, `demarquer_option`)

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `sonnet`
- Fichiers : `src/LogiBTP.Api/Btp/OperationsLignesBtp.cs`, `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs`, `src/LogiBTP.Api/Btp/McpTextes.json`, `src/LogiBTP.Domaine/Codes.cs` + `client/src/app/codes.js`, `tests/LogiBTP.Calcul.Tests/McpDocumentsBtpTests.cs`.
- Dépendances : 5.
- Tests : ligne et titre marqués / démarqués ; totaux hors options recalculés ; ligne de texte refusée.
- Critère de fin : tests verts.
- Statut : `FAIT`

## Lot 17 : Cœur MCP, choix d'options et de variantes (`retenir_option`, `ecarter_option`, `choisir_variante`)

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `opus`
- Fichiers : `src/LogiBTP.Api/Btp/OperationsLignesBtp.cs`, `src/LogiBTP.Api/Btp/McpDocumentsBtp.cs` (`TransformerAsync` l. 269 : message `OPTION_NON_TRAITEE` qui renvoie vers ces outils), `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs`, `src/LogiBTP.Api/Btp/McpTextes.json`, `tests/LogiBTP.Calcul.Tests/McpDocumentsBtpTests.cs`.
- Dépendances : 5, 16.
- Tests : option retenue puis écartée ; une seule variante d'un groupe retenue ; `transformer` refusé avant choix, accepté après.
- Critère de fin : tests verts.
- Statut : `FAIT`

## Lot 18 : Cœur MCP, lignes de métré

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `opus`
- Fichiers : `src/LogiBTP.Api/Btp/OperationsLignesBtp.cs` ou fichier dédié `McpMetreBtp.cs`, `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs`, `src/LogiBTP.Api/Btp/McpTextes.json`, `src/LogiBTP.Domaine/Codes.cs` + `client/src/app/codes.js`, `tests/LogiBTP.Calcul.Tests/McpDocumentsBtpTests.cs`.
- Dépendances : 5.
- Règles : quantité de la ligne recalculée par le serveur depuis le métré (module `metre`, moteurs JS / C# inchangés).
- Points `OUVERT` :
  - L18a : l'agent saisit-il des formules et variables (script du module Métré) ou seulement des lignes de dimensions (désignation, nombre, longueur, largeur, hauteur) ?
  - L18b : outils retenus (ajouter, modifier, supprimer une ligne de métré) et lecture du métré dans `lire_document` ?
- Critère de fin : tests verts ; quantité issue du métré identique à celle de l'éditeur.
- Décision : L18 révisé option A (script ; section « Décisions du 04/12/2026 (soir) »). Outils `poser_metre`, `retirer_metre` et `_commande` ; `lire_document` rendait déjà `metres` (`mtr_script`, `mtr_resultat`).
- Statut : `FAIT`

## Lot 19 : Cœur MCP, recette de l'essai du 01/12

- Cœur : `tests/`
- Agent : `lot-dev` ; modèle : `sonnet`
- Fichiers : `tests/LogiBTP.Calcul.Tests/McpRecettesBtpTests.cs`, `documentation/modules/MCP.md`.
- Dépendances : 6, 7, 8, 9, 10, 12.
- Tests : devis « Fabrication et pose » pour le client « Claude » : entête, titres « Service technique » et « Habitation », 100 ml de bordure, 250 m² de surfaçage, 15 ml de garde-corps technique, 5 pare-vues (lignes libres ou de bibliothèque), texte, pied ; totaux contrôlés ; historique d'origine AGENT.
- Critère de fin : recette verte ; `dotnet test LogiBTP.slnx` vert.
- Statut : `FAIT`

## Lot 20 : Cœur MCP, commande brouillon (outils distincts)

- Cœur : `src/LogiBTP.Api/Btp`
- Agent : `lot-dev` ; modèle : `opus`
- Fichiers : `src/LogiBTP.Api/Btp/McpDocumentsBtp.cs`, `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs` (nœud exact `documents/V/V_COMMANDE`, droit MODIFIER), `src/LogiBTP.Api/Btp/McpTextes.json`, `tests/LogiBTP.Calcul.Tests/McpDocumentsBtpTests.cs`.
- Dépendances : 10, 12, 17.
- Règles : un outil par type de pièce ; aucune validation ; garde-fous identiques à ceux du devis.
- Point `OUVERT` (L20) : liste des outils déclinés pour la commande (lignes, prix, entête, choix d'options…) et convention de nommage (`<outil>_commande` ou autre).
- Critère de fin : tests verts ; outils du devis refusés sur une commande et réciproquement.
- Statut : `FAIT` (outils `modifier_lignes`, `ajouter_ligne_libre`, `ajouter_titre`, `ajouter_texte`, `ajouter_pied`, `modifier_prix`, `modifier_entete` suffixés `_commande` ; ni options ni variantes ; `supprimer_brouillon` inchangé)

## Lots 21 à 24 : chaîne aval (situations, factures, avoirs)

Décision : brouillons ou propositions seulement, jamais de validation directe par l'agent ; une facture ne valide jamais une commande d'office. Ces lots restent à préciser : leurs fichiers et tests seront arrêtés après réponse aux points ci-dessous.

Points `OUVERT` de la chaîne aval :
- A1 : situation brouillon : depuis quelle pièce (commande validée, marché) ; avancement saisi en pourcentage par ligne, en quantité cumulée, ou les deux ?
- A2 : retenues et pieds de situation (retenue de garantie, prorata, révision) : repris de la commande ou saisis par l'agent ?
- A3 : facture brouillon : depuis une commande validée seulement (refus si la commande est un brouillon), depuis une situation, et facture directe sans origine permise ?
- A4 : avoir brouillon : depuis une facture validée seulement ; total ou partiel ; motif obligatoire ?
- A5 : propositions : `proposer_validation` étendu aux nœuds situation, facture, avoir, ou outil distinct par type (cohérent avec Q18) ?
- A6 : garde-fou dédié à la facturation (nouveau code de garde-fou) et plafond de délégation en montant ?
- A7 : modification d'un brouillon de situation, facture ou avoir : quels outils d'une opération sont déclinés ?
- A8 : facture électronique : un brouillon déposé par l'agent est-il exclu de toute transmission jusqu'à validation humaine (à confirmer, aucun envoi direct) ?

Découpe prévue (un lot par type de pièce, cœur seul) :

| Lot | Titre | Dépendances | Statut |
|---|---|---|---|
| 21 | Cœur MCP, situation brouillon | 20 | `FAIT` (04/12/2026) |
| 22 | Cœur MCP, facture brouillon | 20, 21 | `FAIT` (05/12/2026) |
| 23 | Cœur MCP, avoir brouillon | 22 | `FAIT` (05/12/2026) |
| 24 | Cœur MCP, propositions de validation de la chaîne aval | 21, 22, 23 | `FAIT` (05/12/2026 : garde-fou `FACTURATION` ; `proposer_validation` étendu aux trois types, refusé sous FACTURATION) |

Chacun : agent `lot-dev`, modèle `opus`, fichiers pressentis `src/LogiBTP.Api/Btp/McpDocumentsBtp.cs`, `McpPropositionsBtp.cs`, `SpecialisationMcpBtp.cs`, `McpTextes.json`, `src/LogiBTP.Domaine/Codes.cs` + `client/src/app/codes.js`, tests `McpDocumentsBtpTests.cs` / `McpPropositionsBtpTests.cs` ; critère de fin commun : aucune route de validation en liste blanche (`PlafondMcp.RoutesEcriture`), test qui le vérifie, tests verts.

## Points ouverts (récapitulatif)

L1 (forme du signal de troncature), L2a à L2d (article provisoire : recherche, validation de pièce, fusion, famille), L9 (valeur d'un pied), L18a, L18b (métré), L20 (outils de la commande), A1 à A8 (chaîne aval).

## Décisions du 04/12/2026 sur les points ouverts

- L2a à L2d : article provisoire visible dans la recherche de bibliothèque ; validation d'une pièce qui en contient un
  avertie, non bloquée ; validation par levée du provisoire ou fusion avec un article existant ; famille choisie à la
  validation.
- L9 : la valeur d'un poste de pied (taux de remise, prorata, retenue) est modifiable par l'agent.
- L18a, L18b : métré limité aux lignes de dimensions (sans formules ni variables), lu dans `lire_document`.
- L20 : mêmes outils que le devis pour la commande brouillon, suffixés `_commande`.
- L1 : tranché en cours de lot (sans casser les appelants actuels).
- A1 à A8 : à trancher avant les lots 21 à 24.
- Exécution : lots enchaînés sans validation intermédiaire, un commit par lot.

## Décisions du 04/12/2026 (soir) : métré et chaîne aval

- L18 (révisé, option A) : le métré est un script (`metre.mtr_script`) ; outil `poser_metre` où l'agent écrit le script,
  évalué par le moteur existant (refus d'un script invalide) ; `lire_document` rend le script et son résultat ; aucun
  changement de schéma ni de moteur.
- A1 : situation brouillon depuis une commande validée ; avancement en pourcentage ou en quantité cumulée par ligne,
  comme l'écran de situation.
- A2 : retenues et pieds de situation repris de la commande, jamais saisis par l'agent.
- A3 : facture brouillon depuis une commande validée ou une situation ; refus si la commande est un brouillon ; pas de
  facture directe sans origine.
- A4 : avoir brouillon depuis une facture validée ; total ou partiel ; motif obligatoire.
- A5 : `proposer_validation` étendu aux situations, factures et avoirs.
- A6 : nouveau garde-fou FACTURATION, actif par défaut, levable par profil ; pas de plafond en montant.
- A7 : outils de modification des brouillons aval : avancement / quantité, désignation, texte ; jamais de prix.
- A8 : un brouillon déposé par l'agent n'est jamais transmis en facture électronique avant validation humaine.

## Note du 05/12/2026 : correctif du lot 24 (A6)

- Constat : un nœud de `NoeudsRetenus` perd toutes ses actions (CONSULTER compris, et il est ajouté aux interdits du plafond) ; FACTURATION bloquait donc aussi la lecture des situations, factures d'avancement et avoirs, alors que A6 ne retire que l'écriture.
- Correction : notion de « nœud retenu en écriture seule » (`NoeudsRetenusEcriture`, `OptionsDelegation.NoeudsEcriture`, `PlafondAgent.InterditsEcriture`, `interditsEcriture` de `EstInterdit` / `estInterdit`, même règle dans `AgentsDroits`) ; FACTURATION l'utilise, les autres garde-fous gardent `NoeudsRetenus`. Cas dans `01_delegation.json` (`noeuds_ecriture`, `interdits_ecriture`, classements, effectifs) et `McpBtpTests`.
