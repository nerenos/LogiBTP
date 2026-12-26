# Analyse de la campagne d'usage B1225B (25-26/12/2026)

> Audit : `documentation/audits/usage-2026-12-25-B1225B.md` et ses captures (poste, non suivis par git).
> Analyse faite le 26/12/2026 sur le code de `main` (7926497, PR #92 fusionnée) et de la PR #93 (ouverte, branche
> `claude/project-thread-ns2dow`). Aucun code modifié.

## 0. Version testée et ce qui est déjà couvert

- La version testée n'est pas notée. Le poste est sur `main` à 7926497 (PR #92). Les sorties du Magasin à 0,00 (M23),
  corrigées par la PR #93 (N7), indiquent une version **sans la PR #93**. Hypothèse retenue : main avec #92.
- **PR #93 toujours ouverte**, à fusionner avant toute correction de cette campagne. Elle couvre en partie :
  - M23 (pièces de sortie du Magasin à 0,00) : lignes au PMP (N7). Reste la consommation sur la fiche chantier.
  - M11 (client du chantier non repris) : « Reprendre » pose le client du chantier sur une pièce de vente sans client (N3).
    Reste la création depuis une liste filtrée par projet ou chantier.
  - G21 (règlement négatif) : refus sans avoir pointé (Q4).
  - G26 en partie : fenêtres de 403 empilées (N10, facturation électronique seulement).
- **Rien de cette campagne n'est corrigé dans main** au-delà de la PR #92 (marchés de vente seuls sur la fiche chantier :
  peut expliquer une partie de G23, « Reste à facturer 412 500 € », si db/1.17 n'était pas sur la base testée).
- La campagne B1225A citée par le rapport n'est ni dans le dépôt ni sur le poste : ses rappels (M1, M2, M3, G1, G4) n'ont
  pas pu être relus.

## 1. Synthèse

| Urgence | Nombre | Repères |
| --- | --- | --- |
| **U1 – Données fausses ou envoi non voulu** (à faire d'abord) | 10 | B1, M1, M9, M10, M12, M13, M14 + G15, M28, G18, B2 |
| **U2 – Statuts, circuits et chiffres trompeurs** | 14 | M2, M3, M4, M5, M6, M7, M8, M16, M17, M18, M19, M21, M24, M26 |
| **U3 – Saisie plus lente, information absente** | 7 + gênes | M11, M15, M20, M22, M23 (reste), M25, M27, G1–G26 |

Déjà connus ou tranchés : **M2** (TODO R13 et restes du plan 3, T1223c M11), **M3/M4** (T1222a Q16 = réponse à la
note, sans code), **M5** (TODO « widget Mes tâches à contrôler »), **M6** (choix T1223a : PV imposé sans PA compté
« sans PA »), **M10** (TODO, gêne T1223d « coefficient de remise pris pour un pourcentage »), **M17** (TODO M6/N5
de T1223c, jamais rejoué : la cause est trouvée ici), **M22** (TODO T1222a « quantité 1 du magasin »), **G2** (TODO
« client et montant absents de la fenêtre de validation »), **G14** (TODO S8-7 date abrégée), **G16** (TODO
suppression d'un brouillon), **G13** (TODO dates). **M1** applique une décision : RFE Q23 (a), émission automatique à
la validation, active par défaut.

## 2. Urgence 1 – données fausses ou envoi non voulu

### Pointage et terrain

| Repère | Cause vérifiée dans le code | Correction proposée |
| --- | --- | --- |
| **B1** heures en double | Le bouton « Enregistrer la journée » reste actif pendant l'envoi (`client/src/app/terrain/pointage-terrain.js:164`, `enregistrer()` l. 320). Le serveur garde, par conception, un pointage que l'appareil ne connaît pas (`connus`) : le second `PUT` à `id: null` ajoute donc une ligne à côté de celle créée par le premier (`src/LogiBTP.Api/Btp/TerrainPointageBtp.cs:247-320`). | Client : bouton inactif pendant l'envoi (et le mode hors ligne). Serveur : une ligne nouvelle identique (même tâche ou chantier, type, minutes) à un pointage du jour créé par le même compte dans la minute est ignorée, ou une clé d'envoi unique par journée. Test : deux `PUT` identiques = une ligne. |

### Saisie des pièces (module Document et grille du socle)

| Repère | Cause vérifiée | Correction proposée |
| --- | --- | --- |
| **M9** saisie perdue dans l'entête | `rendreEntete` (`modules/document/js/ui/panneaux.js:99`) ne se protège qu'en testant le focus dans la zone. Au clic sur un autre champ, l'événement `change` part au `blur`, quand le focus n'est plus nulle part : l'entête est redessiné (`innerHTML`) et le champ cliqué remplacé. Même défaut que N12 (équipes) corrigé dans la PR #93. | Appliquer la valeur sans redessiner l'entête (comme N12), ou redessiner après coup en rendant le focus et la sélection au champ visé. |
| **M10** « Remise × » : 5 multiplie le prix | Voulu par le modèle : `lig_coef_remise` est un coefficient (`moteur-document.js:531`). Rien ne borne la saisie. | Voir **Q7** : saisie en % (coefficient calculé), ou alerte au-delà de 1. |
| **M12** la frappe s'ajoute à la valeur | Entrée valide puis **ouvre déjà la saisie** de la cellule du dessous (`socle/js/src/ui/grille.js:709`) ; la flèche bas reste dans le champ, et la valeur n'est pas sélectionnée. | Valeur sélectionnée quand la saisie s'ouvre par descente ; flèche bas en saisie = valider et descendre. |
| **M13** signe moins perdu, cumul négatif accepté | « - » est le raccourci « replier » de la grille (`socle/js/src/ui/raccourcis.json:22`), pris avant la frappe directe (`grille.js:829-845`) : -10 donne 10. Aucun contrôle de cumul négatif dans les moteurs (`moteur-document.js:307-376`). | « - » ouvre la saisie sur une cellule numérique éditable. Règle miroir JS/C# (`MoteurDocument`) : cumul négatif refusé (**Q10**), avec un cas dans les jeux du module. |
| **M14 + G15** champs modifiables en lecture seule ou sur pièce validée | Les champs fixes de l'entête (objet, date, références, `panneaux.js:112-117`) n'ont ni `disabled` ni `readOnly`, alors que zones et combos les ont (l. 164-207). | Griser ces champs quand `editeur.fige` ou `magasin.lectureSeule`. |
| **G18** situation : marché d'un autre chantier présélectionné | Non lu en détail (fenêtre de nouvelle situation). Risque de facturer le mauvais marché. | Ne présélectionner qu'un marché du chantier filtré ; sinon aucun. |

### Facturation électronique

| Repère | Cause vérifiée | Correction proposée |
| --- | --- | --- |
| **M1** la validation dépose la facture | Décision RFE Q23 (a) du 09/11 : option société « émission automatique à la validation », vraie par défaut (`src/LogiBTP.Api/Btp/EnvoiFactureBtp.cs:95`, `:172`). La case « Envoyer plus tard » existe, dans un panneau de l'entête (`panneaux-btp.js:411`). La fenêtre de validation ne le dit pas. | Ligne dans la fenêtre de validation : « La facture partira aussitôt vers la plateforme {{nom}} » avec la case « Envoyer plus tard ». **Q1** : garder l'automatique par défaut ? |

### Droits RH

| Repère | Cause vérifiée | Correction proposée |
| --- | --- | --- |
| **B2** RH sans salaire ni données privées | Le profil RH livré par db/1.12 (plan 1 de T1223d) n'a que `pointage` et `pointage/repas` : pas l'action CONFIDENTIEL sur la fiche salarié (`ServiceFiche.cs:246`). Le masquage est donc voulu par le code, pas par le métier. | Mineure `db/` qui ajoute CONFIDENTIEL (consultation tracée par `journal_confidentiel`) au profil RH s'il n'a pas été modifié ; message « non autorisé » qui nomme le droit à demander. **Q4**. |
| **M28** coût annuel à 0 au lieu de masqué | La colonne calculée `cout_annuel` (`db/121`, vue 4) lit `salaire_brut`, masqué (valeur nulle) : la formule rend 0. | Module Liste : une colonne calculée qui cite une colonne confidentielle est masquée elle aussi (`ConstructeurRequete`). |

## 3. Urgence 2 – statuts, circuits et chiffres trompeurs

### Validation et statuts

| Repère | Cause vérifiée | Correction proposée |
| --- | --- | --- |
| **M2** « Envoyé » après simple validation | Cycle P17 : sans règle APPROBATION, valider pose `ent_envoye_le` (`DocumentService.cs:667-672`) ; la règle VALIDATION_TIERS vaut vrai par défaut (`RegleDocument.cs:36`), sauf reprise d'avancement, reçu d'acompte et stock (`db/178`, `db/307`). Le statut est alors ENVOYE (`f_document_statut`, `modules/document/db/1.4_solde_ligne.sql:9`). La transformation pose ensuite `ent_valide_tiers_le` d'office, sans historique (`TransformationService.cs:373`) : retour à « Validé ». ST2026-00051 « Validé » direct : à rejouer. | **Q2** : VALIDATION_TIERS à faux pour réceptions, factures, avoirs et situations (mineure, comme db/307) ; libellé du statut VALIDE d'un devis « Accepté » ; ligne d'historique « Accepté par transformation ». |
| **M3** pas de refus d'un devis ; ancienne demande ouverte | Décision T1222a Q16 (a) : le renvoi passe par une réponse à la note, sans code. L'usage montre que ce n'est pas trouvé. La nouvelle demande ne ferme pas l'ancienne. | **Q3** : bouton « Renvoyer pour correction » sur la tâche (motif obligatoire, tâche rendue au demandeur et close) ; une nouvelle demande sur la même pièce ferme la précédente. |
| **M4** « Répondre » sans destinataire ni objet | Même circuit (Q16 a). La réponse ne reprend ni l'auteur ni l'objet. | Réponse préremplie : destinataire = auteur, objet « Re : … » ; avertissement si aucun destinataire. |
| **M5** nouvelles demandes absentes de « Mes tâches » | Tri par échéance croissante, échéances vides en dernier, 8 lignes (`ServiceCrm.cs:219`, `widgets.js:30`) : les vieilles tâches en retard prennent toute la place. | Tri : non lues et récentes d'abord (ou échéance puis création décroissante), nombre total dans le titre, lien « Toutes (n) ». |
| **M6** PA = PV, marge 0,00 | Ligne à PV imposé sans PR : PA = PR = PV (`client/src/calcul/moteur-btp.js:726`, miroir C#). Le pied la compte « sans PA » (choix T1223a), l'onglet des coefficients affiche 0,00. | Afficher « non calculable » au lieu de 0,00 dans l'onglet ; alerte à la validation « n lignes sans prix d'achat ». Garder le calcul (parité JS/C#). |
| **M7** projet resté « En cours de chiffrage » | Aucun code ne change `prj_statut` (champ manuel, `db/160`). | **Q5** : passer le projet à « Obtenu » quand un devis rattaché est accepté (ou le proposer). |
| **M8** retenue de 5 % proposée | Valeur en dur `value="5"` (`client/src/app/structure/marche-commande.js:85`). | Taux du devis ou de la commande, sinon 0 (**Q6**) ; champ en haut de la fenêtre. |
| **M26** devis refusé au chef d'équipe : éditeur vide puis écran blanc | Non reproduit dans le code : le 403 de `GET /api/documents/1996` laisse la page document à moitié montée. Proche de N1 (routeur, PR #92). | Page « Accès refusé » durable avec retour, au lieu de l'éditeur. À rejouer sur main. |

### Vente (situations, marchés)

| Repère | Cause | Correction proposée |
| --- | --- | --- |
| **M16** deux « Reste à facturer » | Libellé commun à deux calculs justes (situation et marché). | Situation : « À facturer sur cette situation ». |
| G19, I1, I2 | Avancement à 150 % enregistré sans rappel ; reste à payer et retenue absents du marché. | Rappel à la validation ; indicateurs sur la fiche marché. |

### Achats et stock

| Repère | Cause vérifiée | Correction proposée |
| --- | --- | --- |
| **M17** « À recevoir 5 », « Reste 0 », « Soldé ✔ » | Deux relations sur la même ligne : « Reste » et « Solde » parlent de la **demande d'origine** (DAP → commande, `editeur-document.js:1385-1420`), « À recevoir » de la réception (`editeur-btp.js:303`). C'est le M6/N5 de T1223c, enfin reproduit. | Sur une commande fournisseur validée : masquer « Reste / Solde » vis-à-vis du parent, ou les titrer « Reste de la demande » ; statut et pastille « Livrée en partie » dans la liste. |
| **M18** facturé > livré sans alerte | QUANTITE_DEPASSEE n'est contrôlée qu'à la **validation** (`DocumentService.cs:795`) ; la grille ne la montre que dans la colonne « Reste » (excédent), hors écran. | Avertissement dès l'enregistrement (compteur ⚠ et colonne Alerte). |
| **M19** n° du BL repris comme référence fournisseur | La transformation duplique tout l'entête (`TransformationService.cs:73-83`), `ent_reference_externe` compris. | Vider la référence externe quand la cible est une facture ou un avoir d'achat ; recherche de la liste des factures étendue à cette colonne. |
| **M21** « les quantités entrent en stock » sur une livraison chantier | Texte fixe par type (`fr.json:6609`, `avertissements.js:70`). | Message selon le dépôt : « livrées sur le chantier, sans entrée en stock ». À confirmer (le chantier ne tient pas de stock). |

### Pointage

| Repère | Cause | Correction proposée |
| --- | --- | --- |
| **M24** synthèse sans écart ni commentaire | Le serveur renvoie le commentaire (`ServiceSynthese.cs:109`) ; la synthèse (`pages/pointage.js:533`) n'affiche que les totaux. | Écart « +1:00 » au prévu et commentaire en infobulle ou en ligne ; libellé « Valider la semaine ». |

## 4. Urgence 3 – confort et informations manquantes

| Repère | Thème | Cause / état | Correction proposée |
| --- | --- | --- | --- |
| **M11** | Vente | « Nouveau » d'une liste filtrée ne passe pas le filtre à la pièce ; « Reprendre » corrigé par #93 (N3) | Passer projet / chantier du filtre à la création, client du chantier |
| **M15** | Document | L'historique garde l'état **avant** l'action (`DocumentService.cs:465`, `636`, `833`) | Afficher l'état après (version suivante) et la liste des champs changés |
| **M20** | Achats | DAP (exécution) → commande : le marché est vidé car le rôle du tiers change (`SpecialisationBtp.cs:1199-1201`) ; le prix de la demande est gardé, le tarif du fournisseur choisi n'est pas réappliqué | **Q8** marché ; tarif du fournisseur appliqué au choix du fournisseur, ou écart signalé |
| **M22** | Stock | Déjà au TODO (T1222a) | Contenu sélectionné à l'entrée ; unité affichée |
| **M23** | Stock | Valeur de la pièce corrigée par #93 (N7) | Consommation du chantier sur sa fiche |
| **M25** | Planning | Début proposé le lendemain sans tenir compte du calendrier ; non localisé dans le formulaire | Prochain jour ouvré (**Q9**) ; aperçu avec début et fin |
| **M27** | Droits | Liste des salariés de tous les services dans la saisie des pointages du chef | **Q4** |

Gênes, regroupées (à traiter par lots d'écran, après U1 et U2) :

- **Validation** : G1 (Valider sous la flèche), G2 (fenêtre sans client ni montant, TODO), G3 (« validation demandée » invisible sur la pièce), G4 (échéance), G5 (brouillon désigné par son id), G6 (« Nouveau marché » coché d'office), G7 (accord du client sans date).
- **Pièces** : G8 (Entrée dans les listes de choix, déjà B1225A), G9 (colonnes hors écran à 1440 px, TODO R15), G10 (unités m²/m2, vocabulaire de vente sur les achats), G11 (balises HTML dans le libellé), G12 (intervenants du marché sur une commande), G13 (date en UTC après minuit), G14 (dates abrégées, TODO), G16 (suppression d'un brouillon, TODO), G17 (aperçu et courriel sans PDF ni destinataire).
- **Règlements** : G20 (référence en double), G21 (messages de refus), G22 (solde du client collé).
- **Chantier, stock, terrain** : G23 (fiche chantier pauvre ; 412 500 € peut venir d'une base sans db/1.17), G24 (Magasin, réception), G25 (terrain : type à rechoisir, retrait sans confirmation), G26 (écrans refusés proposés au chef d'équipe).
- **Idées** I1–I9 : au TODO, sans lot.

## 5. Questions à trancher

| N° | Question | Recommandation |
| --- | --- | --- |
| Q1 | M1 : garder l'émission automatique à la validation par défaut ? | Oui (décision Q23), mais annoncée dans la fenêtre de validation avec la case « Envoyer plus tard ». |
| Q2 | M2 : quelles pièces attendent une validation du tiers ? | Devis, commandes client et fournisseur seulement ; réceptions, factures, avoirs, situations : non (mineure). Statut VALIDE du devis libellé « Accepté ». |
| Q3 | M3 : un vrai « Renvoyer pour correction » ? | Oui, sur la tâche de validation : motif, tâche rendue et close, ancienne demande fermée par la nouvelle. |
| Q4 | B2, M27 : RH voit salaire et données privées (tracé) ? Chef d'équipe limité à ses équipes ? | Oui pour le RH (CONFIDENTIEL, journal) ; chef d'équipe limité à ses équipiers. |
| Q5 | M7 : projet « Obtenu » automatique à l'accord d'un devis ? | Oui, avec la date de décision. |
| Q6 | M8 : retenue par défaut à la création du marché ? | Celle du devis ou de la commande, sinon 0. |
| Q7 | M10 : remise saisie en % ? | Oui : colonne « Remise % », coefficient calculé ; le coefficient reste dans la vue complète. |
| Q8 | M20 : le marché de vente suit-il la commande fournisseur issue d'une demande ? | Oui, quand la demande porte un marché (imputation du chantier). |
| Q9 | M25 : début proposé = prochain jour ouvré du calendrier ? | Oui. |
| Q10 | M13 : cumul d'avancement négatif refusé ou averti ? | Refusé (aucun cas légitime) ; période négative gardée (correction). |

## 6. Plan proposé, sans lancement

1. Fusionner la PR #93, rejouer M23 et M11.
2. Lot U1-a : B1 (client + serveur, test). Lot U1-b : grille et entête (M9, M12, M13 côté clavier, M14 + G15). Lot U1-c : M1 (fenêtre). Lot U1-d : droits RH (B2, M28) après Q4.
3. Lots U2 par thème : statuts et circuit (M2, M3, M4, M5, M26) après Q2 et Q3 ; marge et vente (M6, M7, M8, M16) ; achats (M17, M18, M19, M21) ; pointage (M24).
4. U3 et gênes : par écran, après une nouvelle campagne sur la version corrigée.

Non vérifié : G18 et M25 (formulaires non lus en détail), M26 (à rejouer), ST2026-00051 sans passage par « Envoyé ».

## 7. Réalisé le 26/12/2026 (« lance le dev » : recommandations Q1 à Q10 retenues)

Branche `claude/project-thread-vb02b6`, un commit par groupe :

- **U1** : B1 (bouton désactivé pendant l'envoi, renvoi identique de moins de 2 min ignoré par le serveur), M9 (entête non redessiné
  sous le pointeur), M12 (flèches haut et bas valident la cellule), M13 (« - » ouvre la saisie d'une cellule numérique ;
  `AVANCEMENT_NEGATIF` dans les deux moteurs, cas `22_avancement_negatif.json`), M14 + G15 (pièce figée en lecture seule),
  M10 (remise en % par défaut), M1 + G2 (client, montant et émission FE rappelés à la validation), B2 (`db/1.18` : RGPD au profil RH
  sur les salariés), M28 (formule calculée sans sa colonne source : vide).
- **U2 statuts et circuit** : M2 (`db/1.19` : VALIDATION_TIERS faux pour réceptions, retours, factures et avoirs reçus), M3
  (ancienne demande close à l'enregistrement de la nouvelle ; « Renvoyer pour correction » avec motif), M4 (réponse adressée à
  l'auteur, objet « Re : »), M5 (widgets triés par création, « Voir les N notes »), M26 (page « Accès refusé » sur un 403).
- **U2 vente et marge** : M6 (onglet des coefficients : « non calculable »), M7 (projet Obtenu à l'accord d'un devis), M8 (retenue
  du pied de la commande, sinon 0 ; `MODE_PIED`), M16 (« À facturer sur cette situation HT »).
- **U2 achats et pointage** : M17 (infobulle des colonnes Reste et Soldé), M18 (dépassements renvoyés à l'enregistrement, panneau
  des notifications ; `AVERTISSEMENT_DOCUMENT`), M19 (référence externe non reprise sur une facture ou un avoir reçu), M21
  (réception sur un chantier sans stock), M24 (commentaires du jour dans la synthèse, « Valider la semaine »).

Écarts aux recommandations : statut du devis non renommé « Accepté » (e2e et options de liste attachés à « Envoyé ») ; M17 sans
statut « Livrée en partie » ; M24 sans écart au prévu ; M6 garde PA = PV (parité des moteurs). Restes : TODO § B1225B.
