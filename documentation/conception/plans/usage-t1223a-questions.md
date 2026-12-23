# Campagne d'usage T1223a : analyse des corrections et questions avant le plan par lots

> Source : [usage-2026-12-23-T1223a.md](../../audits/usage-2026-12-23-T1223a.md) (campagne d'agents du 23/12/2026 :
> 2 BLOQUANT, 15 MAJEUR, une vingtaine de GENE, une dizaine d'IDEE). Version testée : `main` au merge `f8478128`
> (PR #84, lots 1 à 13 de T1222a). Vérifications faites dans le code de `main` au merge `482ce50` (PR #85, qui ne
> touche que des CLAUDE.md), par recherches et lectures ciblées, sans graphify (absent du conteneur).
>
> **Aucun constat de T1223a n'est déjà corrigé par les PR #84 et #85** : la campagne a été jouée sur une version qui
> les contenait. Plusieurs constats sont en revanche la **suite directe** d'un lot de T1222a (lot 3 : notes à prendre ;
> lot 4 : 403 du widget ; lots 9-10 : marge nette ; lot 12 : « Demander la validation »).
>
> 26 questions, dont 9 bloquantes (B). Toutes sont répondues (utilisateur, 23/12/2026 : « ok pour les propositions passe
> au plan ») : la recommandation est retenue partout. Aucune question `OUVERT`.
>
> Plan : [usage-t1223a.md](usage-t1223a.md). Il remplace l'esquisse du § 3.

## 0. Ce qui change par rapport à l'audit

La relecture du code corrige quatre constats de l'audit :

| Constat | Ce que dit l'audit | Ce que montre le code |
| --- | --- | --- |
| B1 (situations) | La 2ᵉ situation « ignore la 1ʳᵉ », risque de double facturation | **Pas de double facturation.** Sur une situation, le « précédent » est le **déjà facturé** (factures d'avancement), pas la situation précédente (Q31, conception des marchés). Sans facture, 1 072,50 est bien le reste à facturer. La facture d'avancement, elle, déduit les factures précédentes. Les vrais défauts sont : le libellé trompeur, et le **numéro de situation en double** (voir B1). |
| B1 (« Reprendre l'autre situation ») | Refus inexpliqué | Ce bouton ne reprend pas la situation précédente : il copie la **situation de production** du même mois vers la situation de travaux (ou l'inverse), règle R8 du module Rentabilité. Le refus est normal (aucune situation de production). Le libellé est trompeur. |
| B2 (magasinier) | Droit `GERER_STOCK` absent du profil SAISIE | Le magasinier est reconnu par l'appartenance à un service de **nature LOGISTIQUE**, pas par le profil (`StockBtp.cs:172`). Le préparateur `scripts/testeurs/preparer.mjs:21` cherche d'abord le service ATELIER (nature PRODUCTION) : le compte de test n'est donc pas magasinier. C'est d'abord un défaut de l'outil ; reste le défaut d'interface (menu proposé, refus technique). |
| M4 (PARP20 à 17,45 €) | Cause non recherchée | **Cause confirmée** : `uniteLigne` (`client/src/app/bibliotheque/appel.js:27-33`) pose **toujours l'unité de vente** sur la ligne, quel que soit le document. Dans un achat, PARP20 arrive en m2 (unité de vente, 10 u par m2) au lieu de la palette ou de l'unité. Ce n'est pas une donnée de démo fausse. |
| M12 (retenue absente des situations) | Défaut | **Voulu** : la retenue de garantie n'est posée que sur les factures (portée G, règle `POSTES_MARCHE`, `PostesMarche.cs:92-99`). Une situation n'est pas comptable. Seul l'affichage manque. |
| Planning « prévu 8:00 » contre 7:00 | Écart de calcul | Deux notions différentes : le terrain affiche l'**horaire du calendrier** du salarié (`TerrainPointageBtp.cs:138-147`, `CalendriersBtp.JourneesAsync`), le planning la **durée planifiée** de la tâche. |

## 1. Constats vérifiés

### B1 – Situations successives : libellé du précédent et numéro en double – cause confirmée

- `Precedents` (`modules/document/dotnet/LogiBTP.Documents.Web/DocumentService.cs:944-962`) ne retient que les pièces
  valables qui **facturent la période** (présentation P) ou les reprises (type R). Sur une situation (présentation C,
  état cumulé), les colonnes « précédent » et « période » valent donc « déjà facturé » et « reste à facturer ».
  C'est la décision Q31 (`CONCEPTION-ACHATS-MARCHES.md:500`). Le bloc sous les totaux le dit pour la situation
  (« déjà facturé … HT », `fr.json:1251`), mais pas les colonnes de la grille.
- **Numéro de situation en double** : `NumeroterAvancement` (`src/LogiBTP.Api/Btp/SpecialisationBtp.cs:548-560`)
  donne `1 + max(numéro des situations valables)`. Deux situations en brouillon reçoivent donc le même numéro, et la
  2ᵉ le garde à la validation de la 1ʳᵉ (un numéro posé n'est jamais recalculé). C'est un vrai défaut.
- « Reprendre l'autre situation » (`client/src/app/pages/document.js:1487-1503`, `SqlCroisees`,
  `Structure.cs:356-379`) ne cherche que l'**autre type** (S ↔ D). Il n'existe aucun geste « partir de ma situation
  précédente » : la saisie d'une nouvelle situation est seulement préremplie à la création depuis la dernière
  situation **validée** du même type (`DernieresSituations`, `DocumentService.cs:971`). Les testeurs avaient créé la
  2ᵉ avant de valider la 1ʳᵉ.

### B2 – Magasinier : sortie de stock refusée – cause dans l'outil, défaut d'interface confirmé

- `PeutGererAsync` (`StockBtp.cs:164-166`) et `MagasinBtp.Exiger` (`MagasinBtp.cs:44-49`) exigent : droit Modifier
  sur le nœud « stock », **et** administrateur ou membre d'un service LOGISTIQUE. Le message est le code brut
  `GERER_STOCK`.
- Le menu Stock > Magasin et l'écran de sortie ne testent pas ce statut : le refus ne tombe qu'à la validation.
- La validation d'un bon de réception relève du droit VALIDER sur le type (circuit des documents), pas de
  `GERER_STOCK` : c'est un sujet distinct (voir M2).

### M1 – Tâche confiée à une personne : aucune notification – confirmé

- Sources CRM : `SourceRappelsCrm` (rappels, `NotificationsBtp.cs:20`) et `SourceNotesAPrendre` (lot 3 de T1222a,
  `:63`), qui exige `not_responsable_id IS NULL`. Une note avec **responsable** ou avec des **destinataires**
  (`crm_note_destinataire`) ne produit rien.
- « Demander la validation » (lot 12, `client/src/app/documents/demande-validation.js:28-38`) prépare une note « à
  prendre » par le service de la pièce, sans valideur proposé. Dès que l'utilisateur choisit un responsable, plus
  aucune source ne la voit.
- **Rien ne clôt la tâche** quand la pièce est validée : le lot 12 est entièrement côté client.
- La vue « Notes reçues » (`ServiceCrm.cs:197`) existe bien, mais aucune notification n'y mène.
- Planning : aucune source ne notifie le salarié planifié (sources actuelles : `NotificationsBtp.cs`, 11 classes).

### M2 – Transformation refusée sur un brouillon : le message n'oriente pas – confirmé

- Refus du module Document « Seul un document validé peut être transformé », sans lien avec le circuit de validation.
- Le lot 12 remplace bien « Valider » par « Demander la validation » dans la barre de la pièce, mais pas dans la
  fenêtre Transformer ni dans le message de refus.
- Effets en chaîne relevés : commande ressaisie, réception jamais validée (stock inchangé), facture non produite.

### M3 – « Droit refusé : parametres/CONSULTER » dans les notes et l'onglet GED – confirmé

- `explorateur.js:240` (`#demarrer`) et `:712` (`deposer`) appellent `fournisseur.parametres()` →
  `GET /api/ged/parametres`, route rangée en `ModeRoute.Parametrage` (`SpecialisationDroitsBtp.cs:167`).
- Même cause pour le planning : `/api/planning/parametres` est aussi en `Parametrage` (`:172`) et le conducteur
  prend un 403 à chaque ouverture (gêne du § 4).
- Le lot 4 de T1222a n'a corrigé que le widget de l'accueil.

### M4 – Unité de vente posée sur les lignes d'achat – cause confirmée

- `uniteLigne` et `prixUnite` (`appel.js:27-63`) : `unite_vente || unite_stock`, quel que soit le sens du document.
  `unitesArticle` propose ensuite vente, stock, puis les autres, sans l'unité d'achat en premier.
- Démo : PARP20 = stock u, achat pal, vente m2 (`db/116_bibliotheque_demo.sql:40`) ; BA13 = stock m2, achat pl,
  vente m2 (`:44`). Les données sont cohérentes, c'est l'appel qui ne tient pas compte du document.
- Le serveur choisit déjà l'unité d'achat pour les tarifs fournisseurs (`ServiceBibliotheque.cs:493`).
- Le garde-fou `UNITE_TRANSFORMEE` / `STK_UNITE` (CLAUDE.md racine) valide la conversion, mais n'alerte pas sur le
  choix de l'unité.

### M5 – Réception au-delà de la commande sans alerte – confirmé

- `Soldes.Etat` (`modules/document/dotnet/LogiBTP.Documents/Calcul/Soldes.cs:16-23`, miroir `soldes.js`) : « un reste
  négatif est toujours soldé ». La colonne affiche « ✔ seuil » et un reste de -80.
- Aucun contrôle de dépassement sur la transformation commande → réception (rien dans `client/src/calcul/controles-btp.js`).

### M6 – Reste à recevoir invisible sur la commande – non recherché en détail

- Le reste n'est calculé que dans la fenêtre Transformer (`document_ligne_solde`, `Soldes`). La colonne « Livraison »
  de la commande n'est pas alimentée par les réceptions. À confirmer à l'écran.

### M7 – Pas de nouvel indice sur un brouillon ; copie en double – voulu, non expliqué

- Le cycle du module Document : un brouillon se corrige sur place (historique des versions), un indice ne se crée
  qu'après envoi. Aucun avertissement à la validation quand une copie (même tiers, montant proche) existe.

### M8 – Suppr supprime la ligne – confirmé, voulu par la grille

- `socle/js/src/ui/raccourcis.json:16` : `"supprimer": "Delete"`, action de ligne de la grille (Ctrl+Z la restitue).
- Même fichier : `"ouvrirMetre": "F4"` (gêne du conducteur qui attendait une liste).

### M9 – Marge nette : remise de pied ignorée ; 0 % sans PA – cause probable confirmée

- `margeNette` (`client/src/calcul/marge.js:13-30`, miroir `src/LogiBTP.Calcul/MargeNette.cs`) additionne les
  montants HT des lignes vendues. Les postes de pied (remise de 3 %) ne sont pas des lignes chiffrées : la remise n'est
  pas déduite. Le cas « remise de pied » manque au jeu de la règle.
- « 0,00 (0 %) » sans PA : avec un revient nul, la formule donne marge = vente. Le 0 vu par le gérant vient donc
  d'ailleurs (pièce non recalculée ou lignes non vendues). À reproduire avant de corriger.

### M10 – Conflit de saisie : 409 sans issue – confirmé

- `prendreVerrou` (`client/src/app/pages/document.js:423-449`) reprend le verrou sans comparer la version : la pièce
  affichée reste l'ancienne.
- À l'enregistrement en ligne (`:990-996`), le 409 n'est conservé sur le poste (`marquerAttente`, écran
  `/fusion/document/:id`) que si une saisie hors ligne existait déjà (`this.attente`). Sinon l'erreur est seulement
  relancée et la saisie est perdue au départ de la page.
- Le verrou n'expire jamais (choix du module Document) : verrou fantôme vu sur DV2026-00192.

### M11 – Valider une commande fournisseur la passe « Envoyé » sans confirmation – à vérifier

- Cycle du module Document (validation entreprise → ENVOYE pour ce type), à confirmer. Sans avertissement, la
  validation n'ouvre aucune fenêtre (`avertissements.js:17`) ; le lot 10 de T1222a ne l'ouvre, avec la marge, que pour
  les ventes directes. Une commande fournisseur se valide donc d'un clic.

### M12 – Retenue de garantie absente des situations – voulu

- Voir § 0. Il manque une ligne d'information (« retenue de 5 % appliquée à la facture »).

### M13 – « Nouvelle facture » crée une pièce vide, puis 500 sur le contrôle FE – en partie confirmé

- `ControleAsync` (`EmissionFactureBtp.cs:766-770`) lève une exception non métier sur une pièce sans tiers (500).
  Le point exact (dans `EntreeAsync` ou `Controler`) est à trouver en rejouant.
- La création immédiate depuis « Marchés à facturer » est à localiser (route de création depuis le marché,
  `Structure.cs:175-205`, qui exige pourtant un marché).

### M14 – Reste dû d'un client introuvable – non recherché

- Aucun solde client trouvé dans l'entête de la fiche tiers ou du marché à la lecture rapide. À confirmer.

### M15 – Chef d'équipe : liste vide sans message – confirmé

- Le widget « Derniers documents » (`client/src/app/navigation/widgets.js:134`) exige le droit `documents`, mais son
  titre mène à `/liste/documents`, qui exige `listes`. La page de liste n'affiche rien sur un 403.

### Gênes notables vérifiées

- Tâches « Validation demandée » restées ouvertes après la validation (voir M1).
- `Répartir` d'un règlement qui sert une autre facture avant la retenue de la facture visée : non recherché (vu une fois).
- Premier caractère perdu après Entrée : déjà au TODO (Q21 de T1222a), revu deux fois, donc probablement réel.

## 2. Questions

Les questions marquées **B** bloquent le plan. Chaque question a une recommandation, retenue le 23/12/2026.

### Situations (B1, M12)

**Q1 (B). Sur une situation de travaux, que doivent montrer les colonnes « précédent » et « période » ?**
- a) Garder la règle (déjà facturé / reste à facturer) et renommer les colonnes sur une situation : « Déjà facturé »,
  « Reste à facturer ».
- b) Montrer la situation précédente (même non facturée) et la période depuis elle ; le déjà facturé passe dans le
  bloc sous les totaux.
- c) Les deux : colonnes « situation précédente » en information, plus « déjà facturé ».
- **Recommandation : a)**. La règle Q31 est juste et testée ; seul le libellé trompe. b) ou c) touchent la règle
  répliquée (JS / C#).

**Q2 (B). Numéro de situation : comment éviter le doublon ?**
- a) Numéro attribué à la **validation** seulement (le brouillon affiche « n° provisoire »).
- b) Compter aussi les brouillons de référence non annulés à la création, et renuméroter les brouillons suivants à
  la validation.
- c) Refuser une 2ᵉ situation de travaux en brouillon sur le même marché.
- **Recommandation : a)**, plus un contrôle à la validation (numéro déjà pris → numéro suivant, message).

**Q3. Une nouvelle situation créée avant la validation de la précédente doit-elle partir de son avancement ?**
- a) Oui : préremplir depuis la dernière situation de **référence** non annulée (validée ou non), avec le numéro de
  la pièce source dans le message.
- b) Non (actuel : dernière validée), mais avertir « une situation en brouillon existe : validez-la d'abord ».
- **Recommandation : b)**. Un brouillon peut encore changer.

**Q4. Renommer « Reprendre l'autre situation » ?**
- Proposition : « Reprendre la situation de production du mois » (ou « … de travaux » selon le type), bouton masqué
  quand le module Rentabilité n'a pas de situation de production pour ce marché.
- **Recommandation : oui.**

**Q5. Retenue de garantie sur la situation : quelle information ?**
- a) Une ligne d'information sous les totaux (« Retenue de garantie 5 % : appliquée à la facture, soit … TTC »).
- b) Rien.
- **Recommandation : a)**.

### Droits et circuit de validation (B2, M2, M15)

**Q6 (B). Qui est magasinier ?**
- a) Garder la règle (service de nature LOGISTIQUE) et corriger le préparateur des testeurs.
- b) Ajouter un droit explicite (action « Gérer » sur le nœud stock) attribuable à un profil, en plus du service.
- **Recommandation : a)**, plus l'interface (Q7). La règle par service est documentée et sert aussi aux agents.

**Q7. Actions sans droit : masquer, griser ou laisser ?**
- a) Griser avec une infobulle métier (« Réservé aux magasiniers : service Logistique ») et un message traduit à la
  place du code brut `GERER_STOCK`.
- b) Masquer.
- **Recommandation : a)**, pour le stock comme pour « Valider » (TODO : « Envoyer, Validé par le tiers, Rejeter
  proposés sans le droit VALIDER »).

**Q8 (B). Le magasinier doit-il valider seul un bon de réception ?**
- a) Oui : droit VALIDER sur les types de stock (réception, sortie, transfert) donné au service LOGISTIQUE.
- b) Non : il demande la validation comme les autres (circuit du lot 12).
- c) Oui, mais seulement si la réception ne dépasse pas la commande (sinon demande de validation).
- **Recommandation : c)**, qui rejoint M5. À défaut, a).

**Q9. Refus de transformer un brouillon : que proposer ?**
- Proposition : le message nomme le droit manquant et propose « Demander la validation » (même note préremplie que le
  lot 12), dans la fenêtre Transformer comme dans le menu.
- **Recommandation : oui.**

**Q10. Liste sans droit (chef d'équipe) : que faire ?**
- a) Le titre du widget n'est un lien que si l'utilisateur a le droit `listes` ; la page de liste affiche « Votre
  profil ne donne pas accès à ces données » sur un 403.
- **Recommandation : a)**.

**Q11. Les profils SAISIE doivent-ils voir les marges (IDEE S6-3) ?**
- a) Oui (actuel). b) Non, marge réservée au droit VALIDER, comme la marge nette du lot 10.
- **Recommandation : a)**, hors de cette campagne (décision de paramétrage, pas un défaut).

### Notifications (M1)

**Q12 (B). Quelles tâches CRM notifient une personne ?**
- a) Nouvelle source « tâche confiée » : à la création, au changement de responsable et à l'ajout d'un destinataire,
  une notification au responsable et à chaque destinataire, sauf à l'auteur. Même mécanique de clé que
  `SourceNotesAPrendre` (dernier événement de l'historique).
- b) Seulement le responsable.
- **Recommandation : a)**.

**Q13. Valideur proposé dans « Demander la validation » ?**
- a) Responsable du service de la pièce, sinon les membres ayant VALIDER sur le type ; modifiable.
- b) Rester « à prendre » par le service (actuel).
- **Recommandation : a)**.

**Q14 (B). La tâche de validation se clôt-elle quand la pièce est validée ?**
- a) Oui, côté serveur à la validation : les tâches ouvertes de nature « validation demandée » liées au groupe
  d'indices passent à TERMINE, avec une entrée d'historique.
- b) Non, clôture manuelle.
- **Recommandation : a)**. Il faut un marqueur fiable de la note (type de note dédié ou propriété).

**Q15. Planning : notifier le salarié planifié ?**
- a) Oui, une notification par tâche ajoutée ou déplacée dans les 7 prochains jours, au compte du salarié (s'il en a un).
- b) Non pour l'instant (au TODO).
- **Recommandation : b)**. Le chef d'équipe consulte /terrain ; le volume de notifications serait élevé.

**Q16. Planning terrain : afficher la durée planifiée ?**
- Proposition : afficher « Planifié 7:00 · Horaire 8:00 » quand les deux diffèrent, et présaisir le type de pointage
  de la tâche.
- **Recommandation : oui.**

### Achats et stock (M4, M5, M6)

**Q17 (B). Unité posée sur une ligne liée à un article, selon le document ?**
- a) Achats (demande, commande, réception, facture fournisseur) : unité du **tarif fournisseur principal**, sinon
  unité d'achat, sinon stock ; prix = PA dans cette unité. Ventes : unité de vente (actuel). Pièces de stock : unité
  de stock.
- b) Unité de stock partout hors ventes.
- **Recommandation : a)**. Le sens du document est déjà connu (`tyd_sens` / nature des types).

**Q18. Réception supérieure à la commande ?**
- a) Avertissement (non bloquant) au-delà du seuil de la famille ; la colonne reste affiche « excédent 80 » au lieu de
  « -80 ✔ seuil ».
- b) Refus au-delà d'un seuil.
- **Recommandation : a)**. `Soldes` est une règle répliquée : jeu `modules/document/tests/soldes` à compléter.

**Q19. Reste à recevoir sur la commande ?**
- Proposition : colonnes « Reçu » et « Reste » dans la grille de la commande d'achat, calculées par `document_ligne_solde`,
  et un résumé dans l'entête (« 2 lignes à recevoir »).
- **Recommandation : oui.**

### Devis, grille et validation (M7, M8, M9, M11)

**Q20. Copie d'un devis en brouillon ?**
- a) À la validation, avertir s'il existe un autre devis en brouillon du même tiers et du même projet (montant à ± 5 %).
- b) Dans le menu, infobulle sur « Copier » : « pour corriger ce devis, modifiez-le : l'historique garde la version ».
- **Recommandation : a) et b).**

**Q21 (B). Touche Suppr dans la grille ?**
- a) Suppr vide la cellule ; Ctrl+Suppr supprime la ligne (sans confirmation, Ctrl+Z la restitue).
- b) Suppr supprime la ligne après confirmation.
- c) Garder (comportement voulu, Ctrl+Z existe).
- **Recommandation : a)**. Touche du socle : toutes les grilles sont concernées (documents, métrés, listes éditables).

**Q22 (B). Marge nette : déduire les postes de pied ?**
- a) Oui : remises et majorations HT de pied entrent dans la vente (au prorata, comme le net du document) ; les postes
  TTC (retenue, compte prorata) n'y entrent pas.
- b) Non (marge avant remise), libellé « marge avant remise de pied ».
- **Recommandation : a)**, règle répliquée JS / C# avec un cas « remise de pied » dans le jeu.

**Q23. Marge sans PA ?**
- Proposition : afficher « Marge non calculable : n lignes sans prix d'achat » au lieu d'un taux.
- **Recommandation : oui**, après avoir reproduit le « 0,00 (0 %) ».

**Q24. Validation d'une pièce d'achat : fenêtre de confirmation ?**
- Proposition : même fenêtre que les ventes (tiers, montant, statut obtenu « Envoyé »), sans la marge.
- **Recommandation : oui.**

### Concurrence (M10)

**Q25 (B). Conflit de saisie en ligne ?**
- a) Au verrou repris, recharger la pièce si sa version a changé (avec un message) ; sur un 409 en ligne, garder la
  saisie sur le poste (`marquerAttente`, état CONFLIT) et proposer l'écran de fusion existant.
- b) Seulement recharger au verrou repris.
- **Recommandation : a)**.

### Facturation et règlements (M13, M14)

**Q26. Facturation : quelles corrections ?**
- Proposition : (1) « Nouvelle facture » ne crée rien avant le choix du marché ; (2) le contrôle FE renvoie une liste
  d'anomalies, jamais un 500 ; (3) solde client (dû, échu, retenues) dans l'entête de la fiche client et du marché ;
  (4) « Répartir » sert d'abord les échéances de la facture visée (retenue comprise) avant une autre facture.
- **Recommandation : oui pour (1), (2), (4)** ; (3) à chiffrer après vérification de ce qui existe (onglet
  Facturation et règlement).

## 3. Esquisse de lots (à confirmer après les réponses)

Ordre socle → module → cœur, un module par lot.

| Lot | Titre | Module | Questions |
| --- | --- | --- | --- |
| 1 | Touche Suppr de la grille | socle | Q21 |
| 2 | Soldes : excédent et avertissement de dépassement (règle répliquée) | `modules/document` | Q18 |
| 3 | GED : paramètres lus sans droit de paramétrage | `modules/ged` + routes du cœur | M3 |
| 4 | Situations : libellés, numéro à la validation, bouton renommé, retenue affichée | cœur (+ module Document pour le numéro) | Q1, Q2, Q4, Q5 |
| 5 | Notifications « tâche confiée » et clôture de la validation | cœur (serveur) | Q12, Q14 |
| 6 | « Demander la validation » : valideur proposé, depuis Transformer | cœur (client) | Q9, Q13 |
| 7 | Droits visibles : stock grisé, Valider grisé, liste sans droit, planning sans 403 | cœur (client) | Q7, Q10, M3 planning |
| 8 | Unité des lignes d'achat | cœur (client, bibliothèque) | Q17 |
| 9 | Commande d'achat : reçu, reste, confirmation de validation | cœur (client) | Q19, Q24 |
| 10 | Marge nette : postes de pied et « non calculable » (règle répliquée) | cœur | Q22, Q23 |
| 11 | Conflit de saisie : rechargement et fusion en ligne | cœur (client) | Q25 |
| 12 | Facturation : création différée, contrôle FE sans 500, Répartir | cœur | Q26 |
| 13 | Préparateur des testeurs, terrain (planifié / horaire), tests e2e et documentation | cœur, scripts | Q6, Q16 |

Reportés au TODO si les recommandations sont retenues : Q3 b (avertissement seulement), Q8 selon la réponse, Q11,
Q15, Q26 (3).

## 4. Hors périmètre (venant de l'outil)

- `scripts/testeurs/preparer.mjs` : choisir le salarié sur le **poste** et, pour le magasinier, dans un service
  LOGISTIQUE (cause de B2).
- Scénario S3 : marché Rhône Habitat absent de la démo ; chantier du scénario « essai ».
- Gestes non humains de plusieurs testeurs (`browser_run_code_unsafe`) : mesures de temps faussées.
