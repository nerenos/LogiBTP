# Campagne d'usage T1223a : plan par lots

> Audit : [usage-2026-12-23-T1223a.md](../../audits/usage-2026-12-23-T1223a.md) ; constats, questions et décisions du
> 23/12/2026 : [usage-t1223a-questions.md](usage-t1223a-questions.md) (26 questions, toutes répondues : recommandations
> retenues).
> Ordre : socle, modules (Document, GED, Stock), puis cœur. Un lot = un module ou le cœur seul.
> Aucun texte, icône ni couleur en dur (module Personnalisation) ; codes dans `codes.js` ↔ `Codes.cs`.
> Lignes de code relevées le 23/12/2026 sur `main` (merge de la PR #85), par recherche directe : `graphify` est absent
> de l'environnement.

| Lot | Titre | Module | Dépend de | Statut |
|---|---|---|---|---|
| 1 | Touche Suppr : vider la cellule ; Ctrl+Suppr supprime la ligne | socle | — | FAIT (23/12/2026) |
| 2 | Soldes : excédent au lieu d'un reste négatif « soldé » | `modules/document` (règle répliquée) | — | FAIT (23/12/2026) |
| 3 | Avancement : libellés d'une situation (déjà facturé, reste à facturer) | `modules/document` | — | FAIT (23/12/2026) |
| 4 | GED : référentiel lisible sans droit de paramétrage | `modules/ged` | — | FAIT (23/12/2026) |
| 5 | Stock : refus de gestion expliqué | `modules/stock` | — | FAIT (23/12/2026) |
| 6 | Situations : numéro à la validation, bouton renommé, retenue, brouillon existant | cœur | 3 | FAIT (23/12/2026) |
| 7 | Notifications « tâche confiée » et clôture des demandes de validation | cœur (serveur, SQL) | — | FAIT (23/12/2026) |
| 8 | « Demander la validation » : valideur proposé, depuis Transformer | cœur (client) | 7 | FAIT (23/12/2026) |
| 9 | Droits visibles : magasin, liste sans droit, planning sans 403 | cœur | 5 | FAIT (23/12/2026) |
| 10 | Unité et prix des lignes d'achat et de stock | cœur (client) | — | FAIT (23/12/2026) |
| 11 | Commande d'achat : reçu, reste, dépassement, confirmation de validation | cœur | 2 | FAIT (23/12/2026) |
| 12 | Marge nette : postes de pied et « non calculable » | cœur (règle répliquée) | — | FAIT (23/12/2026) |
| 13 | Conflit de saisie : rechargement au verrou, fusion en ligne | cœur (client) | — | FAIT (23/12/2026) |
| 14 | Facturation : pièce créée au bon moment, contrôle FE sans 500, Répartir, devis copié | cœur | — | FAIT (23/12/2026) |
| 15 | Terrain, préparateur des testeurs, e2e et documentation | cœur, scripts | 1 à 14 | FAIT (23/12/2026) |

Les lots 6, 8, 9, 11, 13 et 14 touchent `client/src/app/pages/document.js` ou `client/personnalisation/fr.json` : les
jouer l'un après l'autre, pas en parallèle.

## Écarts avec les constats et les réponses

Relus dans le code, ils précisent le contenu des lots sans changer les réponses.

- **Q1 (libellés)** : les titres des colonnes d'avancement (`avt_precedent`, `avt_pct_prec`…) et les lignes
  « Précédent » / « Montant de la période » des totaux sont dans le **module Document**
  (`modules/document/js/personnalisation/fr.json:266-267`, `:500-510` ; colonnes `editeur-document.js:1440-1500`). D'où
  le lot 3, séparé du lot 6 (cœur).
- **Q13 (valideur)** : il n'existe pas de route qui liste les comptes ayant VALIDER sur un type. Le lot 8 propose le
  **responsable du service** de la pièce ; sans responsable, la tâche reste à prendre par le service (comportement
  actuel). Lister les valideurs reste au TODO.
- **Q14 (clôture)** : une note n'a pas de marqueur fiable de « demande de validation » (seul l'objet est rédigé). Le lot 7
  ajoute un **type de note** `VALIDATION` (`crm_type_note`, comme `RELANCE` dans `db/267`), seul script SQL du plan.
- **Q17 (unité)** : la cause est côté client (`uniteLigne`, `client/src/app/bibliotheque/appel.js:27-33`). Le serveur ne
  pose pas d'unité à l'appel d'un article, sauf la demande terrain (`TerrainBibliothequeBtp.cs:126`, `UniteDemande`), qui
  a déjà sa règle. Pas de parité JS / C# à écrire.
- **Q18 (dépassement)** : la règle `Soldes.Etat` est répliquée (`soldes.js` ↔ `Soldes.cs`, jeu
  `modules/document/tests/soldes/01_reste_solde.json`) ; l'avertissement de validation passe par
  `AvertissementsAsync` du cœur (`SpecialisationBtp.cs:282`), d'où le partage entre les lots 2 et 11.
- **Q26 (1) « Nouvelle facture »** : la page Marchés à facturer ne crée une pièce qu'à partir d'un marché
  (`marches-a-facturer.js:121`, route `Structure.cs:175-205`). Le geste exact qui a produit la facture 1838 (type
  Facture, sans tiers) n'est pas identifié : le lot 14 commence par le reproduire.
- **Q26 (4) Répartir** : `proposerPointage` sert les échéances ouvertes du tiers **de la plus ancienne à la plus
  récente** (`client/src/app/pages/reglements.js:166-173`). La retenue d'une facture, échue un an après, passe donc
  après les autres factures : c'est la règle, pas un défaut. Le lot 14 sert d'abord la pièce d'où l'on vient.
- **M3 planning** : la page Planning appelle déjà `/planning/parametres` avec un `catch` (`planning.js:194`), mais le
  403 est journalisé et compté. Le lot 9 ne l'appelle qu'avec le droit, comme le widget GED (lot 4 de T1222a).
- **M15** : le widget « Derniers documents » exige `documents` mais son titre mène à une liste qui exige `listes`
  (`widgets.js:134`).

---

## Lot 1 : touche Suppr de la grille (socle) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `socle/js/src/ui/raccourcis.json` (`:16`), `socle/js/src/ui/grille.js` (actions de ligne, menu
  `:731`), `socle/js/personnalisation/fr.json` (libellé du menu), `socle/js/test/raccourcis.test.js` et un nouveau
  `socle/js/test/grille-vider.test.js`.
- **Contenu** (Q21 a) :
  - `supprimer` passe à `Ctrl+Delete`. Une nouvelle action `vider` (`Delete`) vide la cellule active si elle est
    éditable, comme une saisie vide, en une étape annulable.
  - Sélection de plusieurs lignes : `Delete` vide les cellules éditables de la colonne active sur ces lignes.
  - Le menu contextuel affiche le nouveau raccourci (généré depuis `raccourcis.json`, rien en dur).
  - Vérifier les écrans qui appellent `actionDe(e, 'grille')` avec `supprimer` (documents, métrés, listes éditables) :
    aucun ne doit garder un test de touche propre.
- **Critère de fin** : `npm test --workspace socle/js` vert ; cas : Suppr vide une cellule, Ctrl+Suppr supprime la
  ligne, Ctrl+Z restitue dans les deux cas, cellule non éditable inchangée.

## Lot 2 : soldes, excédent au lieu d'un reste négatif (module Document, règle répliquée) : FAIT (23/12/2026)

- **Agent** : `lot-dev` puis `revue-parite`. **Modèle** : sonnet.
- **Fichiers** : `modules/document/js/src/soldes.js`, `modules/document/dotnet/LogiBTP.Documents/Calcul/Soldes.cs`,
  `modules/document/tests/soldes/01_reste_solde.json`, `modules/document/js/ui/editeur-document.js` (`:1393-1399`),
  `modules/document/js/personnalisation/fr.json`.
- **Contenu** (Q18 a) :
  - `EtatSolde` gagne `Excedent` (quantité au-delà du parent, positive ; 0 sinon). Reste, soldée et quantité à solder
    inchangés : une ligne en excédent reste soldée (pas de reliquat à transformer).
  - Éditeur : une ligne en excédent affiche « Excédent 80 » (classe du thème d'avertissement) au lieu de
    « ✔ seuil » ; infobulle avec la quantité du parent.
  - Cas du jeu : excédent sur parent positif, sur parent négatif (avoir), reste exactement nul.
- **Critère de fin** : `npm test --workspace modules/document/js` et `dotnet test` du module verts ; `revue-parite`
  sans écart.

## Lot 3 : libellés de l'avancement d'une situation (module Document) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `modules/document/js/ui/editeur-document.js` (colonnes `:1440-1500`, totaux), `modules/document/js/personnalisation/fr.json`
  (`:266-267`, `:500-510`), un nouveau `modules/document/js/test/avancement-libelles.test.js`.
- **Contenu** (Q1 a) : sur une pièce de présentation cumulée (C), les colonnes et les totaux disent ce qu'ils
  calculent :
  - `avt_precedent` → « Déjà facturé », `avt_pct_prec` → « % facturé », `avt_qte_prec` → « Qté facturée » ;
  - totaux : « Déjà facturé » et « Reste à facturer » au lieu de « Précédent » et « Montant de la période » ;
  - infobulles : « Factures d'avancement validées du marché, hors situations ».
  - Présentation P (facture d'avancement) : libellés actuels.
  - Aucune règle de calcul ne change.
- **Critère de fin** : tests du module verts ; cas : titres selon la présentation C ou P.

## Lot 4 : référentiel GED lisible sans droit de paramétrage (module GED) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `modules/ged/dotnet/LogiBTP.Ged.Web/Extensions.cs` (`:57`), `ServiceGed.cs` (`Parametres`, `:41`),
  `modules/ged/js/src/fournisseurs.js` (`:72`, fournisseur mémoire compris), `modules/ged/js/ui/explorateur.js`
  (`:240`, `:712`), tests JS et C# du module.
- **Contenu** (M3) :
  - Nouvelle route `GET /referentiel` : catégories actives, tailles maximales (dépôt, aperçu) et règles de classement
    utiles au dépôt, **sans** l'adresse de copie cachée ni les autres réglages. Sous le préfixe `/api/ged` (mode Module,
    nœud `ged`, `SpecialisationDroitsBtp.cs:223`) : rien à déclarer dans le cœur.
  - `fournisseur.referentiel()` ; l'explorateur et la fenêtre de dépôt l'utilisent. `/parametres` reste réservé à
    l'écran de paramétrage.
- **Critère de fin** : tests du module verts ; cas : référentiel sans champ réservé ; explorateur démarré sans appel à
  `/parametres`.

## Lot 5 : refus de gestion du stock expliqué (module Stock) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `modules/stock/js/src/codes.js`, `modules/stock/dotnet/LogiBTP.Stock/Codes.cs`,
  `CodesTests`, `ServiceStock.cs:232`, `ServiceInventaire.cs:116`, `ServiceApprovisionnement.cs:59`,
  `ServiceTracabilite.cs:126`, `modules/stock/js/personnalisation/fr.json`.
- **Contenu** (Q7 a) : code d'erreur `GESTION_STOCK_REFUSEE` (403) à la place de `AccesRefuse("GERER_STOCK")`, avec un
  message métier : « Réservé aux magasiniers (membres d'un service Logistique) et aux administrateurs ». Le
  libellé de la règle vient de la spécialisation (`PeutGererAsync`) pour que le cœur puisse le préciser.
- **Critère de fin** : tests du module verts, parité des codes vérifiée.

## Lot 6 : situations (cœur) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `src/LogiBTP.Api/Btp/SpecialisationBtp.cs` (`NumeroterAvancement` `:548-560`, validation `:528`),
  `src/LogiBTP.Api/Btp/Structure.cs` (`:197`, création depuis le marché), `client/src/app/pages/document.js`
  (`prechargerSituation` `:1487-1503`, bouton `:114`, `:756`, `rendreAvancement`), `client/src/app/editions/modeles.js`
  (`:97`), `client/personnalisation/fr.json` (`document_btp.page.precharger`, `avancement`), tests `EmissionFactureTests`
  ou `tests/cas`, `client/test/`.
- **Contenu** :
  - **Numéro** (Q2 a) : plus de numéro à la création d'une situation (S ou D) ; il est donné à la validation
    (`NumeroterAvancement`, inchangé). Le brouillon affiche « n° provisoire ». À la validation, un numéro saisi déjà pris
    par une pièce valable du même type est refusé (code `NUMERO_SITUATION_PRIS` dans `Codes.cs` ↔ `codes.js`). Les
    factures d'avancement gardent le numéro dès la création (Q29 inchangé pour elles).
  - **Bouton** (Q4) : « Reprendre la situation de production du mois » sur une situation de travaux, « … de travaux »
    sur une situation de production ; « aucune » dit lequel manque.
  - **Brouillon existant** (Q3 b) : à la création d'une situation, si une autre situation du même type est en brouillon
    sur le marché, avertissement : « La situation n° … (brouillon) n'est pas validée : la saisie part de la dernière
    situation validée ».
  - **Retenue** (Q5 a) : bloc sous les totaux d'une situation : « Retenue de garantie 5 % : appliquée à la facture
    d'avancement » (taux lu sur le marché, `mar_retenue_pct`).
  - Modèle d'édition : colonne « Précédent HT » libellée « Déjà facturé HT » sur une situation (condition de la
    présentation). **Non fait** : le titre d'une colonne de modèle est un texte fixe, sans condition ; reporté au TODO.
  - Test : `NumeroSituationBaseTests` (base `LOGIBTP_TEST_PG`).
- **Critère de fin** : `npm test` et `dotnet test LogiBTP.slnx` verts ; cas : deux situations en brouillon puis
  validées dans l'ordre → n° 1 et 2 ; numéro saisi en double refusé ; facture d'avancement numérotée dès la création.

## Lot 7 : notifications des tâches confiées et clôture des demandes de validation (cœur, serveur) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `db/1.11_crm_type_validation.sql` (nouveau, puis `npm run manifeste`), `src/LogiBTP.Api/Btp/NotificationsBtp.cs`,
  enregistrement de la source (`AddSourceNotifications`), `src/LogiBTP.Domaine/Codes.cs` ↔ `client/src/app/codes.js`
  (`TYPE_NOTE.VALIDATION`), `SpecialisationBtp.cs` (après la validation, `:500-540`), tests (comme
  `NotesAPrendreBaseTests`).
- **Contenu** :
  - **Type de note** : `INSERT INTO crm_type_note (tno_code, tno_libelle, tno_icone, tno_ordre) VALUES ('VALIDATION',
    'Demande de validation', …) ON CONFLICT DO NOTHING`.
  - **Source « tâche confiée »** (Q12 a), `SourceTachesConfiees`, type `crm / CONFIEE` : une notification au
    responsable (`not_responsable_id` → `ind_utilisateur`) à la création ou au changement de responsable
    (`crm_note_historique`, `RESPONSABLE` avec `nhi_apres` non nul), et à chaque destinataire ajouté
    (`crm_note_destinataire`), sauf à l'auteur de l'événement. Même clé et même ancienneté (7 jours) que
    `SourceNotesAPrendre` ; note privée ou RGPD masquée de la même façon ; lien `/crm/note/{id}`.
  - **Clôture** (Q14 a) : à la validation d'une pièce, les notes de type `VALIDATION` ouvertes liées à son groupe
    d'indices (`crm_note_lien`, `document`, `ent_groupe_id`) passent à `TERMINE`, avec une entrée `ETAT` dans
    l'historique (`nhi_par` = le valideur), dans la transaction de la validation. Module CRM inactif : rien.
- **Critère de fin** : `dotnet test LogiBTP.slnx` vert ; cas : responsable notifié, auteur non notifié, destinataire
  notifié, réassignation notifiée une fois, demande close à la validation.

## Lot 8 : « Demander la validation », valideur proposé et accès depuis Transformer (cœur, client) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/documents/demande-validation.js` (`:28-38`), `client/src/app/crm/crm.js` (`:91-104`,
  paramètres de l'adresse), `client/src/app/pages/document.js` (fenêtre Transformer, refus `SOURCE_NON_VALIDEE`),
  `client/personnalisation/fr.json`, `client/test/demande-validation.test.js`.
- **Contenu** :
  - (Q13 a) La note préremplie porte le type `VALIDATION` et, si le service de la pièce a un responsable, ce
    responsable (`responsable_id`) ; sinon elle reste à prendre par le service.
  - (Q9) Refus `SOURCE_NON_VALIDEE` (transformation d'un brouillon) : la fenêtre d'erreur propose « Demander la
    validation » quand `etatValidation(...).demander` est vrai, et nomme ce qui manque (« Votre profil ne valide pas les
    {{type}} »). Même proposition dans la fenêtre Transformer quand la source est en brouillon.
- **Critère de fin** : `npm test --workspace client` vert ; cas : adresse avec responsable et type, sans responsable,
  refus de transformation qui propose la demande.

## Lot 9 : droits visibles (cœur) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `src/LogiBTP.Api/Btp/MagasinBtp.cs` (`Exiger` `:44-49`, nouvelle route `GET /acces`),
  `src/LogiBTP.Api/Btp/StockBtp.cs` (`MagasinierAsync` `:172`), `client/src/app/stock/magasin.js`,
  `client/src/app/navigation/widgets.js` (`:134`, `:125`), `client/src/app/pages/liste.js`, `client/src/app/pages/planning.js`
  (`:194`, `:1270`), `client/personnalisation/fr.json`, `client/test/widgets.test.js`.
- **Contenu** :
  - (Q7 a) Magasin : `GET /api/stock/magasin/acces` → `{ peut_gerer }` (même règle que `Exiger`). Sans le droit, les
    boutons Sortie et Retour sont grisés, avec l'infobulle du lot 5 ; le refus serveur utilise le code du lot 5.
  - (Q10 a) Widgets « Derniers documents » et « Documents par statut » : titre cliquable seulement avec le droit
    `listes`. Page de liste : sur un 403, message « Votre profil ne donne pas accès à ces données » au lieu d'une liste
    vide.
  - Planning : `/planning/parametres` appelé seulement si `app.peut('parametres', CONSULTER)`, valeurs par défaut sinon.
- **Critère de fin** : `npm test` et `dotnet test LogiBTP.slnx` verts ; cas : widget sans lien sans `listes`, planning
  sans appel en 403 pour un profil SAISIE, magasin grisé pour un non-magasinier.

## Lot 10 : unité et prix des lignes d'achat et de stock (cœur, client) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `client/src/app/bibliotheque/appel.js` (`uniteLigne`, `prixArticle`, `prixUnite`, `unitesArticle`,
  `valeursArticle`, `actualiser` `:27-120`, `:390-405`), `client/src/app/analyse-coefs.js` (`:360-372`),
  `client/src/app/analyse-calcul.js` (`:288`), `client/test/appel*.test.js`.
- **Contenu** (Q17 a) :
  - `uniteLigne(e, famille)` : vente (V) → unité de vente puis stock (actuel) ; achat et sous-traitance
    (`estFamilleAchat`) → unité d'achat, puis stock ; stock (S) → unité de stock. La famille vient de
    `editeur.definition.type.tyd_famille`.
  - `unitesArticle` propose d'abord l'unité du sens du document.
  - Les prix suivent l'unité (ratio inchangé). Vérifier sur une commande fournisseur que la ligne prend le **PA** (et
    non le PV) : la démo montrait 17,45 € le m2, soit le PV de PARP20. Si le PU d'achat part du PV, corriger dans le
    même lot.
  - « Actualiser depuis la bibliothèque » garde l'unité de la ligne (déjà le cas pour `prixUnite`).
  - Réalisé : le PU d'achat partait bien du PV (coefficients de l'article appliqués au PA). Hors vente, la ligne prend le
    PA sans coefficient, sans PV fixe ni remise de l'article ; rôle d'unité `ACHAT` ajouté aux suggestions.
- **Critère de fin** : `npm test --workspace client` vert ; cas : PARP20 en devis (m2), en commande fournisseur (pal,
  PA d'une palette de 60 u), en sortie de stock (u) ; BA13 en commande fournisseur (pl).

## Lot 11 : commande d'achat, reçu, reste, dépassement et confirmation (cœur) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `src/LogiBTP.Api/Btp/SpecialisationBtp.cs` (`AvertissementsAsync` `:282`), route des restes d'une
  source (à côté de `GET /documents/{id}/restes`, `client/src/app/api.js:684`), `client/src/calcul/colonnes-btp.js`,
  `client/src/app/editeur-btp.js` (colonnes), `client/src/app/documents/avertissements.js` (`:17`),
  `client/src/app/pages/document.js` (`valider`), `client/personnalisation/fr.json`, tests.
- **Contenu** :
  - (Q19) Commande fournisseur validée : colonnes virtuelles « Reçu » et « Reste » (quantités transformées à l'étape
    réception, même calcul que la fenêtre Transformer) et résumé dans l'entête (« 2 lignes à recevoir »). Lecture seule,
    rien d'écrit en base.
  - (Q18 a) Avertissement `RECEPTION_DEPASSEE` à la validation d'une réception (ou d'une facture fournisseur sans
    réception) dont une ligne dépasse la commande au-delà du seuil de solde (excédent du lot 2) : non bloquant, liste
    des lignes.
  - (Q24) Validation d'une pièce d'achat : la fenêtre de confirmation s'ouvre toujours, avec le tiers, le montant HT et
    le statut obtenu (« Envoyé : la commande sera marquée comme transmise au fournisseur »), sans la marge.
- **Critère de fin** : `npm test` et `dotnet test LogiBTP.slnx` verts ; cas : reste après réception partielle,
  avertissement à 120 pour 40, confirmation d'une commande fournisseur.

## Lot 12 : marge nette, postes de pied et « non calculable » (cœur, règle répliquée) : FAIT (23/12/2026)

- **Agent** : `lot-dev` puis `revue-parite`. **Modèle** : opus.
- **Fichiers** : `client/src/calcul/marge.js` (`:13-30`), `src/LogiBTP.Calcul/MargeNette.cs`, jeu de la règle (créé au
  lot 9 de T1222a), `client/src/app/documents/marge-affichee.js`, `client/src/app/panneaux-btp.js` (totaux),
  `client/personnalisation/fr.json`.
- **Contenu** :
  - (Q22 a) Les postes de pied **HT** (remises, majorations) entrent dans la vente, au prorata du total HT des lignes
    vendues (même base que le net du document) ; les postes TTC (retenue, compte prorata) n'y entrent pas.
  - (Q23) Résultat `sansPa` : nombre de lignes vendues sans prix de revient ; l'affichage dit « Marge non calculable :
    n lignes sans prix d'achat » au lieu d'un taux. Reproduire d'abord le « 0,00 (0 %) » du gérant (S1-2) pour en
    trouver la cause et l'inclure au jeu.
  - Cas : devis avec remise de pied de 3 % (attendu de l'audit : 3 884,67, 17,5 %), majoration de pied, poste TTC
    ignoré, lignes sans PA.
  - Réalisé : cause du « 0,00 (0 %) » (S1-2) = articles à PV imposé sans PA ; le moteur pose PA = PR = PV et les
    coefficients à 1, la marge est nulle par construction. Ces lignes comptent dans `sansPa` (comme un revient nul pour
    un montant non nul). Postes de pied : vente × (1 + Σ pieds HT / Σ HT vendu), retenues et postes hors cumul exclus.
    L'onglet Analyse ne compte pas les pieds : cas marqués `hors_analyse` dans le jeu. Parité vérifiée par le jeu
    commun (JS et C#) ; agent `revue-parite` non lancé.
- **Critère de fin** : `npm test`, `npm run exporter-resultats`, `dotnet test LogiBTP.slnx` verts ; `revue-parite` sans
  écart.

## Lot 13 : conflit de saisie (cœur, client) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `client/src/app/pages/document.js` (`prendreVerrou` `:423-449`, enregistrement `:985-1000`),
  `client/src/app/hors-ligne/` (`marquerAttente`, `ETAT_ATTENTE`), `client/personnalisation/fr.json`, `client/test/`.
- **Contenu** (Q25 a) :
  - Verrou obtenu après une lecture seule (« Réessayer » ou battement) : relire la version du serveur ; si elle a
    changé, recharger la pièce avant d'ouvrir la saisie, avec le message « Document modifié par {{utilisateur}} :
    rechargé ».
  - 409 en ligne : la saisie est gardée sur le poste (`marquerAttente`, état `CONFLIT`) comme pour une saisie hors
    ligne, et le message propose « Comparer et fusionner » (`/fusion/document/:id`).
- **Critère de fin** : `npm test --workspace client` vert ; cas : verrou repris sur une version plus récente →
  rechargement ; 409 en ligne → attente en conflit et lien de fusion.
- Réalisé : décision du rechargement testée (`verrouARecharger`, `client/test/verrou-conflit.test.js`) ; le 409 en
  ligne (`garderEnConflit`) passe par les méthodes privées de la page : pas de test unitaire, à couvrir en e2e.

## Lot 14 : facturation, règlements et devis copié (cœur) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `src/LogiBTP.Api/Btp/EmissionFactureBtp.cs` (`ControleAsync` `:766-770`, `EntreeAsync`),
  `client/src/app/pages/reglements.js` (`:166-173`), `SpecialisationBtp.cs` (`AvertissementsAsync`),
  `client/src/app/pages/document.js` (création d'une facture, à localiser), `client/personnalisation/fr.json`, tests.
- **Contenu** :
  - (Q26 2) Contrôle FE d'une pièce sans tiers, sans numéro ou sans ligne : réponse de contrôle avec les anomalies
    (`BT-44 vendeur/acheteur absent`, etc.), jamais un 500. Test sur une facture vide.
  - (Q26 1) Reproduire la création de la facture 1838 (type Facture, sans tiers) depuis « Marchés à facturer » ou
    « Nouvelle facture » ; la pièce ne doit être créée qu'au choix du marché ou du tiers. Si le geste n'est pas
    reproduit, le noter au TODO et passer.
  - (Q26 4) Règlements : ouverte depuis une pièce (`?piece=`), « Répartir » sert d'abord les échéances de cette pièce
    (retenue comprise), puis les plus anciennes. Message si une autre pièce est servie.
  - (Q20 a et b) Avertissement `COPIE_EN_BROUILLON` à la validation d'un devis s'il existe un autre devis en brouillon
    du même tiers et du même projet, au montant HT à ± 5 % ; infobulle de « Copier » sur un brouillon.
- **Critère de fin** : `npm test` et `dotnet test LogiBTP.slnx` verts ; cas : contrôle FE d'une pièce vide, répartition
  depuis une pièce, avertissement de copie.
- **Réalisé** : le 500 du contrôle FE ne s'est pas reproduit (pièce vide, marché, ligne sans TVA ou sans prix :
  `ControleFePieceVideTests`) ; toute panne non métier du contrôle rend désormais l'anomalie bloquante
  `CONTROLE_IMPOSSIBLE` (journalisée), jamais un 500. (Q26 1) non reproduit : « Nouveau » crée la pièce aussitôt,
  pour tous les types, par conception (`PageDocument.nouveau`) ; reporté au TODO. Copie d'un devis : message
  « copie créée en brouillon » à la place d'une infobulle (le bouton Copier de la liste ne connaît pas l'état de la
  ligne).

## Lot 15 : terrain, préparateur des testeurs, e2e et documentation (cœur, scripts) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `src/LogiBTP.Api/Btp/TerrainPointageBtp.cs` (`:138-155`), `client/src/app/terrain/pointage-terrain.js`
  (`:68`, `:182`), `scripts/testeurs/preparer.mjs` (`:14-21`, `:80-94`), `e2e/crm-notes.spec.ts`,
  `e2e/situations.spec.ts` (nouveau), `e2e/outils/`, `documentation/modules/CLIENT.md`, `SRC.md`, `DB.md`,
  `documentation/JOURNAL-LOTS.md`, `TODO.md`.
- **Contenu** :
  - (Q16) Terrain : chaque tâche renvoie sa durée planifiée du jour ; le bilan affiche « Planifié 7:00 · Horaire
    8:00 » quand ils diffèrent ; le type de pointage de la ligne est présaisi depuis la tâche (`type_mo`).
  - (Q6 a) Préparateur : salarié choisi sur le **poste** (Commercial, Conducteur de travaux, Comptable, Chef d'équipe)
    puis le service ; magasinier dans un service de nature `LOGISTIQUE`.
  - e2e : tâche confiée → notification du responsable et clôture à la validation ; deux situations successives
    (numéros, libellés « Déjà facturé ») ; profil SAISIE sans 403 sur une note et l'onglet GED.
  - Documentation et TODO : restes ci-dessous, ligne « Campagne d'usage T1223a » au TODO.
- **Critère de fin** : e2e verts sur un poste de développement (étiquette `@api`) ; `npm test` et
  `dotnet test LogiBTP.slnx` verts.
- **Réalisé** : le type de pointage était déjà présaisi depuis la tâche (`type_mo`) ; le bilan affiche « Planifié …
  · horaire … · saisi … » quand les heures planifiées du jour diffèrent de l'horaire (`minutesPlanifiees`). Le
  préparateur cherche d'abord le poste (fonction du rattachement, ajoutée aux membres d'un service), le magasinier
  seulement dans un service `LOGISTIQUE`. e2e ajoutés aux scénarios existants (`crm-notes`, `commercial-situations`),
  non exécutés dans le conteneur (pas de compte administrateur) : à lancer sur le poste.

---

## Points à signaler

1. **Suppr change pour toutes les grilles** (lot 1) : documents, métrés, listes éditables. Ctrl+Suppr devient le
   geste de suppression de ligne.
2. **Numéro de situation** (lot 6) : une situation en brouillon n'a plus de numéro ; les listes et les éditions d'un
   brouillon affichent « provisoire ». Les situations déjà numérotées en base gardent leur numéro.
3. **Un clic de plus** à la validation des pièces d'achat (lot 11), comme pour les ventes depuis T1222a.
4. **Volume de notifications** (lot 7) : chaque tâche avec responsable notifie. Les rappels existants restent.
5. **Unité d'achat** (lot 10) : les commandes déjà saisies ne changent pas ; seules les nouvelles lignes et
   « Actualiser » sont concernées.
6. **Lots à reproduire d'abord** : 12 (marge à 0 %) et 14 (facture vide). S'ils ne se reproduisent pas, la correction
   se limite à l'affichage et le reste va au TODO.

## Reporté au TODO

- Q3 a : partir d'une situation en brouillon (non retenu ; avertissement seulement).
- Q8 : validation seule du bon de réception par le magasinier quand il ne dépasse pas la commande (à concevoir après le
  lot 11).
- Q11 : marges visibles des profils SAISIE (décision de paramétrage).
- Q13 : lister les comptes ayant VALIDER sur un type pour proposer un valideur sans responsable de service.
- Q15 : notifier le salarié planifié.
- Q26 (3) : solde client (dû, échu, retenues) dans l'entête de la fiche client et du marché ; la page Règlements par
  tiers existe déjà (`/reglements`).
- Gênes non traitées de l'audit (§ 4) : objet par défaut non sélectionné, doublon « Matériaux Rhône-Alpes », annuaire
  de la commande fournisseur, F4 dans la grille, quantité « 1 » du magasin, échéance au format ISO, verrou sans
  expiration, pastille illisible du planning, page /terrain de 420 px.

## SQL à appliquer sur le poste

- `db/1.11_crm_type_validation.sql` (lot 7), seul script du plan. Prendre le numéro suivant si une autre mineure du
  cœur est publiée avant. Après `npm run manifeste`, mise à jour habituelle de chaque base, **avec ton accord écrit**.
