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

