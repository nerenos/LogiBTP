# T1223d, plan 3 : Achats et sous-traitance

> Priorité : MAJEUR urgents des achats (S8, S9) et argent mal protégé (sous-traitant non conforme payé).
> Index : [usage-t1223d.md](usage-t1223d.md). Questions : Q7 a, Q11, Q12, Q13, Q14 (part sous-traitance) de
> [usage-t1223d-questions.md](usage-t1223d-questions.md). L'avoir fournisseur en négatif (S16-4) est fait par le lot 9 du
> plan 2.

| Lot | Titre | Module | Dépend de | Statut |
|---|---|---|---|---|
| 1 | Point d'accroche « paiement bloqué pour le tiers », forçable | `modules/reglement` | — | FAIT (25/12/2026) |
| 2 | Sous-traitant non conforme : paiement bloqué, avertissements, pastille | cœur (serveur, client) | 1 | FAIT (25/12/2026) |
| 3 | Fenêtre de validation des achats : fournisseur, TTC, chantier | cœur (client) | — | FAIT (25/12/2026) |
| 4 | Solde d'une ligne (date, motif, auteur) | `modules/document` | — | FAIT (25/12/2026) |
| 5 | Solder une ligne ou clore une commande fournisseur | cœur | 4 | FAIT (25/12/2026) |
| 6 | Retour fournisseur → avoir, aux prix de la commande | cœur (`db`, serveur) | — | FAIT (25/12/2026) |
| 7 | Transformer une pièce d'achat non validée : demander la validation ; choix des lignes | cœur (client) | plan 1 lot 3 | FAIT (25/12/2026) |
| 8 | Marché de sous-traitance : pièces d'achat, récapitulatif, DC4, situation précédente | cœur | — | FAIT (25/12/2026) |
| 9 | Réception : lot saisi dans l'unité de la ligne | cœur (serveur, client) | — | FAIT (25/12/2026) |
| 10 | e2e S8 achats, TODO | e2e, docs | 1 à 9 | FAIT (25/12/2026) |

**Fichiers partagés** : `client/src/app/pages/document.js` (lots 3, 5, 7) ; `client/personnalisation/fr.json` (lots 2,
3, 5 à 9) ; `src/LogiBTP.Api/Btp/SpecialisationBtp.cs` (lots 2, 5, 6).

**Règles répliquées** : la conformité est déjà répliquée (`ReglesConformite.cs` ↔ `conformite.js`, jeu
`modules/sous-traitance/tests/cas/01_conformite.json`) et ne change pas ; le lot 2 ne fait que lire ses `Bloquants`.
Aucune autre.

**SQL** : lot 1 `modules/reglement/db/1.1_reglement_force.sql` (motif, compte et date du forçage) ; lot 4
`modules/document/db/1.4_solde_ligne.sql` (statut Soldée seulement : la date, le motif et l'auteur étaient déjà dans
`document_ligne_solde`) ; lot 6 une mineure du cœur si la transformation A_RETOUR →
avoir fournisseur n'est pas déclarée (`db/110_reference.sql`, `db/169_transformations_ventes.sql` pour la forme).

---

## Lot 1 : point d'accroche « paiement bloqué » (module Règlement)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `modules/reglement/dotnet/LogiBTP.Reglements.Web/SpecialisationReglement.cs` (nouvelle méthode
  virtuelle, défaut : aucun blocage), `ServiceReglement.cs` (enregistrement d'un règlement et `ControlerPointages`
  `:333-355`), `modules/reglement/js/src/codes.js` ↔ `Codes.cs`, `modules/reglement/dotnet/LogiBTP.Reglements.Tests/`.
- **Contenu** (Q7 a) : `PaiementBloqueAsync(tiers)` rend la liste des motifs de blocage d'un tiers ; un règlement
  fournisseur d'un tiers bloqué est refusé (`PAIEMENT_BLOQUE`, motifs dans le message), sauf avec FORCER et un motif
  saisi, tracé avec le règlement (qui, quand, motif). Le module ne sait rien de la sous-traitance.
- **Critère de fin** : tests avec une spécialisation de test : refus sans FORCER, acceptation tracée avec FORCER ; parité
  des codes ; `dotnet test modules/reglement` vert.

## Lot 2 : sous-traitant non conforme (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : spécialisation du règlement du cœur (`src/LogiBTP.Api/Btp/`, à repérer), `src/LogiBTP.Api/Btp/SousTraitanceBtp.cs`
  (conformité d'un tiers, `ReglesConformite.Calculer` et `Bloquants`), `src/LogiBTP.Api/Btp/SpecialisationBtp.cs`
  (avertissements de validation), `client/src/app/sous-traitance/` (pastille du marché), règlements fournisseurs (client),
  `client/personnalisation/fr.json`, `src/LogiBTP.Api.Tests/`.
- **Contenu** (Q7 a, S9-1) : le cœur branche `PaiementBloqueAsync` sur les pièces en défaut dont `spt_bloquant` contient
  PAIEMENT (Kbis, URSSAF dans le paramétrage livré) ; avertissement non bloquant à la validation d'un appel d'offres,
  d'une commande et d'une situation ou facture de sous-traitance (« Sous-traitant non conforme : Kbis, URSSAF… ») ;
  pastille ⚠ avec le nombre de pièces en défaut sur le marché de sous-traitance (aujourd'hui ⚠ 0) ; « Enregistrer le
  règlement » d'un sous-traitant bloqué affiche le motif avant la saisie.
- **Critère de fin** : test : Martin Plomberie (Kbis manquant) → règlement refusé, forcé par l'administrateur avec
  motif ; validation de FST avec l'avertissement ; capture du marché de sous-traitance.

## Lot 3 : fenêtre de validation des achats (cœur, client)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/pages/document.js:1470-1477`, `client/src/app/documents/avertissements.js`
  (`resumeValidationAchat` `:41-49`), `client/personnalisation/fr.json`, `client/test/avertissements.test.js`.
- **Contenu** (S8-1, gênes S8) : le fournisseur est lu dans l'intervenant de `ent_tiers_id` comparé en nombre, à défaut
  dans l'intervenant de la fonction du tiers du type (Fournisseur, Sous-traitant) ; cause confirmée en tête de lot sur
  DF2026-00028. Le rappel ajoute le TTC et le chantier.
- **Critère de fin** : tests : fournisseur trouvé quand `ent_tiers_id` est une chaîne, quand il est vide et que
  l'annuaire porte le fournisseur ; demande de prix, commande, retour et facture affichent le fournisseur.

## Lot 4 : solde d'une ligne (module Document)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `modules/document/db/1.4_solde_ligne.sql` (nouveau : date, motif, auteur du solde sur la ligne),
  `modules/document/js/src/types.js` (colonnes génériques), entité C# de ligne, reliquat de transformation (calcul du
  reste à transformer : à repérer dans `DocumentService.cs` autour des liens `:1073-1080`), route
  `POST /api/documents/{id}/lignes/{ligne}/solder` (et annuler le solde), `modules/document/dotnet/LogiBTP.Documents.Tests/`.
- **Contenu** (Q11, S8-2) : une ligne d'une pièce **validée** peut être soldée avec un motif, sans dévalidation ni
  nouvel indice ; elle sort du reliquat à transformer ; le solde s'annule tant que rien n'a été transformé après lui.
  Droit : MODIFIER sur le type (un solde ne change pas le montant de la pièce).
- **Critère de fin** : tests : commande de 3 lignes, une soldée → la réception ne propose que 2 lignes ; annulation du
  solde ; `npm test` (alignement des colonnes) et `dotnet test modules/document` verts.

## Lot 5 : solder une ligne ou clore une commande (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/pages/document.js` (menu d'une commande validée), `client/src/app/editeur-btp.js`
  (ligne soldée : style et infobulle), `client/src/app/documents/receptions.js` (reste à recevoir),
  `src/LogiBTP.Api/Btp/SpecialisationDroitsBtp.cs` et `EcrituresBtp.cs` (déclaration de la route),
  `client/personnalisation/fr.json`.
- **Contenu** (Q11) : « Solder la ligne » (menu de la ligne) et « Clore la commande » (solde toutes les lignes non
  reçues) avec motif ; la commande soldée passe « Soldée » ; le point des commandes (S8 : 12 écrans pour 4 commandes)
  montre les lignes soldées.
- **Critère de fin** : e2e achats : CF2026-00108 (complément non livré) soldée avec motif, plus proposée à la réception.

## Lot 6 : retour fournisseur → avoir (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : déclaration des transformations (`db/110_reference.sql`, `db/169_transformations_ventes.sql` pour la
  forme ; mineure `db/1.1x_transformation_retour_avoir.sql` si absente), `src/LogiBTP.Api/Btp/SpecialisationBtp.cs`
  (prix des lignes transformées), `client/src/app/documents/transformation.js`, tests.
- **Contenu** (Q12, S8-6, gêne S8-7) : un bon de retour validé se transforme en avoir fournisseur ; les lignes gardent
  le prix de la **commande** d'origine (pas le PMP de la bibliothèque : 6,30 et non 6,42).
- **Critère de fin** : test : RR2026-00011 → avoir de 2 pl au prix de CF2026-00106 ; « Transformer » actif sur un retour
  validé.

## Lot 7 : transformer une pièce d'achat non validée ; choix des lignes (cœur, client)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/documents/transformation.js`, `client/src/app/documents/demande-validation.js`
  (`proposerDemandeApresRefus`, ventes T1223a lot 8), comparatif des offres (client, à repérer), `client/personnalisation/fr.json`.
- **Contenu** (Q13 ; S8-3, S9-2) : le refus de transformer une demande de prix ou un appel d'offres non validé propose
  « Demander la validation » (comme en vente) ; la transformation d'une demande de prix offre le choix des lignes (une
  commande par chantier) et annonce le montant des seules lignes choisies.
- **Critère de fin** : e2e : demande de prix de deux chantiers → deux commandes ; un compte SAISIE demande la
  validation depuis le refus.

## Lot 8 : marché de sous-traitance (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : onglet Gestion du marché de sous-traitance (client, à repérer depuis `client/src/app/sous-traitance/`),
  `src/LogiBTP.Api/Btp/SousTraitanceBtp.cs` (récapitulatif), `src/LogiBTP.Api/Btp/AvancementMarche.cs` (situation
  précédente, comme T1223a lot 6), `client/personnalisation/fr.json`, tests.
- **Contenu** (Q14 part sous-traitance ; S9-3, S9-4, S9-5) : « Nouvelle situation » et « Nouvelle facture d'avancement »
  du marché de sous-traitance créent les pièces d'achat (pas de transformation T_COMMANDE → V_…) ; le Total du
  récapitulatif est la somme de ses lignes (9 660 / 4 140) ; « Dépassement » calculé sur le prévu du marché ; montant
  agréé (DC4) vide signalé ; une situation de sous-traitance dont la précédente est en brouillon l'annonce.
- **Critère de fin** : MST-2026-002-19 : total juste, DC4 signalé ; test de la situation n° 2 avec n° 1 en brouillon.

## Lot 9 : réception, lot dans l'unité de la ligne (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `src/LogiBTP.Api/Btp/LotsStockBtp.cs`, saisie des lots de la réception (client, `client/src/app/stock/`
  ou `documents/receptions.js`), conversion d'unité (`Btp/UnitesLignesBtp.cs`), tests.
- **Contenu** (S8-4) : la quantité d'un lot se saisit dans l'unité de la ligne (palettes) et s'enregistre convertie en
  unité de stock ; l'unité est affichée à côté du champ ; un total des lots différent de la quantité reçue est signalé.
- **Critère de fin** : test : 3 palettes de 60 u → lot de 180 u ; écart signalé.

## Lot 10 : e2e S8 achats, TODO (e2e, docs)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `e2e/achats-complets.spec.ts` (nouveau), `TODO.md`, `documentation/JOURNAL-LOTS.md`.
- **Contenu** : demande de prix, deux commandes, réception en deux fois avec retour, avoir depuis le retour, facture
  avec écart de prix, solde d'une ligne, règlement ; sous-traitant non conforme refusé au règlement. TODO : restes et
  GENE des achats (comparatif sans unité ni délai, objet des copies, statuts « Envoyé » / « Validé », point décimal de
  l'imputation, dernier prix négocié).
- **Critère de fin** : e2e vert en local ; TODO à jour.
