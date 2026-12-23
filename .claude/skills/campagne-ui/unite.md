# Tour complet des écrans

1. **Relevé** (aucun agent) : `node scripts/testeurs/relever-ecrans.mjs --dossier .testeurs/<repère>/ecrans`. Le script ouvre chaque écran des menus et des routes, sans rien enregistrer, et écrit `releve.md`, `releve.json` et une capture par écran.
2. **Zones** : un `testeur-touche-a-tout` par zone, l'un après l'autre (un seul navigateur). Donne-lui sa zone, le chemin du relevé, celui de `REFERENTIEL-UI.md` (`.claude/skills/campagne-ui/REFERENTIEL-UI.md`), et dès la deuxième zone les écarts déjà trouvés, réduits au tableau « Écarts d'unité ». C'est la seule exception à la règle « ne pas transmettre les constats ».
3. **U8** passe en dernier et lit les tableaux des sept autres.

| N° | Zone | Écrans | À ouvrir en plus |
| --- | --- | --- | --- |
| U1 | Général et suivi | accueil, compte, notifications, menus, fenêtres, CRM, courriels, GED, agents | une note, une demande, un plan, un document GED, un courriel |
| U2 | Ventes | devis, commandes, livraisons, situations, factures, règlements reçus, relances, facturation électronique, marchés à facturer | un document de chaque type, tous les onglets, fenêtres Transformer et Valider |
| U3 | Achats et sous-traitance | demandes de prix, commandes, réceptions, factures, règlements émis, comparatif, sous-traitance | un document de chaque type, comparé à son équivalent en vente |
| U4 | Affaires et référentiels | projets, affaires, chantiers, marchés, rentabilité, tiers, contacts, bibliothèque | une fiche de chaque type en consultation, modification et création |
| U5 | Stock et exécution | tout le stock, ordres, atelier, synthèse, délégations, SAV | un mouvement, un lot, un inventaire, un ordre de trois types |
| U6 | Planning, pointage, ressources | plannings, équipes, pointage, congés, export, terrain (390 px), borne, salariés, matériels, habilitations | une tâche, une fiche salarié, une fiche matériel |
| U7 | Paramètres et comptabilité | toutes les pages de paramètres, comptabilité, imports, éditions | la création puis l'annulation d'un élément dans chaque page |
| U8 | Transversal | huit gestes refaits dans six zones : créer, enregistrer, annuler, supprimer, filtrer, imprimer, fermer, corriger une erreur ; puis thème sombre, zoom à 150 %, largeur 1024 px | cinq données suivies partout : un client, un montant de facture, un reste à payer, un stock, un avancement de chantier |
