# Campagne d'usage T1231a, séance A (31/12/2026) : analyse et plan de correction

Audit : `documentation/audits/usage-2026-12-31-T1231a.md` et ses captures (poste, non suivis par git). Causes relues dans le code le
31/12/2026 (branche `claude/project-thread-urvqyg`, 690d0141) ; aucun code modifié, aucun défaut rejoué à l'écran pour cette analyse.

- « **Lue** » : cause vue dans le code. « **À confirmer** » : cause probable ou non trouvée, à reproduire en début de lot.
- Questions : recommandations appliquées (§ 3).

## 1. Synthèse

| Urgence | Repères |
| --- | --- |
| **U1 – montant, quantité ou saisie faux** | B1, M1, M2, M3, M5, M6, M16 |
| **U2 – statut, alerte ou chiffre trompeur** | M7, M8, M10, M15, M19, M20, prix d'une tranche |
| **U3 – information ou geste absent** | M4, M9, M11, M12, M13, M14, M17, M18 |

Précisions apportées à l'audit :

- **B1** ne touche que les situations (lignes au cumul) ; sur une facture d'avancement, `ligne.montant` est déjà la période. Changer la
  colonne du modèle ne suffit pas : le moteur ne pose le cumul et le précédent que sur les lignes chiffrées et les postes de pied, pas
  sur les titres ni les sections. Leurs montants d'avancement sont à additionner.
- **M7** : le verrou est voulu (il évite de facturer deux fois la même situation) ; seul le libellé est faux.
- **M18** : la base garde déjà l'instantané de la pièce avant chaque modification ; aucune colonne à ajouter.
- **M20** : voulu par les deux moteurs (PV fixe sans PA : PA = PR = PV). Le corriger dans l'affichage, pas dans le calcul.

## 2. Causes et corrections

| Repère | Cause | Correction proposée |
| --- | --- | --- |
| **B1** Période HT imprimée fausse | **Lue** : les gabarits section, titre et sous-total impriment `ligne.montant` fusionné jusqu'à `aperiode` (`client/src/app/editions/modeles.js:108`, `113`, `119`) ; `EditionsBtp.cs:831-837` ne reçoit pas de valeurs d'avancement pour ces lignes | Additionner marché, cumul, précédent et période des lignes comptées sous chaque titre, section et sous-total (`EditionsBtp`) ; en présentation Avancement, une cellule par colonne |
| **M1** saisie perdue dans l'entête | **Lue** : `rendreEntete` (`modules/document/js/ui/panneaux.js:103`) ne se protège que du focus déjà posé et du pointeur (`#pointeurDans`). À la tabulation, `change` part avant que le champ suivant ait le focus : l'entête est redessiné | Même attente au clavier (Tab, Maj+Tab, Entrée) : rendu différé, puis fait seulement si le focus n'est pas resté dans l'entête ; focus et sélection rendus au champ visé |
| **M2** 200 parpaings = 200 m² | **Lue** : `uniteSens` (`client/src/app/bibliotheque/appel.js:31`) ne connaît que vente, achat et stock ; la famille Exécution prend l'unité de vente | Unité de stock pour les demandes d'achat et d'approvisionnement ; contrôler les autres ordres de la famille |
| **M3** Magasin sans unité | **Lue** : la case Quantité n'affiche aucune unité ; elle n'apparaît qu'une fois la ligne ajoutée (`client/src/app/stock/magasin.js:51`, `141`) ; seule l'unité de stock est reçue | Unité à côté de la case dès le choix de l'article, choix parmi les unités de l'article, équivalence en unité de stock ; le mouvement reste en unité de stock |
| **M4** sortie non corrigeable | **Lue** en partie : retour puis nouvelle sortie sont le seul chemin d'une pièce validée | Voir Q4 |
| **M5** règlement daté 2027 | **Lue** : ni la page (`client/src/app/pages/reglements.js`) ni `ServiceReglement.EnregistrerReglement` ne contrôlent la date | Voir Q5 |
| **M6** « Reste à payer 0,00 » | **À confirmer** : colonne « Reste à payer » du sous-rapport des avancements précédents (`modeles.js:455`) ; `EditionsBtp.ResteAPayer` part du net à payer, déjà diminué de la retenue | « Reste exigible » et retenue due dans une colonne à part |
| **M7** « Accepté · facturée » sur un brouillon | **Lue** pour « facturée » : `Structure.cs:503` retient toute facture liée non annulée, brouillon compris. **À confirmer** pour le passage à « Accepté » | Rendre `facturee` et `facture_brouillon` ; afficher « facture en brouillon » avec son lien ; bouton « Facturer » toujours masqué |
| **M8** facture fournisseur contestée | **Lue** : « En litige » (207) n'existe que pour une facture reçue par voie électronique (`chronologie-document.js`) | Voir Q3 |
| **M9** projet sans client ni adresse | **Lue** : `changerNiveau` (`client/src/app/structure/structure.js:66`) ne traite que le rattachement ; le référentiel des projets a pourtant `tiers_id`, `adresse`, `code_postal`, `ville` | Pièce de vente sans client : poser le client et l'adresse du projet, sans jamais remplacer une valeur saisie |
| **M10** salaires en clair dans la liste | **Lue** : la liste ne masque que sans le droit RGPD (`SpecialisationsElements.cs`, `RestrictionAsync`) ; la fiche demande un clic, tracé dans `journal_confidentiel` | Voir Q1 |
| **M11** lien Rentabilité refusé | **Lue** : le lien ne teste que l'accès au module (`fiche-structure.js:300`), la page applique la portée (`RentabiliteBtp.PorteeAsync`) | Lien affiché si le chantier est dans la portée ; la liste annonce « vos chantiers seulement » |
| **M12** consommation du chantier éclatée | **À confirmer** : bons fournisseur et sorties du magasin sont deux familles de pièces ; retours affichés en positif | Liste « Consommé » filtrée sur le chantier, ouverte depuis la fiche, retours en négatif |
| **M13** pas de planning depuis le chantier | **Lue** : aucun lien sur la fiche ; l'adresse de `/planning` n'a pas de filtre par chantier (`pages/planning.js:161`) | Paramètre `chantier` de `/planning` et raccourci sur la fiche |
| **M14** valider une seule journée | Validation à la semaine ou par sélection de salariés | Voir Q2 |
| **M15** alerte perdue à la réouverture | **Lue** : `Depassements` n'est appelé qu'à l'enregistrement (`DocumentService.cs:540`) | Même calcul à l'ouverture d'un brouillon, même règle `QUANTITE_DEPASSEE` |
| **M16** « Cumul TTC » puis montants HT | **Lue** : `modeles.js:196-198` et `panneaux.js:747` écrivent des HT sans le dire | Voir Q6 |
| **M17** « Nouveau » sans le projet de la liste | **Lue** : `pages/liste.js:55` ouvre `/document/nouveau?type=…` sans le filtre | Passer projet, chantier ou marché filtré ; reprise par M9 |
| **M18** historique sans détail | **Lue** : `his_instantane` garde la version précédente, l'écran n'en lit que le total et le nombre de lignes (`TracabiliteDocument.cs:116`) | Détail à la demande : champs d'entête changés, lignes ajoutées, retirées ou modifiées ; montants masqués selon les droits |
| **M19** type absent au pointage | **Lue** : type cherché par le service de la tâche ou son parent (`TerrainPointageBtp.cs:67`), donc vide sans service ; message unique « incomplet » (`pointage-terrain.js:337`) | Proposer le dernier type pointé par le salarié ; nommer la ligne et le champ manquant |
| **M20** PA rempli avec le PV | **Lue** : `prixElement` (`moteur-btp.js:308`, réplique `MoteurDevisBtp.cs`) | Voir Q7 |
| **Prix d'une tranche** (e2e) | **À confirmer** : la colonne PV affiche `lig_pv` d'un titre qui a une quantité (`editeur-document.js`) ; la valeur est vide après rechargement | À reproduire d'abord ; écran ou calcul |
| **Révision de prix** (e2e) | Corrigée sans test (0fa8363c) | Test à plusieurs commandes |

## 3. Questions

| N° | Question | Options | Recommandation | Bloque |
| --- | --- | --- | --- | --- |
| **Q1** | M10 : salaires visibles dans la liste des salariés (le RH a le droit, décision B1225B Q4) | a) retirer les colonnes de la vue livrée ; b) masquer jusqu'à un clic tracé ; c) laisser | **a** : le plus simple ; l'ajout volontaire d'une colonne reste possible à qui a le droit | lot 9 |
| **Q2** | M14 : valider une seule journée | a) oui ; b) non, mais la fenêtre dit les jours et salariés qui seront validés | **b** : l'effet sur les jours à venir est d'abord à vérifier | lot 7 |
| **Q3** | M8 : facture fournisseur contestée | a) état « En litige » (motif, montant) sur le brouillon, visible en liste, qui bloque le paiement ; b) note seulement ; c) rien | **a** : nouvelles colonnes, donc un script `db/` | lot 8 |
| **Q4** | M4 : corriger une sortie de stock validée | a) « Corriger la sortie » : retour et nouvelle sortie liés, en un geste ; b) rien | **a** : aucune pièce validée n'est modifiée | lot 5 |
| **Q5** | M5 : règlement daté après aujourd'hui | a) confirmation ; b) refus | **a** : un chèque ou un virement peut être saisi d'avance | lot 6 |
| **Q6** | M16 : précédent et période sous « Cumul TTC » | a) les trois en TTC ; b) garder les HT et l'écrire ; c) les deux | **b** : la facture suivante se calcule en HT ; pas de nouveau calcul | lots 1 et 3 |
| **Q7** | M20 : PA affiché quand aucun prix d'achat n'est saisi | a) vide, avec l'explication dans la bulle ; b) grisé ; c) inchangé | **a** : calcul inchangé dans les deux moteurs | lot 6 |

Développement demandé le 31/12/2026 : les sept recommandations sont appliquées, faute de réponse contraire.

## 4. Lots

Lots 1 à 9 : `FAIT` le 01/01/2027, un commit par lot. Lot 10 : `FAIT` (§ 7). Aucun moteur de calcul n'est modifié.

| Lot | Partie | Contenu | Fichiers principaux | Dépend de | Critère de fin |
| --- | --- | --- | --- | --- | --- |
| **1** | Cœur, éditions | B1, M6, M16 (imprimé) | `src/LogiBTP.Api/Btp/EditionsBtp.cs`, `client/src/app/editions/modeles.js`, `db/191` régénéré | – | Test : 2ᵉ situation avec section, titre et sous-total, période de chaque ligne = somme de ses lignes (2 498,50 dans le cas de l'audit) ; imprimé relu |
| **2** | Module document | M1 | `modules/document/js/ui/panneaux.js`, test du module, scénario e2e clavier | – | Objet modifié, Tab, frappe dans le champ suivant : les deux valeurs sont gardées ; souris inchangée |
| **3** | Module document | M15, M16 (écran), prix d'une tranche | `DocumentService.cs`, `panneaux.js`, `editeur-document.js`, `personnalisation/fr.json` | 2 | Alerte présente après réouverture ; `metres-tranches-document` passe |
| **4** | Cœur, unités | M2, M3 | `bibliotheque/appel.js`, `stock/magasin.js`, route des articles du magasin | – | Demande de 200 PARP20 = 200 parpaings ; sortie de 10 plaques de BA13 convertie en unité de stock |
| **5** | Cœur, stock et chantier | M4 (Q4), M11, M12, M13 | `stock/magasin.js`, `fiches/fiche-structure.js`, `pages/planning.js`, `pages/rentabilite.js`, vue de liste | 4 | Sortie corrigée en un geste, stock juste ; lien absent hors portée ; consommation = 38,70 dans le cas de l'audit |
| **6** | Cœur, pièces de vente et règlements | M5 (Q5), M7, M9, M17, M20 (Q7) | `pages/reglements.js`, `Structure.cs`, `structure/structure.js`, `panneaux-btp.js`, `pages/liste.js`, colonne PA de la grille | 3 | Un test par repère ; règlement 2027 confirmé ; devis créé depuis un projet avec client et adresse |
| **7** | Cœur, terrain et pointage | M19, M14 (Q2) | `terrain/pointage-terrain.js`, `TerrainPointageBtp.cs`, page de synthèse | – | Journée du planning envoyée sans choisir le type ; message qui nomme le champ |
| **8** | Module document puis cœur | M18 ; M8 (Q3) en second commit | `TracabiliteDocument.cs`, onglet d'historique ; M8 : script `db/`, `SpecialisationReglementBtp.cs`, liste des factures | 3 | Changement d'objet et de prix lisible dans l'historique ; facture en litige non payable |
| **9** | Cœur, listes | M10 (Q1) | vues livrées (`client/scripts/generer-vues-liste.mjs`), `db/121` régénéré | – | Aucun salaire affiché à l'ouverture de la liste |
| **10** | Vérification | Test de la révision de prix à plusieurs commandes, compte `testeur`, e2e de l'audit § 8, documentation, `TODO.md` | `tests/LogiBTP.Calcul.Tests`, `e2e/` | 1 à 9 | Suites .NET, JS et e2e complètes |

Ordre conseillé : **1, 2, 4** (données fausses), puis 3, 6, 5, 7, 8, 9, 10.

## 5. SQL à appliquer (fait le 01/01/2027 sur `logibtp_demo` et `logibtp`)

Avant de lancer l'API de cette version : sans `1.32`, la lecture des pièces et des échéances échoue (colonnes absentes).

1. `db/1.31_liste_consommation.sql` (lot 5) ;
2. `db/1.32_facture_litige.sql` (lot 8) ;
3. rejouer `db/121` (lots 5, 8 et 9) et `db/191` (lot 1), dans cet ordre, après les deux précédents.

Une vue de liste ou un modèle déjà modifié par un utilisateur n'est pas remplacé : la colonne de salaire y reste, à retirer à la main.

## 6. Hors plan

- Gênes de l'audit (§ 6, environ 160 relevées) : par écran, après les séances B à F.
- Séances B à F de la campagne : non jouées. Leurs constats peuvent changer l'ordre des lots 5 à 9.
- Date « 1/1 » saisie le 31 décembre comprise 01/01 de l'année en cours : gêne, à traiter avec les dates.

## 7. Résultat (01/01/2027)

Suites .NET et JS sans échec. Sur `logibtp_demo` (scripts du § 5 appliqués) : tests sur base sans échec nouveau (deux déjà présents avant les
lots) ; scénarios e2e Chromium passés, dont `droits.spec.ts` après création du compte `testeur` (profil MOBILE). Contrôlés à l'écran : situation imprimée,
entête au clavier, litige et paiement refusé, historique détaillé, « Consommé », planning du chantier, liste des salariés.

Corrigé après ces essais : coordonnées du payeur en retard tant que le focus restait dans l'entête (effet du lot 2) ; tâches de paiement direct
et de relance jamais créées hors fuseau UTC (défaut antérieur).

Causes confirmées en cours de lot :

- **M6** : l'échéance de retenue s'ajoute au net à payer, déjà diminué d'elle ; reste exigible et retenue due sont deux colonnes.
- **M7** : « Accepté » avec une facture en brouillon est voulu (P17, P25 de `CONCEPTION-REGLES-DOCUMENTS.md`) ; inchangé.
- **M14** : « Valider la semaine » verrouille aussi les jours à venir, même vides ; règle inchangée, la fenêtre le dit.
- **Prix d'une tranche** : colonne PV redéfinie par le cœur sans le cas de la tranche ; le calcul était juste.

Comportements à connaître :

- **Litige** : bloque le paiement sans forçage ; l'imputation d'un avoir reste permise. Suit un nouvel indice, pas une copie ni un avoir.
- **« Consommé »** : réceptions, retours fournisseurs, sorties et retours du magasin ; ni factures ni avoirs fournisseurs.
- **Corriger la sortie** : refusé pour un article suivi par lot ou série, et après un retour du même bénéficiaire sur l'article.
- **PA non saisi** : un PA réellement égal au PV, sans coefficient, est aussi affiché vide (indiscernable après enregistrement).
