# Analyse brute : compléments des outils MCP du cœur BTP

Origine : essai du 01/12/2026 (création par le MCP d'un devis « Fabrication et pose » pour le client « Claude » avec deux
tranches, « Service technique » : 100 ml de bordure, 250 m² de surfaçage, 15 ml de garde-corps technique ; « Habitation » :
5 pare-vues). Résultat : devis brouillon DV2026-00118 créé vide (entête seule), le reste impossible par le MCP.

Outils concernés : `src/LogiBTP.Api/Btp/SpecialisationMcpBtp.cs`, `McpDocumentsBtp.cs`, `McpPropositionsBtp.cs`,
`McpExecutionBtp.cs`, `OperationsLignesBtp.cs` ; module `modules/mcp` (sans métier). Référence : `documentation/modules/MCP.md`,
plan d'origine `documentation/conception/plans/mcp.md`, reports dans `TODO.md` (bloc « Module MCP »).

Principes inchangés : un agent n'écrit que des brouillons ; validation, envoi et création de référentiel passent par la
file des propositions (humain qui accepte sous ses droits) ; garde-fous (COUTS, TIERS…) et plafond de la délégation ;
le serveur recalcule tout ; origine AGENT dans l'historique des pièces.

## Manques constatés (numérotés comme dans la conversation)

1. **Ligne de prix libre** : `ajouter` exige un `element_id` de la bibliothèque. Besoin : désignation, unité, quantité, prix
   unitaire de vente (et nature ? TVA ?) sans élément de bibliothèque.
2. **Titre / tranche** : aucune opération ne crée un titre ; `parent_id` doit désigner un titre existant ; seul un ENSEMBLE
   apporte un titre. Besoin : ajouter un titre (libellé, parent éventuel pour un sous-titre, taux de TVA du titre ?).
3. **Ligne de texte / commentaire** : refusée ; les éléments POSTE_PIED et TEXTE de la bibliothèque sont refusés
   (`TypesRefuses`). Besoin : texte libre, texte de bibliothèque, postes de pied (remise, prorata, retenue de garantie).
4. **Prix unitaire** : seules quantité, désignation et remise se modifient. Besoin : changer le prix de vente d'une ligne
   (prix fixé), sous garde-fou COUTS pour ce qui touche au déboursé.
5. **Article provisoire** : aucune création d'élément de bibliothèque. Besoin : proposition d'article (code, libellé,
   unité, prix de vente, famille ?) acceptée par un humain, comme `proposer_tiers` / `creer_tiers_provisoire`.
6. **`rechercher` inutilisable seul** : exige un `vue_id` et aucun outil ne liste les vues enregistrées. Besoin :
   `lister_vues` (vues visibles du délégant, par type d'élément).
7. **Entête du devis** : `creer_devis` ne prend ni chantier, ni affaire, ni marché, ni validité, ni TVA par défaut, ni
   texte d'introduction / de fin, ni références ; aucun outil ne modifie l'entête d'un brouillon.
8. **Lecture de fiches** : pas de lecture de la fiche d'un tiers (hors `designer_tiers`), d'une affaire, d'un article ou
   ouvrage (composition) ; pas de liste des pièces d'un chantier, d'une affaire ou d'un tiers.
9. **`rechercher_bibliotheque`** : plafonné à 50 sans curseur ni signal de troncature (`rechercher` en a un).
10. **Options, variantes, métré** : aucune opération ; or `transformer` refuse une commande avec options non choisies
    (`OPTION_NON_TRAITEE`).
11. **Chaîne aval** : rien pour situations, factures, avoirs, ni modification d'une commande brouillon ; `transformer` ne
    va que du devis à la commande (jamais de facture : elle validerait une commande d'office).
12. **Nettoyage** : pas de suppression ou d'abandon d'un brouillon créé par l'agent.

Hors périmètre de ce chantier : GED, planning, pointage, CRM, suivi des traitements longs ; verbosité de `lire_document`
(point 14, à traiter à part).
