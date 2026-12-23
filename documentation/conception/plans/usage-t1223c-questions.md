# Campagne d'usage T1223c : analyse des corrections et questions avant le plan par lots

> Source : [usage-2026-12-23-T1223c.md](../../audits/usage-2026-12-23-T1223c.md) (retest du 23/12/2026 au soir, après
> les PR #84 et #86 : 1 BLOQUE, 6 PARTIEL ; 6 défauts nouveaux C-N1 à C-N6). Version testée et relue : `main` au commit
> `f3f53b5`. Vérifications par recherches et lectures ciblées, sans graphify (absent du conteneur). Le rapport T1223b
> cité par l'audit n'est pas dans le dépôt : ses renvois (§ 9) sont ignorés.
>
> Décisions antérieures reprises telles quelles, sans les rouvrir : [usage-t1222a-questions.md](usage-t1222a-questions.md)
> (Q18 = (c) : marge nette réservée aux profils qui ont VALIDER sur le type) et
> [usage-t1223a-questions.md](usage-t1223a-questions.md) (Q1 a : libellés « Déjà facturé / Reste à facturer » ; Q5 a :
> retenue posée seulement sur les factures, information sur la situation ; Q6 a : magasinier = membre d'un service de
> nature LOGISTIQUE ; Q8 : validation du bon de réception par le magasinier, reportée au TODO).
>
> 18 questions, dont 7 bloquantes (B). Toutes sont répondues (utilisateur, 23/12/2026 : « ok pour les recommandations.
> Lance le dev ») : la recommandation est retenue partout. Aucune question `OUVERT`. Plan : [usage-t1223c.md](usage-t1223c.md).

## 0. Ce qui change par rapport à l'audit

La relecture du code corrige ou précise six constats :

| Constat | Ce que dit l'audit | Ce que montre le code |
| --- | --- | --- |
| B2 (sortie de stock) | « Droit CREER refusé » ; T1223a l'attribuait au compte de test | **Le compte de test n'y est plus pour rien.** Le refus « Droit CREER refusé » est celui du module Document (`ExceptionMetier.AccesRefuse`, `socle/dotnet/LogiBTP.Socle.Web/Web.cs:14`), levé **après** le contrôle du magasinier (`MagasinBtp.cs:52`, qui aurait renvoyé `GESTION_STOCK_REFUSEE`) : la magasinière est donc bien reconnue magasinière. La cause est dans les **droits par défaut** : le profil SAISIE n'a aucun droit sur les types de la famille S (stock). Voir B2. |
| M12 (retenue sur le HT) | Écart à la règle écrite : décision à écrire « si le HT est voulu » | **Le HT n'est voulu nulle part.** `PostesMarche` pose la retenue en poste après TVA, base `CUMUL` (TTC net) (`PostesMarche.cs:160-162`). Le moteur la calcule pourtant sur le HT quand la racine de la facture n'a pas de ligne TVA : il ajoute alors la TVA **après** tous les postes (`moteur-document.js:775-780`). C'est un défaut du calcul, pas un choix (cause probable, voir M12). |
| N1 (« Planifié 480:00 h ») | Cause dans `terrain.js:80-82` | **Cause précisée** : `aff_heures` est en **minutes** (`modules/planning/db/089_planning.sql:52`), le poids renvoyé par le serveur aussi (`TerrainPointageBtp.cs:69-70`) ; `minutesPlanifiees` le multiplie encore par 60 (`terrain.js:81`). 8 h = 480 min × 60 = 480:00 h. |
| N4 (demande sans service) | `srv: d.ent_srv_id` vide | **Toujours vide hors exécution** : `ent_srv_id` est le service d'un ordre d'exécution (`db/197_execution.sql:67`, rempli par le déclencheur `db/208_execution_types.sql:75-76` pour la famille E seulement). Pour un devis, une commande ou une réception, la demande du lot 8 de T1223a n'a donc jamais eu de service. |
| M9 (marge affichée nulle part) | « Toujours là » | **Pour la commerciale (SAISIE), c'est voulu** (Q18 c de T1222a). Pour le gérant, trois causes possibles dans le code (voir M9), dont une confirmée : des lignes **collées** depuis un autre devis gardent `lig_origine_id` (`modules/document/js/ui/presse-papiers.js:65`) et font passer le devis pour « transformé », ce qui masque la marge (`marge-affichee.js:18`). |
| C-N3 (Répartir) | `reglements.js:166-173` sert la retenue d'abord | **Cause précisée** : la règle `aRepartir` écarte bien une retenue non exigible (`reglements.js:126-128`, `null`), mais `repartirDepuisPiece` la reprend aussitôt par défaut (`reglements.js:19`, `aRepartir(e) ?? { … date_piece … }`) ; datée du jour de la pièce, elle passe avant l'échéance (+30 jours). |

## 1. Constats vérifiés

### B2 – Magasinière : sortie de stock « Droit CREER refusé » – cause confirmée (droits par défaut), pas l'outil

- Chemin du comptoir : `POST /api/stock/magasin/sorties` (`src/LogiBTP.Api/Btp/MagasinBtp.cs:141-152`) →
  `Exiger` (`:50-53`, magasinier : service de nature LOGISTIQUE, `StockBtp.cs:180-184`) → `PieceAsync` (`:83-114`) qui
  crée, enregistre et **valide** un transfert `S_TRANSFERT` par le service des documents (`:91`, `:111-112`), donc avec
  les droits de l'utilisateur sur le type (`DocumentService.cs:303` CREER, `:523` VALIDER).
- Droits par défaut du profil SAISIE sur les documents :
  - `droit_document` : CREER, MODIFIER, TRANSFORMER sur les familles **V et A seulement** (`db/110_reference.sql:94-99`) ;
    rien sur la famille S (`S_ENTREE`, `S_SORTIE`, `S_TRANSFERT`…, `:20-26`) ;
  - reprise dans l'arbre des droits (`db/221_droits.sql:15-30`) : nœud `documents` = CONSULTER, puis un nœud par type
    repris de `droit_document` ; aucun nœud `documents/S/...` pour SAISIE. Le type hérite donc de CONSULTER seul ;
  - seul le profil BORNE a `documents/S` (CREER, MODIFIER, VALIDER, `modules/droits/db/009_droits.sql:71`).
- `POST /api/documents` d'une `S_SORTIE` : même refus (`DocumentService.cs:303`).
- **Le compte de test n'est pas en cause** : sans le statut de magasinier, le refus aurait été `GESTION_STOCK_REFUSEE`
  (« Gestion du stock refusée : Réservé aux magasiniers… », `ServiceStock.cs:221`), levé avant. Le préparateur
  (`scripts/testeurs/preparer.mjs:24`, nature LOGISTIQUE exigée) a fait son travail.
- La règle « magasinier = service LOGISTIQUE » (Q6 a de T1223a) ne s'exprime pas en droits de **profil** : il n'existe pas
  de point d'accroche du module Document pour accorder une action selon autre chose que le profil
  (`DocumentService.PeutAsync`, `:74-76` ; `SpecialisationDocument` n'en a pas). Voir Q1.
- Bon de réception (`A_RECEPTION`, famille A) : SAISIE n'a pas VALIDER (`db/110_reference.sql:97`). C'est Q8 de T1223a,
  au TODO (`TODO.md:279`). Voir Q2.
- Au TODO : non (seule la ligne Q8 l'est).

### M12 – Retenue de garantie calculée sur le HT net – cause probable dans le calcul ; invisible avant validation – confirmé

- Règle écrite : « poste TTC en % du cumul (TTC net) en tête du pied global des factures »
  (`documentation/conception/CONCEPTION-MARCHES-REGLEMENTS.md:455-457`). Le code dit la même chose :
  `PostesMarche.Appliquer` pose un poste `PiedTtc`, mode `P`, base `CUMUL` (`src/LogiBTP.Api/Btp/PostesMarche.cs:152-162`),
  placé **à la fin** de la racine pour un poste TTC (`Placer`, `:176-191`).
- Moteur (`modules/document/js/src/moteur-document.js:708-780`, miroir `MoteurDocument.cs`) : la base `CUMUL` est le cumul
  courant ; la TVA n'y entre qu'au passage de la ligne TVA de la racine (`:746-755`). **Sans ligne TVA**, elle est ajoutée
  après la boucle (`:776-780`) : un poste TTC est alors calculé sur le HT. L'éditeur, lui, insère une ligne TVA quand on
  ajoute un poste TTC à la main (`modules/document/js/ui/editeur-document.js:238-239`), et les pièces créées par le serveur
  l'ajoutent explicitement (`MagasinBtp.cs:109-110`, `Acomptes.cs:139-141`…) ; `PostesMarche.Placer` ne le fait pas.
- Chiffres de l'audit : 332,48 = 5 % de 6 649,64 (HT de la période) ; sur le TTC 7 979,57, on aurait 398,98. Cohérent avec
  une facture d'avancement sans ligne TVA à la racine. **À confirmer** sur SI2026-00027 (lignes de la racine,
  `lig_tyl_id`) en tête du lot.
- Règle répliquée ? Le calcul du pied l'est (MoteurDocument JS / C#, jeu `modules/document/tests/cas/03_pied_remise_tva_retenue_caution.json`) ;
  la pose des postes (`PostesMarche`) est du C# seul, côté serveur, sans test dédié.
- **Invisible avant la validation** : `PostesMarche.Appliquer` ne tourne qu'à la création depuis le marché
  (`Structure.cs:206`) et à la validation (`SpecialisationBtp.cs:678-680`, `CompleterValidationAsync`). Une facture
  d'avancement issue d'une **transformation** de situation n'a pas la retenue tant qu'elle est en brouillon. Sur la
  situation, l'information de Q5 a (T1223a, lot 6) existe.
- Au TODO : non.

### C-N2 – « Déjà facturé / Reste » de la situation avant la remise de pied – confirmé

- Le bloc sous les totaux d'une situation (`modules/document/js/ui/panneaux.js:676-680`, libellés
  `situation_precedent` / `situation_periode`, `fr.json:266-267`) affiche `infoSituation()`
  (`moteur-document.js:1049-1058`, miroir `MoteurDocument.cs:1183-1192`) : somme des lignes d'avancement et des
  **postes de pied en mode avancement** (`AvancementPied`, `MoteurDocument.cs:398-422`). Une remise de pied en %
  (mode P, sans `lig_avt_mode`) n'y entre pas : 12 568,05 × 0,97 = 12 191,01.
- La fiche du marché lit le facturé net (`v_facturation_document`). Calcul juste, bases différentes.
- Règle répliquée JS / C# ; jeux `modules/document/tests/cas/14_situation_precedent.json`, `16_situation_pied.json`.
- Au TODO : non.

### C-N3 – « Répartir » sert d'abord une retenue non exigible – cause confirmée

- `aRepartir` (`client/src/app/pages/reglements.js:126-128`) : une retenue (`NATURE_RETENUE`) sans part cautionnée
  exigible ni date de libération vaut `null` (non proposée). Règle juste.
- `repartirDepuisPiece` (`:17-24`, lot 14 de T1223a) remplace ce `null` par `{ date: e.date ?? e.date_piece, reste }`
  (`:19`) : la retenue de la pièce d'origine est servie, et en premier (datée du jour de la pièce,
  `proposerPointage`, `modules/reglement/js/src/reste.js:43-45`). D'où 609,55 sur la retenue, 6 390,45 sur l'échéance.
- Test existant : `client/test/reglements-piece.test.js` (le cas de la retenue non exigible manque).
- Au TODO : non.

### C-N4 – Situation validée sans fenêtre – confirmé

- `PageDocument.valider` (`client/src/app/pages/document.js:1434-1462`) ouvre `confirmerAvertissements`
  (`client/src/app/documents/avertissements.js:16-34`) ; la fenêtre ne s'ouvre d'office que s'il y a une **marge** (vente
  directe, hors avancement : `marge-affichee.js:18`) ou un **résumé** (achats seulement : `resumeValidationAchat`,
  `:40-49`). Une situation ou une facture d'avancement sans avertissement se valide d'un clic.
- Au TODO : non.

### N1 – « Planifié 480:00 h » – cause confirmée

- `minutesPlanifiees` (`client/src/app/terrain/terrain.js:80-83`) : `poids × 60`. Le poids vient de `aff_heures`
  (minutes, `modules/planning/db/089_planning.sql:52`) × part de la tâche dans le jour (`TerrainPointageBtp.cs:69-70`).
  Le poids est donc déjà en minutes. `completerJournee` et `presaisirJournee` (`terrain.js:60-73`, `:89-94`) ne
  l'emploient que comme poids relatif : pas d'effet sur la présaisie.
- Le jeu `client/test/` du lot 15 a été écrit avec des poids en heures (à corriger avec la fonction).
- « Prévu 8:00 h » sans tâche : c'est l'**horaire du calendrier** (§ 0 de T1223a), pas une durée planifiée ; seul le
  libellé trompe (Q15).
- Au TODO : non (régression du lot 15).

### N4 – Demande de validation sans service – cause confirmée

- `urlDemandeValidation` (`client/src/app/documents/demande-validation.js:35-46`) passe `srv: d.ent_srv_id` et
  `responsable: RESPONSABLE_DU_SERVICE`. `ent_srv_id` n'est rempli que pour les ordres d'exécution (§ 0). La note s'ouvre
  sans service, sans responsable ni destinataire ; rien n'est notifié.
- Le lot 8 de T1223a a été testé sur l'adresse produite, pas sur une pièce réelle (`client/test/demande-validation.test.js`).
- Au TODO : Q13 de T1223a (lister les comptes ayant VALIDER) seulement (`TODO.md:281`).

### C-N5 – Demande d'achat en double : ni supprimable ni annulable – confirmé

- `E_DAC` (« Demande d'achat », famille E, `db/208_execution_types.sql:14`) : SAISIE a CREER, MODIFIER, TRANSFORMER
  (`:35-36`), pas SUPPRIMER.
- La page d'un document ne propose **aucune** suppression ; la liste la réserve à l'administrateur
  (`client/src/app/pages/liste.js:112`, `app.estAdmin()`), sans regarder le droit SUPPRIMER du type.
- Le module Document n'a pas d'annulation d'un brouillon (ANNULE n'est atteint que depuis une pièce verrouillée,
  `DocumentService.cs:821`).
- La suppression (`DocumentService.Supprimer`, `:1111-1125`) appelle `AvantSuppressionAsync` du cœur
  (`SpecialisationBtp.cs:581`), qui ne clôt pas les tâches `VALIDATION` ; la clôture existe pour la validation
  (`CloreDemandesValidationAsync`, `:547`, appelée `:599`).
- « Terminé par visas » : état d'exécution (`ent_exe_etat`, `db/197_execution.sql:74`), indépendant du statut Brouillon.
- Au TODO : non.

### C-N1 – Libellé d'une ligne Titre perdu sans message – non reproduit, piste dans la grille

- `#valider` (`socle/js/src/ui/grille.js:598-628`) abandonne la saisie **sans message** si la ligne en édition a disparu
  ou changé d'identifiant (`:602-603` : « Ligne disparue pendant la saisie… »). Un enregistrement automatique ou un
  recalcul qui renumérote les lignes provisoires pendant la frappe suffit.
- Sur un Titre, le libellé est souvent la seule cellule éditable : Tab crée alors une ligne (`#celluleSuivante`,
  `:631-646`, Élément enfant depuis le lot 1 de T1222a). À rejouer.
- Au TODO : non.

### C-N6 – « Failed to execute 'remove' on 'Element' » – cause probable confirmée

- Message de Chrome quand un élément retiré du DOM a le focus et qu'un gestionnaire `blur` le retire déjà : la grille
  retire les lignes (`tr.remove()`, `socle/js/src/ui/grille.js:279`) pendant que le champ d'édition, dans la ligne, a un
  `blur` qui valide et redessine (`:567`). Tab, Échap, Ctrl+Entrée enchaînés provoquent ce double rendu.
- La fenêtre « Erreur » affiche le texte brut de l'exception (gestionnaire global d'erreurs).
- Au TODO : non.

### M9 – Marge nette affichée nulle part – en partie voulu, causes relevées

- **Commerciale (SAISIE)** : pas de droit VALIDER, donc pas de marge (Q18 c de T1222a, `marge-affichee.js:16`). Voulu.
- **Gérant** : `margeAffichee` (`client/src/app/documents/marge-affichee.js:15-21`) rend `null` si
  `editeur.transforme && !ent_copie_de_id`. `estTransforme` (`modules/document/js/ui/editeur-document.js:289-291`) est vrai
  dès qu'une ligne a `lig_origine_id`, ce que pose le **copier-coller** de lignes d'un autre document
  (`presse-papiers.js:65`). Un devis composé par collage passe pour transformé : marge masquée. Cause confirmée dans le
  code, à vérifier sur DV2026-00198 (`lig_origine_id` des lignes).
- La marge n'est montrée que dans l'entête (`panneaux-btp.js:769-775`, `compact` exclu) : rien dans la barre sous la
  grille.
- Écart Coefficients 6 298,66 / lignes 6 298,80 : l'onglet Analyse additionne les composantes, la marge part du HT de la
  ligne. **Déjà au TODO** (`TODO.md:260-261`, restes T1222a).
- Marge non affichée sur le nouvel indice d'un devis copié : **déjà au TODO** (`TODO.md:262`).
- Écart au CLAUDE.md relevé au passage : `formatNombre(Number(c.lig_montant_ht ?? 0) - Number(c.lig_montant_pr ?? 0), 2)`
  (`client/src/app/panneaux-btp.js:765`, marge du détail de ligne) : montant en `Number`, interdit côté JS.

### M11 – Passage à « Envoyé » non annoncé – en partie infirmé

- La fenêtre du lot 11 l'annonce (« Envoyé : la commande sera marquée comme transmise au fournisseur »,
  `client/personnalisation/fr.json:6420`). Le message qui suit la validation, lui, dit seulement « Document validé :
  {{numero}} » (`fr.json:1244`, `document.js:1461`), sans le statut obtenu.
- Au TODO : non.

### M6 / N5 – « À recevoir » illisible ; commande « Soldée » à tort – à reproduire

- Colonne `a_recevoir` et résumé de l'entête (`client/src/app/editeur-btp.js:301-360`, `fr.json:733`, `:1258-1259`) :
  présents. Le défaut de lisibilité n'est pas décrit précisément ; N5 non revu. À reproduire en tête du lot.
- Au TODO : non.

### M4 – Aucune conversion proposée en passant BA13 de m2 à u – confirmé

- `changerUnite` (`client/src/app/editeur-btp.js:679-720`) ne propose rien quand `conversionUnite`
  (`client/src/app/bibliotheque/appel.js:128-140`) rend `null` : unité inconnue de l'article (BA13 : stock m2, achat pl,
  vente m2, `db/116_bibliotheque_demo.sql:44` ; pas de « u ») ou article non chargé (`charger: false`). L'unité change
  alors en silence, prix inchangé (2,15 au lieu de 6,45).
- Au TODO : non.

### M1 restes – Notifications closes dans « À traiter » ; accueil sans tâches confiées – confirmé

- Une notification passe « traitée » seulement par l'utilisateur (`POST /notifications/traitees`,
  `modules/notification/dotnet/LogiBTP.Notifications.Web/Extensions.cs:44`, `ServiceNotification.MarquerAsync` `:168`) :
  rien ne la marque quand la tâche est close. **Déjà au TODO** pour les notes à prendre (`TODO.md:254`, Q3 b de T1222a).
- Widget « À prendre » (`client/src/app/navigation/widgets.js:46-49`) : vue `a_prendre` seule (notes sans responsable) ;
  les tâches confiées (vue `mes`) n'ont pas de widget.
- Liste encore « À faire » après la clôture : liste du CRM non rafraîchie (cache de la page).

### M15 – Deux 403 en console sur une liste sans droit – confirmé

- Le message du lot 9 de T1223a passe par le fournisseur de la liste (`client/src/app/pages/liste.js:155-165`), mais les
  lectures `POST /api/listes/lot` et `/api/listes/segments` (`client/src/pwa/regles.js:12`) partent quand même.
- Au TODO : non.

### Gênes du § 5

| Gêne | Constat dans le code | Au TODO |
| --- | --- | --- |
| Grille : Tab sort de la ligne (Nature, quantité) | Tab passe à la cellule **éditable** suivante, puis crée une ligne (`grille.js:20`, `:631-646`) ; une Nature non éditable est sautée. À rejouer | non |
| Grille : « ft » au lieu de « forfait » | La cellule affiche le code d'unité | non |
| Grille : Alt+Entrée ne crée pas d'enfant | Raccourci déclaré (`insererEnfant`, `raccourcis.json`) ; sous un Élément, pas d'enfant possible. À rejouer | non |
| Grille : « Modifications non enregistrées » après Ctrl+S | Non recherché ; à rejouer | non |
| Copie de devis sans mention « variante » | La copie garde l'objet ; `ent_copie_de_id` n'est pas montré | non |
| Réception : pas d'unités dans « Lignes à transformer » ; « Validé par le tiers » ambigu ; excédent annoncé après la création | Libellé du cycle du module Document ; alerte `RECEPTION_DEPASSEE` à la validation seulement (lot 11) | non |
| Stock : disponible absent du comptoir ; ~60 dépôts e2e ; INT-DEPOT en bas | Dépôts créés par les scénarios e2e, jamais nettoyés | non |
| Règlements : dates ISO | `echapper(e.date)` (`reglements.js:134`), `r.date` (`:150`) sans `formatDate` | oui (« échéance au format ISO », `TODO.md:288`) |
| Règlements : pas de « reste dû » dans la liste des factures ; « Reste à payer » ≠ « Net à payer » | Le reste comprend la retenue (`reste_a_payer`, `fr.json:5950`) | en partie (`TODO.md:277`, solde client) |
| Terrain : 420 px pour 390 px ; bouton Enregistrer fixé qui recouvre | — | 420 px oui (`TODO.md:289`) ; bouton non |
| Terrain : « Prévu 8:00 h » sans tâche | Horaire du calendrier (voir N1) | non |
| FE « En erreur » sans explication | Liste des flux sans le détail des écarts | non |

## 2. Questions

Les questions marquées **(B)** bloquent le plan (découpe ou modèle de données). Chaque question a une recommandation ;
statut : **répondues le 23/12/2026** (« ok pour les recommandations. Lance le dev ») : recommandation retenue partout.

### Stock et droits du magasinier (B2)

**Q1 (B). Comment donner au magasinier les droits sur les pièces de stock ?**
- a) Nouveau point d'accroche du module Document, `SpecialisationDocument.ActionsAccordeesAsync(u, type, ct)` (vide par
  défaut), lu par `PeutAsync` et `ActionsAsync` (`DocumentService.cs:74-83`) ; le cœur accorde à un magasinier
  (`MagasinierAsync`) CONSULTER, CREER, MODIFIER, VALIDER sur la famille S. Pas de SQL ; les droits du profil restent
  intacts ; l'interface voit les mêmes actions (`definition.droits`).
- b) Script `db/1.12_droits_stock_saisie.sql` : `documents/S` (CONSULTER, CREER, MODIFIER, VALIDER) au profil SAISIE, et
  contrôle « magasinier » à la validation des pièces de stock qui mouvementent (cœur). Tout profil SAISIE pourrait alors
  créer des brouillons de stock.
- c) Les routes du magasin créent et valident leurs pièces au nom du système après `Exiger` ; `S_SORTIE` par
  `/documents` reste refusée.
- **Recommandation : a)**. La règle Q6 a (service LOGISTIQUE) ne s'exprime pas en profil ; a) l'applique partout (comptoir,
  pièce, agents) sans élargir SAISIE. Bloquante : lot du module Document avant le cœur.
- Statut : Répondu (23/12/2026) : recommandation retenue.

**Q2 (B). Traiter maintenant la validation du bon de réception par le magasinier (Q8 de T1223a) ?**
- a) Oui, par le point d'accroche de Q1 : VALIDER sur `A_RECEPTION` accordé au magasinier, refusé (avec proposition
  « Demander la validation ») si une ligne dépasse la commande (`RECEPTION_DEPASSEE` du lot 11) ; c'est l'option c) de Q8.
- b) Non, rester au TODO ; la magasinière demande la validation (N4 corrigé).
- **Recommandation : a)**. Sans elle, le stock ne bouge pas (audit, point 1) ; le contrôle du dépassement existe déjà.
- Statut : Répondu (23/12/2026) : recommandation retenue.

### Retenue de garantie (M12)

**Q3 (B). Base de la retenue de garantie ?**
- a) **TTC net** (règle écrite `CONCEPTION-MARCHES-REGLEMENTS.md:455` et intention du code, `PostesMarche.cs:160-162`) :
  corriger le calcul.
- b) HT net (résultat actuel) : réécrire la règle et passer la base à `HT_NET` dans `PostesMarche`.
- **Recommandation : a)**. La retenue garantit le paiement des réserves ; elle porte, en usage courant, sur le montant
  TTC des situations, et c'est ce qui est écrit et codé. Les factures déjà validées (SI2026-00026, SI2026-00027) ne se
  recalculent pas : un éventuel écart se corrige par avoir, hors de ce plan.
- Statut : Répondu (23/12/2026) : recommandation retenue.

**Q4 (B). Où corriger le calcul ?**
- a) Cœur : `PostesMarche.Appliquer` ajoute une ligne TVA à la racine (s'il n'y en a pas) avant de placer un poste TTC,
  comme les autres créations du serveur. C# seul, test `PostesMarcheTests`.
- b) Module Document : sans ligne TVA, le moteur calcule la TVA avant le premier poste TTC de la racine (règle répliquée
  JS / C#, cas dans `modules/document/tests/cas`). Change le calcul de toute pièce dans ce cas.
- c) a) + avertissement du moteur `PIED_TTC_AVANT_TVA` (poste TTC calculé sans TVA ; règle répliquée, code dans
  `codes.js` ↔ `Codes.cs` du module).
- **Recommandation : a)**. L'éditeur ajoute déjà la ligne TVA à la saisie manuelle (`editeur-document.js:238`) : seul le
  serveur l'oublie. b) et c) restent possibles si le lot trouve d'autres pièces dans ce cas.
- Statut : Répondu (23/12/2026) : recommandation retenue.

**Q5. Retenue visible sur la facture d'avancement en brouillon ?**
- a) Appliquer les postes du marché aussi à la transformation (situation → facture d'avancement) et à chaque
  enregistrement d'un brouillon de facture du marché.
- b) Ligne d'information seulement (« retenue de 5 % appliquée à la validation »).
- **Recommandation : a)**. La pièce montre alors son net à payer réel avant de valider (C-N4).
- Statut : Répondu (23/12/2026) : recommandation retenue.

### Avancement et validation (C-N2, C-N4)

**Q6 (B). Base du « Déjà facturé / Reste à facturer » d'une situation ?**
- a) Garder la base des lignes, libellés « Déjà facturé (avant remise de pied) » / « Reste à facturer (avant remise de
  pied) » quand le pied a une remise ou une majoration HT.
- b) Ramener le bloc sous les totaux au **net HT** : précédent et période des lignes multipliés par le rapport
  HT net / HT des lignes du cumul (postes de pied HT en %), comme la fiche du marché ; les colonnes de la grille restent
  par ligne (infobulle « montants des lignes, avant remise de pied »). Règle répliquée (`infoSituation` ↔
  `InfoSituation`), cas « remise de pied 3 % » dans `modules/document/tests/cas`.
- c) Les deux bases dans le bloc.
- **Recommandation : b)**. Le gérant compare avec la fiche du marché ; un seul chiffre, la même base. Bloquante : règle
  répliquée, lot du module Document.
- Statut : Répondu (23/12/2026) : recommandation retenue.

**Q7. Fenêtre de validation d'une situation ou d'une facture d'avancement : quoi ?**
- Proposition, sur le modèle du résumé des achats (`resumeValidationAchat`) :
  - situation : marché, n° de situation, cumul HT, déjà facturé, reste à facturer (base de Q6), retenue « 5 % appliquée
    à la facture d'avancement » ;
  - facture d'avancement : période HT, TVA, TTC, retenue, net à payer, et les situations facturées ;
  - sans la marge (hors portée de `margeAffichee`).
- **Recommandation : oui**, fenêtre toujours ouverte pour ces deux types.
- Statut : Répondu (23/12/2026) : recommandation retenue.

### Règlements (C-N3, § 5)

**Q8. « Répartir » face à une retenue non exigible ?**
- a) Ne jamais la proposer (règle `aRepartir`) : la répartition sert les échéances de la pièce, puis les autres ; le
  surplus reste non pointé, avec le message « Retenue de garantie non exigible : à pointer à la main si le client la
  paie ». Pointage manuel toujours possible.
- b) La servir en dernier (après les échéances de la pièce, avant les autres pièces).
- c) La servir en dernier de tout.
- **Recommandation : a)**. Une retenue n'est due qu'à la réception ou à la levée des réserves ; la proposer, même en
  dernier, fausse le reste dû.
- Statut : Répondu (23/12/2026) : recommandation retenue.

**Q9. « Reste à payer » et « Net à payer » ; reste dû dans la liste des factures ?**
- Proposition : « Reste à payer » devient « Reste à payer (retenue comprise) » avec une ligne « dont retenue non exigible » ;
  colonne « Reste dû TTC » dans la liste des factures clients (vue de liste du cœur ; si la vue ne l'expose pas, mineure
  `db/1.12_…`, ou `1.13` selon Q1).
- **Recommandation : oui pour le libellé** ; la colonne de liste seulement si elle tient dans le lot sans script, sinon au
  TODO avec le solde client (`TODO.md:277`).
- Statut : Répondu (23/12/2026) : recommandation retenue.

### Demandes de validation et demandes d'achat (N4, C-N5)

**Q10. À qui adresser la demande de validation d'une pièce sans service ?**
- a) Au service du **demandeur** (service dont il est membre ; le premier par ordre de libellé s'il en a plusieurs),
  confiée à son responsable ; si le demandeur est ce responsable, au responsable du service parent ; sinon à prendre.
- b) À un service valideur paramétré par famille de type (nouvelle colonne, script SQL).
- c) Aux comptes qui ont VALIDER sur le type (route à créer, Q13 de T1223a).
- **Recommandation : a)**, service et responsable préremplis et modifiables. c) reste au TODO.
- Statut : Répondu (23/12/2026) : recommandation retenue.

**Q11 (B). Demande d'achat (ou toute pièce) en double : comment s'en défaire ?**
- a) « Supprimer » dans la page d'un brouillon pour qui a SUPPRIMER sur le type ; la liste suit le droit au lieu de
  `estAdmin()` ; à la suppression, les tâches `VALIDATION` ouvertes de la pièce sont closes (comme à la validation,
  `CloreDemandesValidationAsync`). Droits par défaut inchangés (l'administrateur peut accorder SUPPRIMER au profil).
- b) Action « Abandonner » : un brouillon passe ANNULE (nouvelle transition du module Document, historique gardé), tâche
  close.
- c) a) + b).
- **Recommandation : a)**. Le module sait déjà supprimer un brouillon et en garder la trace ; b) demande une transition
  nouvelle dans le cycle. Bloquante : a) reste dans le cœur, b) ajoute un lot du module Document.
- Statut : Répondu (23/12/2026) : recommandation retenue.

### Marge, unités, notifications (M9, M4, M1)

**Q12. Marge du gérant sur un devis composé par collage ?**
- Proposition : (1) une pièce n'est « transformée » pour la marge que si elle a un lien de transformation
  (`document_lien`, type TRANSFORMATION) ou une présentation d'avancement, pas pour des lignes collées ; (2) la marge
  figure aussi dans la barre sous la grille ; (3) `panneaux-btp.js:765` passe en décimal.
- **Recommandation : oui** pour les trois, après vérification sur DV2026-00198. La règle de visibilité (Q18 c) ne change pas.
- Statut : Répondu (23/12/2026) : recommandation retenue.

**Q13. Unité changée vers une unité inconnue de l'article ?**
- a) Avertir : « Pas de conversion connue de m2 vers u pour BA13 : prix inchangé » et proposer d'ouvrir l'article pour
  ajouter la conversion ; charger l'article s'il ne l'est pas.
- b) Refuser une unité inconnue de l'article.
- **Recommandation : a)**. Le garde-fou `UNITE_TRANSFORMEE` / `STK_UNITE` bloque déjà plus loin.
- Statut : Répondu (23/12/2026) : recommandation retenue.

**Q14 (B). Notifications d'une tâche close, et tâches confiées à l'accueil ?**
- a) Lot du module Notifications : marquer traitées les notifications d'un élément (`ntf_type_element`,
  `ntf_id_element`) pour tous leurs destinataires, appelé par le cœur quand une note passe TERMINE (clôture d'une demande
  de validation, prise d'une note à prendre : Q3 b de T1222a). Widget d'accueil « Mes tâches » (vue `mes`) parmi les
  widgets par défaut.
- b) Rester au TODO ; widget seulement.
- **Recommandation : a)**. Le défaut est revu à chaque campagne ; pas de script (colonnes existantes). Bloquante : ajoute
  un lot du module Notifications.
- Statut : Répondu (23/12/2026) : recommandation retenue.

### Libellés et petits choix (§ 5)

**Q15. Terrain : « Prévu 8:00 h » sans tâche ?**
- Proposition : « Horaire 8:00 h » (horaire du calendrier) toujours ; « Planifié … » seulement s'il y a des tâches et
  qu'il diffère (N1 corrigé).
- **Recommandation : oui.**
- Statut : Répondu (23/12/2026) : recommandation retenue.

**Q16. Copie d'un devis : comment la distinguer ?**
- a) Mention « Copie de DV2026-00198 » dans l'entête et colonne « Copie de » dans la liste des devis (`ent_copie_de_id`),
  objet inchangé.
- b) Objet suffixé « (variante) » à la copie.
- **Recommandation : a)**. L'objet est une donnée de l'utilisateur ; on ne le réécrit pas.
- Statut : Répondu (23/12/2026) : recommandation retenue.

**Q17. Libellé « Validé par le tiers » sur une réception ou une commande fournisseur ?**
- Proposition : libellé par famille dans le dictionnaire du module Document : « Confirmé par le fournisseur » (achats),
  « Accepté par le client » (ventes).
- **Recommandation : oui**, texte seulement (aucun code ni statut ne change).
- Statut : Répondu (23/12/2026) : recommandation retenue.

**Q18. Unité affichée dans la grille : code (« ft ») ou libellé (« forfait ») ?**
- a) Libellé court de l'unité dans la cellule, code en saisie.
- b) Code dans la cellule, libellé en infobulle.
- **Recommandation : b)**. La colonne reste étroite et la saisie au clavier se fait par code.
- Statut : Répondu (23/12/2026) : recommandation retenue.

## 3. Correctifs sans question (mis directement au plan)

- N1 : `minutesPlanifiees` sans `× 60`, test corrigé.
- C-N1, C-N6 : rejouer ; grille : saisie abandonnée signalée (ou reportée sur la ligne renumérotée), garde sur le
  double rendu au `blur`, message générique traduit au lieu du texte brut.
- M11 : le message après validation nomme le statut obtenu (« Document validé : CF2026-00105 · Envoyé »).
- M15 : liste sans droit `listes` : aucune lecture lancée.
- M6 / N5 : rejouer ; reste à recevoir lisible (reçu / commandé dans l'entête).
- Réception : unités dans « Lignes à transformer » ; alerte d'excédent dans la fenêtre Transformer, avant la création.
- Stock : disponible du dépôt au comptoir ; nettoyage des dépôts des scénarios e2e, tri des dépôts par code.
- Règlements : dates par `formatDate`.
- Terrain : largeur (420 px), bouton Enregistrer qui ne recouvre plus les actions.
- FE « En erreur » : nombre d'écarts bloquants et lien vers le détail dans la liste.
- Liste des tâches du CRM rafraîchie après la clôture d'une demande (publication `SUJET_FENETRE.ENREGISTRE`).
