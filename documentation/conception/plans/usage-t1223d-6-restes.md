# Campagne T1223d, plan 6 : points non traités

> Analyse et réponses : [usage-t1223d-restes-questions.md](usage-t1223d-restes-questions.md) (Dn = défaut du § 2, Qn = question du § 6,
> recommandations retenues le 25/12/2026). Règles communes : [usage-t1223d.md](usage-t1223d.md). Un commit par lot, lots
> enchaînés. Aucun script SQL prévu ; un lot qui en demanderait un le dit ici.

| Lot | Contenu | Fichiers principaux | Critère de fin | État |
| --- | --- | --- | --- | --- |
| 1 | Tests en échec ; responsable d'une tâche confiée à un service (Q3) | `ListesTests.cs`, `RelancesBtpTests.cs`, `e2e/fiches-lignes-documents.spec.ts`, `pages/crm-note.js` | Les 3 tests serveur et les 2 scénarios passent | FAIT |
| 2 | Socle : nom d'un champ pendant l'infobulle, focus sur « Annuler » (D4), Échap de « Raccourcis » (D5), Alt+Entrée et Ctrl+Entrée en saisie (Q6) | `infobulle.js`, `dialogue.js`, `aide-memoire.js`, `grille.js`, `application.js` | Tests du socle | À FAIRE |
| 3 | Recherche de la bibliothèque : Entrée (D1), « GEN:CODE » (D2) | module Bibliothèque (serveur), `bibliotheque/appel.js` | Tests ; « GEN:PARP20 » trouve l'article | À FAIRE |
| 4 | Pièces : droits du cycle de vie (D3), rien à enregistrer (Q5), pièce vide retirée à la fermeture (Q4), verrou libéré après 12 h (Q14) | `pages/document.js`, `VerrouDocument.cs` | Tests des règles ; scénario devis vert | À FAIRE |
| 5 | Ventes : unité de l'acompte (D8), `REMISE_MAX` (D11), devis voisin (D12), « Solder le marché » (Q13) | `Acomptes.cs`, `SpecialisationBtp.cs`, `structure/` | Tests du cœur | À FAIRE |
| 6 | Achats et règlements : imputation (D10), règlement non réparti (D16), unité et délai du comparatif (D14), dernier prix (Q11) | module Règlement, `pages/reglements.js`, `pages/consultation.js` | Tests ; comparatif avec unité | À FAIRE |
| 7 | Stock : inventaire (D6), stock valorisé (D7), approvisionnement (D13) | `client/src/app/stock/` | Tests du client | À FAIRE |
| 8 | Exécution et SAV : responsables (D15), provenance (Q10), menu et onglet SAV (Q8), courriel du bon (D9) | `execution/`, `navigation/menus.js`, `fiches/`, `pages/terrain-sav.js` | Tests du client | À FAIRE |
| 9 | Alerte des habilitations à la RH (Q9) ; « Réalisé hors postes de pied » et marge dans la liste (Q7) | `NotificationsBtp.cs`, module Rentabilité | Tests | À FAIRE |
| 10 | Unité 1 : taille des titres, boutons de création, pastille de statut dans l'entête, vocabulaire (Q12) | modules Liste, Planning, Navigation, `fr.json` | Relevé : une seule taille de titre, aucun « Document ▾ » | À FAIRE |
| 11 | Unité 2 : en-tête commun des pages maison, ✕ Fermer (Q2) | socle ou Navigation, pages | Relevé : ✕ sur toutes les pages maison | À FAIRE |
| 12 | Unité 3 : recherche, tri et compteur des tableaux longs (Q2) | pages règlements, marchés à facturer, rentabilité, prévisionnel, inventaires, habilitations | Relevé : recherche sur ces écrans | À FAIRE |
| 13 | Anomalies à rejouer : S7-3, S7-4, S7-7 d'abord, puis le reste du § 4 | selon le résultat | Chaque point : reproduit et corrigé, ou noté non reproduit | À FAIRE |
