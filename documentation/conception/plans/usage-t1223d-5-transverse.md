# T1223d, plan 5 : pointage, FE, bibliothèque, unité de l'interface, démonstration

> Priorité : MAJEUR restants et unité (Q9 a). Après les plans 1 à 4. Index : [usage-t1223d.md](usage-t1223d.md).
> Questions : Q9 a, Q21, Q22 de [usage-t1223d-questions.md](usage-t1223d-questions.md). Plan à relire au lancement.

| Lot | Titre | Module | Dépend de | Statut |
|---|---|---|---|---|
| 1 | Formateurs communs de dates (JJ/MM/AAAA) et de montants (1 234,56) | socle | — | FAIT (25/12/2026) |
| 2 | Écrans qui affichent des dates et montants bruts | cœur (client) | 1 | FAIT (25/12/2026) |
| 3 | Titre de page = entrée de menu ; « Nouveau » accordé au genre du type | `modules/navigation`, `modules/liste` | — | FAIT (25/12/2026) |
| 4 | Pointage et planning : congé sur jour pointé, salarié en congé planifié, jour ouvré vide | `modules/pointage`, `modules/planning` | — | FAIT (25/12/2026) |
| 5 | Facturation électronique : 500 des paramètres, motif lisible des flux | cœur | — | FAIT (25/12/2026) |
| 6 | Bibliothèque : famille écrite à « Enregistrer », ouvrage sans composante, textes bruts | cœur (client) | — | FAIT (25/12/2026) |
| 7 | Données de démonstration ; TODO (restes d'unité et GENE par zone) | `scripts/demo`, docs | plans 1 à 4 | FAIT (25/12/2026) |

## Lot 1 : formateurs communs (R8, R9)

- **Fichiers** : formateurs du socle (`socle/js/src/`, `formatNombre` et formateur de date existants à repérer),
  `socle/js/test/`.
- **Contenu** : un formateur de date (JJ/MM/AAAA, heures « 7:00 ») et un de montant (séparateur de milliers, virgule)
  exposés par le socle ; refus d'une chaîne ISO affichée telle quelle (aide au développement).
- **Critère de fin** : tests du socle ; `npm test` vert.

## Lot 2 : écrans bruts (R8, R9)

- **Fichiers** : aperçu d'échéancier, « relevé le » des coordonnées, Gestion du marché, planning (5 vues), stock
  (décimales), nombres de l'audit (« 1036,50 », « 12000 », « 1 documents »).
- **Critère de fin** : relevé automatique (`scripts/testeurs/`, mesure des écrans) : aucune date ISO ni montant sans
  séparateur sur les 160 écrans.

## Lot 3 : titres et « Nouveau » (R1, R17)

- **Contenu** : le titre d'une page et l'onglet du navigateur reprennent le libellé de l'entrée de menu ; « Nouveau » +
  type accordé par un genre déclaré dans le dictionnaire (« Nouvelle situation », « Nouvelle commande fournisseur ») ;
  libellés des filtres de la liste générée en français (« est coché », sans « (vrai) » ni code).
- **Critère de fin** : test du relevé R1 (libellé du menu = titre = onglet) ; plus aucun « Nouveau personne ».

## Lot 4 : contrôles de pointage et de planning (Q22 ; S13-3, S13-4, S13-5)

- **Contenu** : avertissement à la demande d'un congé sur un jour pointé et marque sur la journée ; alerte « congé
  demandé ou accepté » à l'affectation d'un salarié au planning ; avertissement à la validation et à l'export d'une
  semaine avec un jour ouvré sans pointage ni absence ; période par défaut de l'export = le mois.
- **Critère de fin** : tests des modules ; e2e pointage vert.

## Lot 5 : facturation électronique (U-3, S16-6)

- **Contenu** : cause du 500 des paramètres cherchée dans le journal de l'API puis corrigée ; message dans la fenêtre
  prévue ; motif lisible des flux en erreur (« Error » remplacé par le motif de la plateforme) ; liste des factures prêtes
  à partir avec leurs anomalies.
- **Critère de fin** : Paramètres FE sans 500 ; test du motif.

## Lot 6 : bibliothèque (U-4, S7-7, gênes S7)

- **Contenu** : « + Famille racine » ajoute une ligne écrite à « Enregistrer » ; sortie du paramétrage des documents
  avec modifications signalée ; ouvrage sans composante rattachée signalé à l'enregistrement ; textes bruts
  « bibliotheque.gestions.NON_GERE », « FORMULE_VIDE » remplacés ; astérisque sur Nature.
- **Critère de fin** : `npm test` vert ; aucun texte brut sur la fiche élément.

## Lot 7 : démonstration et TODO (Q21)

- **Fichiers** : `scripts/demo/` (scripts hors manifeste), `TODO.md`.
- **Contenu** : articles EPI et outillage, article « Main-d'œuvre SAV » dans Paramètres › Exécution, condition de
  paiement 50/50, responsables des services (Vente, Achat, Chantier, Administration), comptes d'envoi factices ;
  nettoyage des pièces e2e du chantier CH-2026-002 ; verrou de TS2026-00063 libéré. TODO : écarts d'unité R3, R5, R6,
  R10, R13, R15, R16 et GENE des scénarios, rangés par zone.
- **Critère de fin** : scripts rejoués deux fois sans erreur (idempotents) sur une base de démonstration ; TODO à jour.
