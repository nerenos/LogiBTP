# Plan : campagne d'usage B1226B (retest de B1226A, 26/12/2026)

Audit : `documentation/audits/usage-2026-12-26-B1226B.md` (poste). Analyse : `ANALYSE-USAGE-B1226B.md` (fichiers du projet).
Version testée : main `af1ef15`, PR #95 comprise.

## Réponses du 27/12/2026 (« lance le dev »)

- **Q1** : retenue de garantie calculée avant la déduction de l'acompte.
- **Q2** : deux marges. **Marge brute** : sur le montant HT avant les postes de pied. **Marge nette** : sur le HT net, après les
  postes HT. La déduction d'acompte n'entre dans aucune des deux.
- **Q3** : prix unitaires imprimés à 2 décimales par défaut ; une édition peut en accepter davantage (réglage du modèle).
- **Q4** : prix des composantes d'un ouvrage non imprimés.
- **Q5** : l'auteur supprime son brouillon numéroté jamais validé, sauf numérotation continue.
- **Q6** : numéro d'engagement à compléter après validation tant que la facture électronique n'est pas partie, alerte avant.
- **Q7** : prix d'achat comparé au tarif du fournisseur s'il existe, sinon à la fiche ; la référence utilisée est affichée.
- **Q8** : la part acceptée en délégation ou paiement direct sort du « à payer », marquée « payé par le client ».
- **Q9** : l'acheteur peut « Retenir » une offre ; la commande créée reste à valider par une personne habilitée.

## Lots (un commit par lot, enchaînés)

| Lot | Thème | Repères |
| --- | --- | --- |
| 1 | Saisie en grille | N1 |
| 2 | Acompte, retenue, marges | N2, N3, B3, retenue (Q1), M5 (Q2), M58, M50 |
| 3 | Éditions | N10 (Q3), N11, N12 (Q4), M28, M53 |
| 4 | Sous-traitance | M30, N8 (Q8), N9, M32, « Avenant » par défaut, M37, M40, M31 |
| 5 | Achats et stock | M25, N7, M24, M21, M23, M27 (Q7) |
| 6 | Validation et indices | N4 (Q6), N5, N6, M8, M9, M10, M11, M12, M45, M46 |
| 7 | Règlements et comptabilité | N13, N14, M26, M43, M44, M57, M59, taux de TVA vide |
| 8 | Bibliothèque et droits | M1, M7, M17 (Q5), M22 (Q9) |
| 9 | Confort | M4, M14, M20, M34, M55, M56, gênes |

## Réalisé

Lots 1 à 9 faits le 27/12/2026 (un commit par lot) ; restes et reports au [TODO](../../../TODO.md) § B1226B. Écrans et e2e non rejoués.

- **Lot 1** : premier clic dans une cellule d'une grille ouverte garde la ligne sélectionnée (N1).
- **Lot 2** : acompte déduit hors du facturé et du reste (N2, N3, B3), retenue de garantie avant l'acompte (Q1), marge brute et
  marge nette séparées (Q2, M5).
- **Lot 3** : prix unitaire imprimé à 2 décimales, réglage du modèle pour davantage (Q3), quantités non coupées, composantes
  sans prix (Q4), quantitatif sans totaux, reçu d'acompte.
- **Lot 4** : autoliquidation dès le choix du sous-traitant (M30), part « payée par le client » hors du « à payer » (Q8, N8),
  écarts de TVA reçue, intervenants, références.
- **Lot 5** : une facture pour plusieurs réceptions (M25), engagé d'une commande soldée (M24), livraison promise, quantité visible
  dans la ventilation (M23, `db/1.23`), prix comparé au tarif du fournisseur (Q7, M27).
- **Lot 6** : versions remplacées, numéro d'engagement complétable (Q6, N4), marché créé après la confirmation (N5), suivi des
  indices (M9), « Remplacée par » / « Remplace » (M46), envoi en cours.
- **Lot 7** : solde net, remboursement client (N13), retour rappelé (M26), ligne sans compte visible, réalisé à part du facturé
  (M57), aperçu de relance (M59), expéditeur et pièce jointe du courriel direct (M20).
- **Lot 8** : prix fixe affiché en bibliothèque (M1), « Retenir » une offre en brouillon avec motif et livraison (Q9, M22),
  brouillon numéroté supprimé par son auteur (Q5, M17), destinataires de la demande d'indice (M7).
- **Lot 9** : ligne courante et métré gardés après Ctrl+S (M4), champ saisi pendant l'enregistrement gardé (M14), relevé
  d'avancement ouvert depuis la tâche (M34), réserves du marché et du chantier avec tâche du CRM (M55, M56, `db/1.24`,
  `ReservesMarcheBtp.cs`) ; gênes : « Répartir » prend l'échéance du montant exact (`ResteAPayer.Proposer` ↔ `proposerPointage`),
  suite déjà en brouillon signalée (`SUITE_EN_BROUILLON`), tiers et montant dans la confirmation de suppression, avoir transmis
  annoncé, % d'un titre annoncé avec le nombre de lignes.

SQL à appliquer : `db/1.23`, `db/1.24` ; rejouer `db/255`, `db/176`, `db/191`, `db/300`, `db/121`. Installation complète vérifiée sur base neuve.
