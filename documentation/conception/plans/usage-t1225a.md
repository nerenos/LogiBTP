# Retest T1225a : corrections et points restants

> Audit : [usage-2026-12-25-T1225a.md](../../audits/usage-2026-12-25-T1225a.md), rapports bruts `.testeurs/T1225a/` (poste).
> Version testée `4ce67ffc` (PR #90) : la PR #91 (plan 6 de T1223d) n'était **pas** dans la version testée.
> Branche `claude/project-thread-ns2dow`, un commit par correction. Script SQL : `db/1.17` (nouveau) et `db/256` (rejouable, modifié).

## 1. Corrigé dans cette branche

| N° | Cause | Correction | Preuve |
| --- | --- | --- | --- |
| B1 | L'analyse lisait le PR et le PV des composantes ; un ouvrage au déboursé (`D`) porte ses coefficients, ses composantes restent à 1 : l'écart était la marge des ouvrages | Sous un ouvrage au déboursé, PR et PV d'une feuille = son PA × (PR / PA) et (PV / PA) de l'ouvrage, PV imposé compris (`analyse-calcul.js`, `prixFeuille`) | `client/test/analyse-debourse-t1225a.test.js` (échoue sans la correction) |
| B2 | `v_liste_chantiers` et `v_liste_affaires` additionnaient tous les marchés, sous-traitance (`mar_sens = 'ST'`) comprise | Marchés de vente seuls : `db/1.17_marches_vente_chantier.sql` (chantiers), `db/256` rejouable (affaires) | Requête relue ; à appliquer sur les bases |
| B3 | Corrigé par la PR #91 (lot 13, S10-9) pour les situations révisées ensuite ; SI2026-00032 vient d'une révision antérieure | Rien de plus : décision du 25/12, pas de rattrapage des situations révisées avant la correction | – |
| B4 | (1) L'avertissement « pièce précédente encore en brouillon » comparait les numéros de situation, nuls sur un brouillon : jamais affiché. (2) Le total de l'onglet Gestion additionnait les brouillons (15 180 pour 13 800). À la validation, les précédents sont relus : la seconde validée après la première vaut bien 1 380 | (1) brouillons créés avant la pièce (`Structure.cs`, route `avancement`) ; (2) total des factures du marché hors brouillons (`facturesMarche`) | `client/test/structure.test.js` |
| N1 | Routeur : chaque navigation s'enchaînait sur la précédente (`enCours.then`) ; une page en échec (coupure réseau, `Failed to fetch`) laissait une promesse rejetée et **toutes** les navigations suivantes étaient sautées (adresse changée, écran figé, jusqu'au rechargement) | Navigation suivante enchaînée même après un échec ; échec du précédent / suivant du navigateur affiché (`surErreur`) | `modules/navigation/js/test/navigation.test.js` (échoue sans la correction) |
| N11 | Le mouvement arrondit la quantité à la précision de l'unité de stock (sac : 0 décimale) : 2,5 → 3, sans message | Refus à la validation `STK_PRECISION` (« 2,5 sac : l'unité de stock se compte avec 0 décimale ») (`UnitesLignesBtp.cs`) | Compilation ; test sur base non joué |
| N13 | Le taux autoliqué par défaut ne suivait que la TVA intracommunautaire du fournisseur | Sous-traitant dont la fiche coche « Autoliquidation de la TVA » : taux autoliqué par défaut sur les nouvelles lignes de ses pièces de sous-traitance (`comptes.js`, `ComptabiliteBtp.cs`) | `client/test/tva-autoliquidee-achat.test.js` |

## 2. Restes : cause trouvée ou probable, recommandation

| N° | Constat | Cause / piste | Recommandation |
| --- | --- | --- | --- |
| B4 (suite) | Deux brouillons partent du même précédent | Voulu (précédent = pièces valables) | **Q1** : refuser la validation d'une facture d'avancement tant qu'une plus ancienne du même marché est en brouillon (recommandé), ou garder l'avertissement seul |
| N2 | Retour et avoir des mêmes plaques déduits deux fois | Avoir saisi sans origine : aucun rapprochement avec le bon de retour | **Q2** : avertir à la validation d'un avoir fournisseur sans origine quand un retour non facturé du même fournisseur existe (recommandé), sans déduction automatique |
| N3 | Client du chantier non repris sur l'équipement ni l'intervention | Fiche équipement et « Reprendre » ne lisent pas `cha_tiers_id` | Reprendre le client du chantier à la création (correction simple) |
| N4 | Situation suivante sans l'avenant à valider | Avenant brouillon non compté (voulu, T1223d) | Afficher « avenant à valider » dans le bloc d'avancement de la situation |
| N5 | PV non saisissable sur une ligne d'avenant sans PA | Ligne sans PA : PV calculé, seule « PV affiché fixe » marche | Saisie du PV net d'une ligne sans PA = PV fixe (comme une ligne libre) |
| N6 | Pastille EPI du Magasin vide la liste | Probable : filtre sur les marques, la mention EPI vient de la dotation | Filtrer sur la dotation |
| N7 | Dotations à 0,00 | La sortie du Magasin ne pose pas le PMP sur la pièce (le stock reste valorisé) | Poser le PMP en PA sur les lignes de la pièce de dotation |
| N8 | Export de paie muet sur 82 salariés sans pointage | Aperçu limité aux salariés exportés | Compter les salariés actifs sans heure ni absence |
| N9 | Congé qui modifie une semaine validée ; heures et absence le même jour sans alerte | Pas de verrou de semaine sur les congés | **Q3** : refuser un congé sur une semaine validée (dévalider d'abord, recommandé) et avertir à la validation et à l'export |
| N10 | Fenêtres d'erreur de droits empilées (FE, paramètres) | Chaque chargeur affiche son 403 | Onglet Paramètres masqué sans le droit, un seul message |
| N12 | Libellé de la nouvelle équipe perdu | Probable : formulaire redessiné en quittant Code ; nom accessible « Code » sur Libellé | À reproduire |
| N14 | Prix négocié d'une commande saisi en PV | La vue par défaut « Ventilation (achats) » ne montre que le PV | Vue d'achat avec PA saisissable (paramétrage de vue livré) |
| N15 | Filtre chantier : commandes à plusieurs chantiers disparaissent | Le filtre saisi ajoute `chantier_id` (chantier d'en-tête) ; l'adresse filtre sur les lignes | Même critère dans les deux cas : chantiers des lignes (`document_chantier`) |
| N16 | Encaissé par taux ≠ pointé (rapport constant ≈ 0,8166) | Non établie : probablement HT au lieu de TTC, ou acompte / retenue déduits | À rejouer sur la base avant tout envoi (aucun envoi fait) |
| N17 | Règlement négatif accepté | Un montant négatif sert à rembourser un avoir (répartition sur échéances négatives) | **Q4** : refuser un règlement négatif qui ne pointe pas d'avoir (recommandé) |
| N18 | Compte rendu SAV perdu au rechargement | Pas de brouillon local sur `/terrain/sav` | Brouillon dans le `localStorage` du poste, repris à l'ouverture |
| S9-1, S9-4, S10-4, S12-4, S13-3, S16-2 | Restes de T1223d (audit § Majeurs) | – | À rejouer sur la version avec la PR #91 avant de reprendre |

### Restes traités le 25/12/2026 (suite)

| N° | Correction | Où | Test |
| --- | --- | --- | --- |
| N3 | Client du chantier repris : équipement (choix ou `?lieu=`), intervention du terrain (`ent_tiers_id`), « Reprendre » d'une pièce de vente sans client | `sav/equipement.js`, `TerrainSavBtp.cs`, `panneaux-btp.js` | `pieces-sav.test.js` |
| N4 | « Avenant du marché à valider » dans le bloc d'avancement d'une pièce non validée | route `avancement` (`Structure.cs`), `pages/document.js` | – |
| N5 | PV net saisissable (ligne sans remise ni prorata) = PV affiché imposé ; PV affiché saisi au panneau : imposé sans cocher | `editeur-btp.js` | `pv-net-saisi.test.js` |
| N6 | Pastille de marque : articles en dotation du même code (EPI, OUTILLAGE) retenus | `stock/magasin.js` | `magasin-marque.test.js` |
| N7 | Lignes des pièces du Magasin au PMP (plus à 0,00) | `MagasinBtp.cs` | – |
| N8 | Aperçu d'export : salariés sans heure ni absence listés, salariés hors profil exporté comptés | `ServicePaie.cs`, `pages/pointage.js` | – |
| N10 | Onglet Paramètres FE masqué sans le droit ; notification identique déjà affichée non répétée | `pages/facture-electronique.js`, socle `notification.js` | `notification.test.js` |
| N12 | Cause : la fiche était redessinée à la sortie du Code, le Libellé déjà cliqué remplacé ; champs appliqués sans redessiner, étiquettes `<label for>` | `pages/planning-equipes.js` | – |
| N14 | Pièce d'achat ou de sous-traitance : le prix saisi dans la colonne PV est le PA (coefficients 1, pas de PV fixe) | `editeur-btp.js` | `pv-net-saisi.test.js` |
| N15 | Filtre saisi : colonne `chantiers` (chantiers des lignes), comme l'adresse | `structure/filtre-rattachement.js` | `filtre-rattachement-chantier.test.js` |
| N16 | Pas une erreur de calcul : facture mixte, seule la part des services est déclarée à l'encaissement (TVA des biens due à la livraison) ; la part est maintenant affichée sur la ligne. À confirmer sur SI29 / SI30 (cadre M) | `StatutEncaisseeBtp.cs`, `encaissements-fe.js` | `encaissement-fe.test.js` |
| N18 | Compte rendu SAV du terrain gardé sur l'appareil à chaque frappe, repris à l'ouverture (signature et photos à refaire), effacé à l'enregistrement | `terrain/brouillon-sav.js`, `pages/terrain-sav.js` | `brouillon-sav.test.js` |

Non traités : N9 (couvert par Q3), N17 (Q4) ; choix de l'équipement sur une intervention du bureau (chantier et client non repris) ; état enfoncé des pastilles.

## 3. Questions

- **Q1** Facture d'avancement (client ou sous-traitant) : refuser la validation tant qu'une plus ancienne du même marché est en brouillon ? Recommandé : oui.
- **Q2** Avoir fournisseur sans origine : avertir s'il existe un retour non facturé du même fournisseur ? Recommandé : oui, avertissement seul.
- **Q3** Congé sur une semaine validée : refuser (dévalider d'abord) ? Recommandé : oui.
- **Q4** Règlement négatif : le refuser sauf s'il pointe un avoir ? Recommandé : oui.

Réponse du user (25/12/2026) : « Oui partout ». Réalisé :

| Question | Règle | Où |
|---|---|---|
| Q1 | Validation d'une facture d'avancement refusée (`AVANCEMENT_ORDRE`) tant qu'une plus ancienne du même marché, numérotée, non vide, est en brouillon | `SpecialisationBtp.ControlerAvancementNumerote` |
| Q2 | Avertissement `AVOIR_SANS_ORIGINE` à la validation d'un avoir fournisseur sans origine quand un retour validé du même fournisseur n'est passé dans aucun avoir | `SpecialisationBtp.RetoursSansAvoirAsync` |
| Q3 | Congé validé, annulé (s'il était validé) ou modifié (période, nature) sur des jours validés par le RH : refusé (`CNG_SEMAINE_VALIDEE`, avec les jours) ; à la validation d'une semaine, avertissement si un congé encore demandé la couvre ; l'export signalait déjà les congés demandés | `ServiceConges.SemainesValideesAsync`, `ServiceSynthese.AgirAsync` |
| Q4 | Règlement négatif refusé s'il ne pointe aucune échéance négative (avoir) | `ServiceReglement.MontantAdmis`, `MontantNegatifTests` |

## 4. À appliquer et à vérifier

- SQL : `db/1.17` appliqué et `db/256` rejoué le 25/12/2026 sur logibtp, logibtp_demo et logibtp_reprise (accord écrit). Affaires
  sans responsable rapproché d'un individu, à choisir dans la fiche : AFF-2026-001, AFF-2026-002, AFF-GEST-2026.
- Relancer l'API et le client.
- Requêtes de Q1 (brouillon plus ancien) et Q2 (retour sans avoir) jouées le 25/12 sur une base neuve du manifeste
  (PostgreSQL 16 du conteneur, pièces créées puis annulées) : résultats attendus. Q3 (requête EF) non jouée sur base.
- Non joués ici : e2e, écrans.
