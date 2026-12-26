# Plan : campagne d'usage B1226A (26/12/2026)

Audit : `documentation/audits/usage-2026-12-26-B1226A.md` (poste). Analyse : `ANALYSE-USAGE-B1226A.md` (fichiers du projet).
Version testée sans les PR #93 et #94 : M13, M14, M48, G21 et G7 sont à rejouer sur main, sans code.

## Réponses du 26/12/2026 (« lance le dev »)

- **Q1** : pas de recalcul d'office. Une ligne enregistrée (document ou composition d'un ouvrage) n'est mise à jour que par
  l'utilisateur ; un code couleur signale l'écart entre le prix de la ligne et celui de la bibliothèque.
- **Q6** : la facture qui solde le marché absorbe l'écart d'arrondi, par une ligne d'écart en TTC (ou en TVA).
- **Q8** : une facture à un prix plus bas que la bibliothèque demande à l'utilisateur s'il met à jour le dernier prix
  (remise ponctuelle à ne pas reporter).
- **Q10** : option de l'acompte : avance de trésorerie ou facture d'acompte ; dans les deux cas, TVA au prorata de la TVA du
  marché.
- Autres questions (Q2 à Q5, Q7, Q9, Q11) : recommandations de l'analyse retenues.

## Lots (un commit par lot, enchaînés)

| Lot | Thème | Repères |
| --- | --- | --- |
| 1 | Éditions | B2, M6, B3 (Q9), M28, M29, M53, G31 |
| 2 | Bibliothèque | B1 (Q1), G2, M1, M2 |
| 3 | Saisie des pièces et indices | M3, M16, M8, M45, M15 |
| 4 | Sous-traitance | B4 (Q4), M37, M38, M39, M33, M30, M36 |
| 5 | Achats | M20, M32, M24, M25, M23, M26, M21, M22 (Q5), M27 (Q8) |
| 6 | Règlements et acompte | M41, M49, M50, M51, M52 (Q10), M47 (Q6) |
| 7 | Facturation électronique | B5 (Q3), M11, M46, M54 |
| 8 | Circuit de validation | M10 (Q7), M12, M9, M18, M19, M4, M17/M7/M59 (Q5) |
| 9 | Marché, chantier, rentabilité | M34, M35, M36, M42, M44, M55–M58 (Q11), M40, M31 |

## Réalisé

Lots 1 à 9 faits le 26/12/2026 (un commit par lot) ; restes et reports au [TODO](../../../TODO.md) § B1226A.

- **Lot 1** : quantité vendue imprimée (B2, M6), période des situations (B3), pas de net à payer sur une situation, mentions de TVA,
  demande de prix sans prix, reçu d'acompte.
- **Lot 2** : écart de prix composante / bibliothèque signalé dans la composition, reprise au clic seulement (B1, Q1) ; ouvrage
  actualisé avec ses composantes ; PV fixe ; vente à perte ; coefficients effectifs avant enregistrement.
- **Lot 3** : détail de la ligne cliquée (M3), Ctrl+S pendant la saisie d'une cellule, tiers tapé sans choix, version remplacée
  non transformable (`SOURCE_REMPLACEE`).
- **Lot 4** : retenue de garantie unique (B4, `PostesMarche`), garantie compatible avec le paiement direct, net proposé déduit de
  la retenue (`ReglesPaiementDirect` ↔ `paiement-direct.js`, jeu 03), choix du marché après les avertissements (M33),
  autoliquidation des sous-traitants (M30), heures en minutes (M36).
- **Lot 5** : destinataires des courriels d'achat (M20), intervenants (M32), dernier PA (M27, Q8 : demande si moins cher),
  retour en cours (`RETOUR_EN_COURS`, M26), délai des offres (M21), ventilation des achats (M23, `db/1.20`).
- **Lot 6** : somme de l'échéancier contrôlée (M41), référence de règlement en double (M49), échéance des reçus d'acompte
  (`ECHEANCIER`, `db/1.21`, M50), tiers sans échéance au règlement (M51), ligne d'écart TTC de la facture qui solde
  (`SoldeMarche`, Q6), nature de l'acompte trésorerie / chiffre d'affaires, avance de trésorerie à la TVA du marché déduite en HT par taux (Q10, M52 ; anciens reçus exonérés déduits en TTC).
- **Lot 7** : avoir d'annulation émis en FE quand la facture l'est (B5), état FE relu après validation (M11), refus des paramètres (M54).
- **Lot 8** : note longue (M19), PA de référence lus par lot (M18), brouillon supprimable par son auteur (M17), relances du
  comptable (`db/1.22`, M59), fenêtre de validation d'achat avec net et lignes sans prix (M12).
- **Lot 9** : taux de marge vide sans coût (M58), tiers sans compte auxiliaire (`TIERS_SANS_COMPTE`, M42), avancement du
  planning à côté du relevé (M34).

SQL à appliquer : `db/1.20`, `db/1.21`, `db/1.22` ; rejouer `db/176` et `db/191`. Installation complète vérifiée sur base neuve.
