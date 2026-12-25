# Campagne T1223d : analyse des points non traités et questions

> Demande du 25/12/2026 : « Regarde pour faire l'analyse des points non traité ». Analyse seulement, aucun développement.
> Code relu : `main` au commit `4ce67ff` (après les PR #88, #89, #90). Sources : [audit](../../audits/usage-2026-12-24-T1223d.md),
> [plans 1 à 5](usage-t1223d.md), sections T1222a à T1223d du [TODO](../../../TODO.md).
>
> Chaque constat porte sa preuve : **lu** (cause trouvée dans le code), **mesuré** (navigateur ou API, base de test),
> **à rejouer** (cause non trouvée : ne pas coder avant d'avoir reproduit).
>
> 14 questions, dont 4 bloquantes (B). **Toutes répondues** (utilisateur, 25/12/2026 : « Ok pour les propositions lance le plan
> puis le dev ») : la recommandation est retenue partout. Plan : [usage-t1223d-6-restes.md](usage-t1223d-6-restes.md).

## 0. Ce qui change par rapport aux restes notés

| Point | Ce qui était noté | Ce que montre `main` |
| --- | --- | --- |
| S11-5 | « Non traité (droits) » | **Traité** par le plan 4 (lots 4 et 5) : bouton « Ajouter une ligne » (`pages/document.js:175`), fenêtre de validation des ordres (`documents/avertissements.js`, `resumeValidationOrdre`). Ce n'était pas un point de droits. |
| R7 Listes natives | Écrans à aligner | **Rien à faire** : les `<select>` restants sont affichés en combos du socle (`application.js`, `activerCombos`). 0 liste native visible sur 150 adresses. |
| R8 Dates | Dates AAAA-MM-JJ | 0 date brute sur les 150 adresses (données de test). Fiches et pièces non relevées. |
| Habilitations absentes de la cloche | Défaut supposé | La notification existe (`NotificationsBtp.cs`, `SourceHabilitations`), adressée au responsable de service, sinon aux administrateurs ; **pas à la RH**. Voir Q9. |
| « Réalisé » différent entre liste et détail (CH-2026-111) | Erreur de calcul supposée | Même calcul des deux côtés : 0 écart sur les 27 chantiers de la base de test. 22 165,47 = 22 851 × 0,97 : la colonne « Réalisé » ignore les postes de pied, voulu dans `liste.js` (Q15 de Rentabilité). Une remise de pied de 3 % est donc l'explication probable, non vérifiée sur CH-2026-111. **Défaut de libellé**, voir Q7. |
| Période d'export de la paie | Mauvaise période | Semaines entières du mois (`semainesDuMois`) : voulu. Il manque une phrase à l'écran. |
| Aucune entrée SAV au menu | Absente | Deux entrées existent, dans deux menus : « Équipements installés » sous Bibliothèque, « Interventions SAV » sous Exécution. Voir Q8. |
| `fiches-lignes-documents` | Échoue sur la colonne Type | La colonne Type fonctionne. L'échec vient de la cellule suivante, « Libellé » : **défaut du scénario** (§ 1). |
| Fenêtre d'achat sans TTC ni chantier | Gêne S8 | Traité (plan 3). |

## 1. Tests en échec

Les cinq ont été relancés et échouent encore. **Quatre causes sur cinq sont dans les tests** ; la cinquième est un comportement de l'application.

| Test | Cause | Correction |
| --- | --- | --- |
| `IntegrationPostgresTests.Lots_par_cle_identiques_au_js` | lu : le jeu commun `02_requete.json` a un cas sur `embauche_le`, colonne que la table et la source du test C# n'ont pas | Ajouter la colonne au test |
| `IntegrationPostgresTests.Agregats_identiques_au_js` | lu : le cas « colonne inconnue : refusée » attend une erreur ; le test C# des agrégats ne lit pas la clé `erreur` | Vérifier le code d'erreur attendu |
| `RelancesBtpTests.Devis_en_mode_tache…` | mesuré : attend l'échéance du 08/11/2026 (jour fixe du test), obtient la date réelle. Échoue tous les autres jours | Comparer au jour réel, ou injecter le jour dans l'envoi |
| e2e `fiches-lignes-documents` | mesuré : la ligne est cherchée par son libellé ; dès que l'éditeur du libellé s'ouvre, ce texte n'est plus dans la ligne et le test la perd. De plus, le nettoyage est un test : un passage interrompu laisse le style « gras » et fausse le suivant | Repérer la ligne par `data-id` ; nettoyage en `afterAll`. Les 6 cas suivants n'ont jamais été joués : d'autres écarts sont possibles |
| e2e `crm-notes`, « Relance » | lu : une tâche a pour responsable son auteur (`crm/crm.js:105`), même quand un service est ensuite choisi : elle n'est donc pas « à prendre » | **Comportement de l'application** : voir Q3 |

S'y ajoute `crm-notes`, « Salarié d'une agence » (échec connu ; le rejeu du 25/12 n'est pas allé au bout) : l'infobulle du
socle retire l'attribut `title` pendant le survol ou le focus (`infobulle.js:92`), et un champ dont `title` est le seul nom devient
anonyme pour un lecteur d'écran. **Vrai défaut**, une correction dans le socle.

## 2. Défauts confirmés, sans question

Cause trouvée ; correction courte et sans choix à faire.

| # | Point | Preuve | Correction |
| --- | --- | --- | --- |
| D1 | Recherche de la bibliothèque : Entrée tapée vite insère la mauvaise ligne | lu : la recherche part après 250 ms et Entrée prend l'ancien résultat (`bibliotheque/appel.js:551` et `:568`) | Entrée attend la recherche en cours ; ignorer une réponse dépassée |
| D2 | « GEN:PARP20 » introuvable | mesuré : 0 résultat, contre 1 pour « PARP20 » | Lire le préfixe de bibliothèque dans la recherche |
| D3 | Envoyer, Validé par le tiers, Rejeter sans droit VALIDER | lu : affichage selon les dates seulement (`pages/document.js:789-792`) ; le serveur refuse ensuite (droit VALIDER) | Griser avec le motif, comme au plan 1 |
| D4 | « Modifications non enregistrées » : Entrée quitte et perd la saisie | lu : `PageBase.confirmer` sans `danger`, focus sur « Quitter » (`application.js:57`) | Focus sur « Annuler » |
| D5 | « Raccourcis » ne se ferme pas par Échap depuis la grille | lu : touche écoutée dans la fenêtre seulement (`aide-memoire.js:70`) | Écouter au niveau de la page |
| D6 | Lot d'inventaire validé sans confirmation, alors que supprimer et annuler la demandent | lu : `stock/inventaires.js:131` | Confirmation avec nombre d'articles et valeur des écarts |
| D7 | Stock valorisé : « de tous les lieux » alors qu'un lieu est filtré ; « Valeur d'inventaire » 0,00 sans prix d'inventaire | lu : texte fixe ; total des valeurs vides affiché 0 (`etat-valorise.js:73`) | Texte selon le filtre ; vide plutôt que 0 |
| D8 | Demande d'acompte : ligne sans unité | lu : `Acomptes.cs:134` ne pose pas d'unité | Unité forfaitaire |
| D9 | Bon SAV : « Bon envoyé » puis « Courriel non envoyé » | lu : le premier message ne regarde pas l'envoi (`terrain-sav.js:225`) | « Envoyé » seulement si l'envoi a réussi |
| D10 | Imputation : « 15.12 au plus » | lu : format sans langue (`ServiceReglement.cs:259`) | Montant au format français |
| D11 | `REMISE_MAX` signale une ligne d'une tranche en option | lu : type de prix de la ligne seule (`SpecialisationBtp.cs:432-440`) | Remonter aux parents |
| D12 | Doublon de devis : « copie à supprimer ? » désigne parfois l'original | lu : tout brouillon voisin est appelé copie (`SpecialisationBtp.cs:373`) | Texte neutre : « autre devis voisin » |
| D13 | Approvisionnement : dépôt oublié au retour ; « Aucun tarif principal » sans dire quoi faire (S12-4) | lu : `approvisionnement.js:32` prend le premier dépôt | Garder le dépôt sur le poste ; lien vers les tarifs de l'article |
| D14 | Comparatif des offres sans unité ni délai | lu : `pages/consultation.js:38-54` | Ajouter l'unité ; le délai dépend de Q11 |
| D15 | Responsables en cache toute la session | lu : `execution/execution.js:28-30` | Relire après création d'un salarié |
| D16 | Règlement sans aucune répartition enregistré sans alerte | lu : `pages/reglements.js:219-229` | Confirmation avec le montant non pointé |

## 3. Unité de l'interface : mesures

Relevé sur 150 adresses des menus (1 440 px, administrateur) : 61 listes générées, 89 pages « maison ».

| Critère | Mesure | Effort |
| --- | --- | --- |
| R15 Taille du titre | 80 pages à 19,2 px, 1 à 18,4 px. **Corrigé le 25/12** : les « 69 pages à 28 px » étaient une erreur de mesure (titre masqué, réservé aux lecteurs d'écran, sur les listes, le planning et le terrain) | Rien à faire |
| R3 Bouton de création | 11 listes sur 61 disent « Document ▾ » ou « Ordre ▾ » (factures, situations, livraisons, stock, réservations, ordres) | Petit |
| R3 Enregistrer | 1 à 4 boutons « Enregistrer… » selon la page de paramétrage | Moyen : voir Q2 |
| R5 Recherche | 63 pages maison sur 89 sans champ de recherche. Beaucoup n'en ont pas besoin (formulaires) ; les tableaux longs : règlements, marchés à facturer, rentabilité, prévisionnel, inventaires, habilitations | Moyen : voir Q2 |
| R16 Fermer | 72 pages maison sur 89 sans « ✕ Fermer » | Moyen : voir Q2 |
| R13 Statut | Texte simple dans l'entête de pièce, pastille dans les listes (constat de l'audit, non remesuré) | Petit |
| R2, R4, R11, R12, R18 | Absents du TODO jusqu'ici : vocabulaire (« Recharger / Actualiser / Rafraîchir »), icônes en double, codes bruts, auteurs affichés par leur identifiant | Voir Q12 |

R1, R8, R9, R14 et R17 ont été traités par les plans 2 et 5. R10 : D4 ci-dessus ; restent les boutons « OK » de Copier et Transformer.

## 4. À rejouer avant tout développement : résultats du 25/12/2026

| Point | Résultat |
| --- | --- |
| S7-3, deux prix après Ctrl+← | **Reproduit et corrigé.** Un ouvrage de la bibliothèque placé dans un ouvrage en prend les coefficients et les gardait en ressortant. Ses propres coefficients sont maintenant gardés sur la ligne et rendus à la sortie (`regles.js`) |
| S7-4, métré au clavier | **Reproduit et corrigé.** Le curseur s'ouvrait en tête de script : la frappe partait dans le commentaire. La valeur renvoyée est sélectionnée à l'ouverture ; quitter un métré en erreur le dit. La saisie partie dans « Coefficient de perte » ne s'est pas reproduite |
| S7-7, ouvrage à 0,0000 | Déjà traité par le plan 5 (`controlerComposition`) |
| S10-9, rentabilité de CH-2026-003 | **Reproduit au centime et corrigé** (budget 10 565 pour 8 348). La situation reprise après un avoir n'était plus reliée à sa commande : sa facture (2 217) s'ajoutait au budget comme « sans commande ». Vaut pour les situations reprises à partir de maintenant ; les anciennes gardent leur budget faux. « Acompte payé 0,00 » : voulu, la colonne compte les règlements pointés sur le reçu |
| RT-1, ligne enfant au niveau du titre | **Reproduit et corrigé.** Après Entrée sur le titre, le curseur est sur la ligne du dessous : Alt+Entrée créait la ligne à côté d'elle |
| RT-1, clavier perdu après une insertion | Non reproduit (F3 et code saisi, frappe rapide et lente) |
| Premier caractère perdu après Entrée | Corrigé au lot 2 |
| `ordres-demandes`, « Nacelle » | Non reproduit : 2 passages verts. Les échecs vus venaient des scénarios (auteur affiché par son nom, « Rien à enregistrer »), corrigés |
| Coordonnées du client remplacées par celles du contact | Voulu pour le courriel et le téléphone (`ContactsDocument.cs`) ; l'adresse reste celle du client. Pièce de l'audit non relue |
| TS2026-00060 à 0 ; M6, N5 (CF2026-00105) ; DV2026-00198 | **Non rejoués** : pièces du poste |

Les autres gênes du TODO n'ont pas été relues une à une : elles restent listées par zone et sont à vérifier en ouvrant le lot de leur zone.

## 5. Voulu, à ne pas changer

- Situation qui garde « Reste à facturer » après facture : à expliquer à l'écran, le calcul est voulu (cumul).
- Reste d'une commande qui compte les réceptions en brouillon (RT-N3) : voulu, l'écran distingue déjà les brouillons à la réception.
- Suppression d'un brouillon refusée au profil SAISIE (S8-8) : droit SUPPRIMER.
- SI2026-00026 et 00027 : retenue sur le HT figée à la validation ; se corrige par avoir.
- Transformer, supprimer, dévalider pour le magasinier : soumis au profil (T1223c, lot 6).

## 6. Questions

**Q1 (B). Par quoi commencer ?**
a) Tests, puis défauts D1 à D16, puis le reste. b) Unité de l'interface d'abord. c) Nouvelle campagne d'abord, puis développement.
*Recommandation : a.* Les tests verts protègent la suite ; D1 insère un mauvais article dans un devis et D4 fait perdre une saisie.

**Q2 (B). Jusqu'où unifier les 89 pages « maison » ?**
a) En-tête commun seulement : titre, action principale, ✕ Fermer. b) a, plus recherche, tri et compteur sur les tableaux longs (règlements,
marchés à facturer, rentabilité, prévisionnel, inventaires, habilitations). c) Tout refaire en listes générées.
*Recommandation : b.* c touche aussi les vues SQL et le paramétrage pour un gain faible.

**Q3 (B). Tâche dont on choisit le service : qui est responsable ?**
Aujourd'hui l'auteur reste responsable, donc personne du service ne voit la tâche « à prendre ».
a) Choisir un service vide le responsable, s'il n'a pas été choisi à la main. b) Rien ne change, le scénario est adapté.
*Recommandation : a.*

**Q4 (B). « Nouveau » crée une pièce aussitôt (colisage, demande d'approvisionnement, devis vides) ?**
a) La pièce n'est créée qu'au premier enregistrement. b) Elle est créée, puis retirée à la fermeture si rien n'a été saisi.
c) Rien ne change. *Recommandation : b.* a demande de revoir toute la création (onglets, verrou, pièces jointes).

**Q5. « Enregistrer » sans modification augmente la version ?**
a) Ne rien envoyer et dire « Rien à enregistrer ». b) Rien ne change. *Recommandation : a.*

**Q6. Alt+Entrée et Ctrl+Entrée pendant la saisie d'une cellule ?**
a) Valider la cellule, puis insérer la ligne. b) Sans effet, comme aujourd'hui. *Recommandation : a.* Échap continue d'annuler la saisie.

**Q7. Rentabilité : colonne « Réalisé » et marge dans la liste ?**
a) Renommer en « Réalisé hors postes de pied » et ajouter une colonne de marge. b) Inclure les postes de pied dans le réalisé.
*Recommandation : a.* b change les factures à établir et les produits constatés d'avance.

**Q8. Où mettre le SAV ?**
a) Un groupe « SAV » dans Exécution avec les interventions et les équipements, et un onglet « SAV » sur la fiche client. b) Un menu SAV à part.
*Recommandation : a.*

**Q9. Qui reçoit l'alerte des habilitations ?**
a) Le responsable de service et les membres du service RH. b) Le responsable seul, comme aujourd'hui. *Recommandation : a.*

**Q10. Provenance d'une ligne de devis (achat, stock, sous-traitance ; S11-2) ?**
a) Pastille calculée : nature de la ligne et gestion en stock de l'article. b) Champ saisi sur la ligne. c) Rien.
*Recommandation : a.* Aucun SQL, pas de saisie en plus.

**Q11. Achats : dernier prix négocié et délai ?**
a) Les montrer à la saisie (infobulle et bouton « Reprendre ») sans changer le prix proposé. b) Le dernier prix du fournisseur devient le prix proposé.
*Recommandation : a.*

**Q12. Vocabulaire unique (R2) ?**
Proposition : « Actualiser » (relire), « Annuler » (abandonner), « Défaire / Refaire » (Ctrl+Z / Ctrl+Y), « Paramétrage de… » partout,
auteur par son nom. a) Oui. b) Vous envoyez vos mots. *Recommandation : a.*

**Q13. Marché facturé et réceptionné, toujours « En cours » ?**
a) Proposer « Solder le marché » sur la fiche. b) Le solder automatiquement. c) Rien. *Recommandation : a.* La retenue reste à libérer après la réception.

**Q14. Verrou d'une pièce laissée ouverte (TS2026-00063) ?**
Aujourd'hui sans expiration ; un administrateur la déverrouille.
a) Libérer après 12 h sans activité. b) Rien ne change. *Recommandation : a.* La version de la pièce protège déjà d'un écrasement (409).

## 7. Découpage proposé (repris et détaillé dans le plan 6)

| Lot | Contenu | Zone | Dépend de |
| --- | --- | --- | --- |
| 1 | Cinq tests en échec, nettoyage des scénarios | tests | Q3 |
| 2 | Infobulle et nom des champs, focus de « Quitter », Échap de « Raccourcis », Alt+Entrée en saisie | socle | Q6 |
| 3 | Recherche de la bibliothèque : Entrée, préfixe | module Bibliothèque, puis cœur | – |
| 4 | Pièces : droits du cycle de vie, enregistrement sans modification, brouillon vide, verrou | module Document, puis cœur | Q4, Q5, Q14 |
| 5 | Ventes : unité de l'acompte, `REMISE_MAX`, message de doublon, marché à solder | cœur | Q13 |
| 6 | Achats et règlements : imputation, règlement non réparti, comparatif, dernier prix | module Règlement, puis cœur | Q11 |
| 7 | Stock : inventaire, stock valorisé, approvisionnement | client | – |
| 8 | Exécution et SAV : responsables en cache, provenance, menu et onglet SAV, courriel du bon | cœur | Q8, Q10 |
| 9 | RH et Rentabilité : alerte des habilitations, « Réalisé », marge | module Rentabilité, puis cœur | Q7, Q9 |
| 10 | Unité, partie 1 : taille des titres, boutons de création, pastille de statut, vocabulaire | modules Liste et Planning, puis cœur | Q12 |
| 11 | Unité, partie 2 : en-tête commun des pages maison | socle, puis client | Q2 |
| 12 | Unité, partie 3 : recherche, tri et compteur des tableaux longs | client | Q2, lot 11 |
| 13 | Points à rejouer (§ 4), en commençant par S7-3, S7-4 et S7-7 ; correction si reproduit | selon le résultat | – |

Aucun script SQL n'est prévu à ce stade.
