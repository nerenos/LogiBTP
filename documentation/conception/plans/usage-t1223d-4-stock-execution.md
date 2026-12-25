# T1223d, plan 4 : Stock, exécution et SAV

> Priorité : BLOQUANT S14-1 (bon d'intervention) et MAJEUR du stock et de l'exécution. Après les plans 1 à 3.
> Index : [usage-t1223d.md](usage-t1223d.md). Questions : Q8 a, Q18, Q19 de [usage-t1223d-questions.md](usage-t1223d-questions.md).
> Plan à relire au lancement (fichiers et lignes), après la fusion des plans 1 à 3.

| Lot | Titre | Module | Dépend de | Statut |
|---|---|---|---|---|
| 1 | Onglet Stock d'un article : un seul appel d'emplacements ; Réessayer sur 429 | cœur (serveur, client) | — | FAIT (25/12/2026) |
| 2 | Transformation d'un OE : choix des lignes précochées par nature, service repris | cœur | plan 1 lot 3 | FAIT (25/12/2026) |
| 3 | Sortie au-delà du disponible ; entrée d'un article non stocké | cœur (serveur) | — | FAIT (25/12/2026) |
| 4 | Grilles de pièces de stock : « Ajouter une ligne » ; réservation en brouillon | cœur (client) | — | FAIT (25/12/2026) |
| 5 | Exécution : route des modèles de parcours en lecture ; fenêtre de validation des ordres | cœur | — | FAIT (25/12/2026) |
| 6 | Ordre de pose : bouton Réception, pose après la fabrication | cœur (terrain) | — | FAIT (25/12/2026) |
| 7 | SAV : temps et pièces au bon d'intervention, équipement lié | cœur (terrain, serveur) | 3 | FAIT (25/12/2026) |

## Lot 1 : onglet Stock groupé (U-2)

- **Fichiers** : `client/src/app/stock/article.js:20-24`, `client/src/app/api.js` (`stock.emplacements`), route groupée
  `GET /api/stock/emplacements?lieux=…` (serveur stock du cœur, rattachée au nœud `stock`), `client/src/app/erreurs.js`.
- **Contenu** : un seul appel pour les emplacements de tous les dépôts ; un 429 affiche « Réessayer » au lieu d'un onglet
  vide.
- **Critère de fin** : fiche BA13 : un seul appel d'emplacements dans le réseau ; test de la route.

## Lot 2 : transformation d'un OE par nature (Q8 a, S11-1, S11-2)

- **Fichiers** : `client/src/app/documents/transformation.js`, paramétrage de l'exécution (table nature → types d'ordre,
  nouvelle mineure du cœur si elle n'existe pas), `src/LogiBTP.Api/Btp/SpecialisationBtp.cs` (service de l'ordre repris).
- **Contenu** : fenêtre de choix des lignes, précochées selon la nature (FABAT → OF, MAT → DAP si l'article est géré en
  stock sinon DAC, ST → OST, MO_POSE → PO) ; service de l'OE repris ; tâche au responsable (plan 1, lot 3).
- **Critère de fin** : e2e ordres : OE2026-00087 → OF de la seule porte (480 HT), DAP du seul BA13 (234 HT).

## Lot 3 : sortie et entrée contrôlées (Q18 ; RT-N1, S12-1, à rejouer d'abord)

- **Fichiers** : `src/LogiBTP.Api/Btp/MagasinBtp.cs` (sorties `:141-152`), contrôles de validation des pièces de stock
  (`SpecialisationStockBtp`), codes du cœur (`Codes.cs` ↔ `client/src/app/codes.js`).
- **Contenu** : sortie au-delà du disponible : avertissement ; refus si le stock du lieu devient négatif, sauf FORCER ;
  entrée d'un article non géré en stock : refus avec message.
- **Critère de fin** : tests des trois cas ; parité des codes.

## Lot 4 : grilles de pièces de stock (S12-2, S11-5, gênes S12)

- **Fichiers** : grille des pièces de stock et de réservation (client), `client/personnalisation/fr.json`.
- **Contenu** : bouton « Ajouter une ligne » sur transfert, réservation, entrée, sortie ; une réservation en brouillon
  comptée en « Réservé (brouillon) » ; « Valider » visible sans ouvrir la flèche ; accords « Nouvelle réservation ».
- **Critère de fin** : e2e stock : transfert saisi sans raccourci clavier.

## Lot 5 : exécution, lecture des modèles et fenêtre des ordres (S11-4, S11-5)

- **Fichiers** : `src/LogiBTP.Api/Btp/SpecialisationDroitsBtp.cs:182` (lecture au nœud `execution`, écriture au
  paramétrage), `EcrituresBtp.cs:66`, `client/src/app/documents/avertissements.js` (effet de la validation d'un ordre).
- **Critère de fin** : conducteur : `/execution/chantier/2` s'affiche ; la validation d'un ordre ouvre une fenêtre qui
  dit ce qu'elle change.

## Lot 6 : ordre de pose, réception (S11-3)

- **Fichiers** : terrain, ordre de pose (`client/src/app/terrain/`), `/terrain/reception/:id` (lot 5 du terrain),
  étapes de l'ordre (serveur).
- **Contenu** : bouton « Réception » de l'ordre de pose vers l'écran de réception signée (réserves, signature) ; la pose
  ne passe « Terminé » qu'après la fin de la fabrication liée ; confirmation avant de terminer.
- **Critère de fin** : e2e terrain : réception avec réserve depuis l'ordre de pose, réserve visible au marché.

## Lot 7 : SAV, bon d'intervention (Q19 ; S14-1, S14-2, S14-3)

- **Fichiers** : terrain SAV (`client/src/app/terrain/`, `client/src/app/sav/`), `src/LogiBTP.Api/Btp/` (intervention,
  sortie de stock du lieu du technicien), fiche équipement (`db/273_sav_equipements.sql`, lecture).
- **Contenu** : lignes de temps (article « Main-d'œuvre SAV » de Paramètres › Exécution) et de pièces (sortie de stock)
  au bon d'intervention, reprises dans la facture ; champ équipement sur la demande d'intervention, historique sur la
  fiche ; chantiers du client dans la fiche équipement ; garantie affichée au terrain.
- **Critère de fin** : e2e SAV : intervention de 1 h avec une pièce → facture hors garantie de deux lignes, stock
  décrémenté.
