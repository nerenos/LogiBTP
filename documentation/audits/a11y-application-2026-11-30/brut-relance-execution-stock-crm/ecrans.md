# État des écrans

| Domaine | Écran | Adresse | Thème | État | Erreurs console | select natifs | cibles < min | h1 | débordement |
|---|---|---|---|---|---|---|---|---|---|
| Exécution et ordres | Ordres | `/liste/ordres?vue=1000` | light | ok (0 règle(s) en défaut) |  | 0 | 85/150 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.segment-titre 245×20, button.actif 49×23, button 112×23 | 1 |  |
| Exécution et ordres | Document : ordre | `/document/18` | light | ok (1 règle(s) en défaut) |  | 0 | 7/61 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.filtre-marqueurs 17×13, button.entete-bouton 23×15, button.entete-bouton 19×15 | 2 |  |
| Exécution et ordres | Ordres (autre vue) | `/liste/ordres?vue=1100` | light | ok (0 règle(s) en défaut) |  | 0 | 77/142 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.segment-titre 245×20, button.actif 49×23, button.bouton-icone 24×22 | 1 |  |
| Exécution et ordres | Synthèse d'exécution | `/execution/synthese` | light | ok (0 règle(s) en défaut) |  | 0 | 30/55 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 90×17, a 91×17, a 93×17 | 1 |  |
| Exécution et ordres | Atelier | `/execution/atelier` | light | ok (1 règle(s) en défaut) |  | 0 | 3/26 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Exécution et ordres | Délégations | `/execution/delegations` | light | ok (0 règle(s) en défaut) |  | 0 | 4/38 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 13×13 | 1 |  |
| Exécution et ordres | Équipements SAV | `/liste/sav_equipements` | light | ok (0 règle(s) en défaut) |  | 0 | 51/103 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.segment-titre 245×20, button.actif 49×23, button 89×23 | 1 |  |
| Exécution et ordres | Équipement SAV | `/sav/equipement/1` | light | ok (0 règle(s) en défaut) |  | 0 | 3/36 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 2 |  |
| Exécution et ordres | Nouvel équipement SAV | `/sav/equipement/nouveau` | light | ok (0 règle(s) en défaut) | TypeError: Cannot set properties of null (setting 'value')
    at i (http://localhost:4173/assets/application-Cp_u9Xkx.js:3354:83)
    at #i (http://localhost:4173/assets/application-Cp_u9Xkx.js:3354: | 0 | 4/32 button.bandeau-retour 22×18, button.bandeau-historique 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Stock | Stock | `/stock` | light | ok (1 règle(s) en défaut) |  | 0 | 5/31 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 13×13, a 53×17 | 1 |  |
| Stock | Magasin | `/stock/magasin` | light | ok (1 règle(s) en défaut) |  | 0 | 8/38 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 13×13, button.pastille 257×23, button.pastille 164×23 | 1 |  |
| Stock | Stock à valider | `/stock/a-valider` | light | ok (0 règle(s) en défaut) |  | 0 | 3/24 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Stock | Approvisionnement | `/stock/approvisionnement` | light | ok (1 règle(s) en défaut) |  | 0 | 3/31 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Stock | Clôtures | `/stock/clotures` | light | ok (0 règle(s) en défaut) |  | 0 | 3/29 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Stock | Dotations | `/stock/dotations` | light | ok (0 règle(s) en défaut) |  | 0 | 3/29 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Stock | État valorisé | `/stock/etat-valorise` | light | ok (0 règle(s) en défaut) |  | 0 | 6/32 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 13×13, a 33×17, a 53×17 | 1 |  |
| Stock | Inventaires | `/stock/inventaires` | light | ok (0 règle(s) en défaut) |  | 0 | 13/36 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 148×17, a 146×17, a 143×17 | 1 |  |
| Stock | Projection | `/stock/projection` | light | ok (0 règle(s) en défaut) | Failed to load resource: the server responded with a status of 404 (Not Found) ; ei: Article introuvable
    at Sr (http://localhost:4173/assets/application-Cp_u9Xkx.js:2:36003)
    at async u3.ouvrir (http://localhost:4173/assets/application-Cp_u9Xkx.js:3271:1554)
    at async #r | 0 | 4/26 button.bandeau-retour 22×18, button.bandeau-historique 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Stock | Dépôts | `/liste/depots` | light | ok (0 règle(s) en défaut) |  | 0 | 48/98 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.segment-titre 245×20, button.actif 49×23, button 92×23 | 1 |  |
| Stock | Mouvements de stock | `/liste/stk_mouvements` | light | ok (0 règle(s) en défaut) |  | 0 | 114/173 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.segment-titre 245×20, button.actif 49×23, button 119×23 | 1 |  |
| Stock | Mouvement de stock | `/document/728` | light | ok (1 règle(s) en défaut) |  | 0 | 19/80 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.filtre-marqueurs 17×13, button.entete-bouton 23×15, button.entete-bouton 19×15 | 2 |  |
| Stock | Lots de stock | `/liste/stk_lots` | light | ok (0 règle(s) en défaut) |  | 0 | 51/111 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.segment-titre 245×20, button.actif 49×23, button 73×23 | 1 |  |
| Stock | Lot de stock | `/stock/lot/1` | light | ok (1 règle(s) en défaut) |  | 0 | 4/28 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 305×17 | 2 |  |
| CRM, mail et GED | CRM : notes | `/crm?vue=toutes` | light | ok (0 règle(s) en défaut) |  | 0 | 3/86 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| CRM, mail et GED | CRM : note | `/crm` | light | ok (0 règle(s) en défaut) |  | 0 | 3/86 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| CRM, mail et GED | CRM : nouvelle note | `/crm/note/nouveau` | light | ok (1 règle(s) en défaut) |  | 0 | 12/46 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input.combo 295×23, input.champ-date.champ-date-heure 138×23, input 14×14 | 1 |  |
| CRM, mail et GED | CRM : demandes | `/crm/demandes` | light | ok (1 règle(s) en défaut) |  | 0 | 9/37 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 110×17, a 127×17, a 111×17 | 1 |  |
| CRM, mail et GED | CRM : demande | `/crm/demandes` | light | ok (1 règle(s) en défaut) |  | 0 | 9/37 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 110×17, a 127×17, a 111×17 | 1 |  |
| CRM, mail et GED | CRM : nouvelle demande | `/crm/demande/nouveau` | light | ok (0 règle(s) en défaut) |  | 0 | 9/41 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 295×23, input.combo 295×23, input.champ-date 102×23 | 1 |  |
| CRM, mail et GED | CRM : plans | `/crm/plans` | light | ok (0 règle(s) en défaut) |  | 0 | 6/30 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 76×20, input 13×13, a 80×17 | 1 |  |
| CRM, mail et GED | CRM : plan | `/crm/plan/1` | light | ok (1 règle(s) en défaut) |  | 0 | 12/95 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 295×23, input 288×13, a 247×20 | 1 |  |
| CRM, mail et GED | CRM : diffusions | `/crm/diffusions` | light | ok (0 règle(s) en défaut) |  | 0 | 5/26 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 32×15, a 103×17 | 1 |  |
| CRM, mail et GED | CRM : diffusion | `/crm/diffusions` | light | ok (0 règle(s) en défaut) |  | 0 | 5/26 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 32×15, a 103×17 | 1 |  |
| CRM, mail et GED | CRM : fil | `/crm/fil` | light | ok (0 règle(s) en défaut) |  | 0 | 29/50 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 14×14, a 524×17, a 287×15 | 1 |  |
| CRM, mail et GED | CRM : rappels | `/crm/rappels` | light | ok (0 règle(s) en défaut) |  | 0 | 4/25 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 14×14 | 1 |  |
| CRM, mail et GED | CRM : suivi | `/crm/suivi` | light | ok (0 règle(s) en défaut) | Failed to load resource: the server responded with a status of 500 (Internal Server Error) | 0 | 32/55 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 38×20, input 14×14, a.crm-note-objet 857×20 | 1 |  |
| CRM, mail et GED | Mail | `/mail` | light | ok (0 règle(s) en défaut) |  | 0 | 10/33 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 13×13 | 1 |  |
| CRM, mail et GED | Nouveau mail | `/mail/nouveau` | light | ok (0 règle(s) en défaut) | Failed to load resource: the server responded with a status of 409 (Conflict) | 0 | 3/24 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| CRM, mail et GED | GED | `/ged` | light | ok (1 règle(s) en défaut) |  | 0 | 3/42 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| CRM, mail et GED | GED : coffre | `/ged?coffre=1` | light | ok (1 règle(s) en défaut) |  | 0 | 3/42 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Exécution et ordres | Ordres | `/liste/ordres?vue=1000` | dark | ok (0 règle(s) en défaut) |  | 0 | 85/150 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.segment-titre 245×20, button.actif 49×23, button 112×23 | 1 |  |
| Exécution et ordres | Document : ordre | `/document/18` | dark | ok (0 règle(s) en défaut) |  | 0 | 18/78 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.filtre-marqueurs 17×13, button.entete-bouton 23×15, span.aide.aide-raccourcis 82×18 | 2 |  |
| Exécution et ordres | Ordres (autre vue) | `/liste/ordres?vue=1100` | dark | ok (0 règle(s) en défaut) |  | 0 | 77/142 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.segment-titre 245×20, button.actif 49×23, button.bouton-icone 24×22 | 1 |  |
| Exécution et ordres | Synthèse d'exécution | `/execution/synthese` | dark | ok (0 règle(s) en défaut) |  | 0 | 30/55 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 90×17, a 91×17, a 93×17 | 1 |  |
| Exécution et ordres | Atelier | `/execution/atelier` | dark | ok (1 règle(s) en défaut) |  | 0 | 3/26 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Exécution et ordres | Délégations | `/execution/delegations` | dark | ok (0 règle(s) en défaut) |  | 0 | 4/38 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 13×13 | 1 |  |
| Exécution et ordres | Équipements SAV | `/liste/sav_equipements` | dark | ok (0 règle(s) en défaut) |  | 0 | 51/103 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.segment-titre 245×20, button.actif 49×23, button 89×23 | 1 |  |
| Exécution et ordres | Équipement SAV | `/sav/equipement/1` | dark | ok (0 règle(s) en défaut) |  | 0 | 3/36 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 2 |  |
| Exécution et ordres | Nouvel équipement SAV | `/sav/equipement/nouveau` | dark | ok (0 règle(s) en défaut) | TypeError: Cannot set properties of null (setting 'value')
    at i (http://localhost:4173/assets/application-Cp_u9Xkx.js:3354:83)
    at #i (http://localhost:4173/assets/application-Cp_u9Xkx.js:3354: | 0 | 4/32 button.bandeau-retour 22×18, button.bandeau-historique 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Stock | Stock | `/stock` | dark | ok (1 règle(s) en défaut) |  | 0 | 5/31 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 13×13, a 53×17 | 1 |  |
| Stock | Magasin | `/stock/magasin` | dark | ok (1 règle(s) en défaut) |  | 0 | 8/38 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 13×13, button.pastille 257×23, button.pastille 164×23 | 1 |  |
| Stock | Stock à valider | `/stock/a-valider` | dark | ok (0 règle(s) en défaut) |  | 0 | 3/24 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Stock | Approvisionnement | `/stock/approvisionnement` | dark | ok (1 règle(s) en défaut) |  | 0 | 3/31 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Stock | Clôtures | `/stock/clotures` | dark | ok (0 règle(s) en défaut) |  | 0 | 3/29 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Stock | Dotations | `/stock/dotations` | dark | ok (0 règle(s) en défaut) |  | 0 | 3/29 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Stock | État valorisé | `/stock/etat-valorise` | dark | ok (0 règle(s) en défaut) |  | 0 | 6/32 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 13×13, a 33×17, a 53×17 | 1 |  |
| Stock | Inventaires | `/stock/inventaires` | dark | ok (0 règle(s) en défaut) |  | 0 | 13/36 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 148×17, a 146×17, a 143×17 | 1 |  |
| Stock | Projection | `/stock/projection` | dark | ok (0 règle(s) en défaut) | Failed to load resource: the server responded with a status of 404 (Not Found) ; ei: Article introuvable
    at Sr (http://localhost:4173/assets/application-Cp_u9Xkx.js:2:36003)
    at async u3.ouvrir (http://localhost:4173/assets/application-Cp_u9Xkx.js:3271:1554)
    at async #r | 0 | 4/26 button.bandeau-retour 22×18, button.bandeau-historique 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| Stock | Dépôts | `/liste/depots` | dark | ok (0 règle(s) en défaut) |  | 0 | 48/98 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.segment-titre 245×20, button.actif 49×23, button 92×23 | 1 |  |
| Stock | Mouvements de stock | `/liste/stk_mouvements` | dark | ok (0 règle(s) en défaut) |  | 0 | 114/173 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.segment-titre 245×20, button.actif 49×23, button 119×23 | 1 |  |
| Stock | Mouvement de stock | `/document/728` | dark | ok (0 règle(s) en défaut) |  | 0 | 19/80 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.filtre-marqueurs 17×13, button.entete-bouton 23×15, button.entete-bouton 19×15 | 2 |  |
| Stock | Lots de stock | `/liste/stk_lots` | dark | ok (0 règle(s) en défaut) |  | 0 | 51/111 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, button.segment-titre 245×20, button.actif 49×23, button 73×23 | 1 |  |
| Stock | Lot de stock | `/stock/lot/1` | dark | ok (1 règle(s) en défaut) |  | 0 | 4/28 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 305×17 | 2 |  |
| CRM, mail et GED | CRM : notes | `/crm?vue=toutes` | dark | ok (0 règle(s) en défaut) |  | 0 | 3/86 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| CRM, mail et GED | CRM : note | `/crm` | dark | ok (0 règle(s) en défaut) |  | 0 | 3/86 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| CRM, mail et GED | CRM : nouvelle note | `/crm/note/nouveau` | dark | ok (1 règle(s) en défaut) |  | 0 | 12/46 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input.combo 295×23, input.champ-date.champ-date-heure 138×23, input 14×14 | 1 |  |
| CRM, mail et GED | CRM : demandes | `/crm/demandes` | dark | ok (1 règle(s) en défaut) |  | 0 | 9/37 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 110×17, a 127×17, a 111×17 | 1 |  |
| CRM, mail et GED | CRM : demande | `/crm/demandes` | dark | ok (1 règle(s) en défaut) |  | 0 | 9/37 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 110×17, a 127×17, a 111×17 | 1 |  |
| CRM, mail et GED | CRM : nouvelle demande | `/crm/demande/nouveau` | dark | ok (0 règle(s) en défaut) |  | 0 | 9/41 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 295×23, input.combo 295×23, input.champ-date 102×23 | 1 |  |
| CRM, mail et GED | CRM : plans | `/crm/plans` | dark | ok (0 règle(s) en défaut) |  | 0 | 6/30 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 76×20, input 13×13, a 80×17 | 1 |  |
| CRM, mail et GED | CRM : plan | `/crm/plan/1` | dark | ok (1 règle(s) en défaut) |  | 0 | 12/95 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 295×23, input 288×13, a 247×20 | 1 |  |
| CRM, mail et GED | CRM : diffusions | `/crm/diffusions` | dark | ok (0 règle(s) en défaut) |  | 0 | 5/26 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 32×15, a 103×17 | 1 |  |
| CRM, mail et GED | CRM : diffusion | `/crm/diffusions` | dark | ok (0 règle(s) en défaut) |  | 0 | 5/26 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 32×15, a 103×17 | 1 |  |
| CRM, mail et GED | CRM : fil | `/crm/fil` | dark | ok (0 règle(s) en défaut) |  | 0 | 29/50 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 14×14, a 524×17, a 287×15 | 1 |  |
| CRM, mail et GED | CRM : rappels | `/crm/rappels` | dark | ok (0 règle(s) en défaut) |  | 0 | 4/25 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 14×14 | 1 |  |
| CRM, mail et GED | CRM : suivi | `/crm/suivi` | dark | ok (0 règle(s) en défaut) | Failed to load resource: the server responded with a status of 500 (Internal Server Error) | 0 | 32/55 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, a 38×20, input 14×14, a.crm-note-objet 857×20 | 1 |  |
| CRM, mail et GED | Mail | `/mail` | dark | ok (0 règle(s) en défaut) |  | 0 | 10/33 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18, input 13×13 | 1 |  |
| CRM, mail et GED | Nouveau mail | `/mail/nouveau` | dark | ok (0 règle(s) en défaut) | Failed to load resource: the server responded with a status of 409 (Conflict) | 0 | 3/24 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| CRM, mail et GED | GED | `/ged` | dark | ok (1 règle(s) en défaut) |  | 0 | 3/42 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |
| CRM, mail et GED | GED : coffre | `/ged?coffre=1` | dark | ok (1 règle(s) en défaut) |  | 0 | 3/42 button.bandeau-retour 22×18, a.cloche 17×18, a 99×18 | 1 |  |