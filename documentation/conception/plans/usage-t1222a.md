# Campagne d'usage T1222a : plan par lots

> Audit : [usage-2026-12-23-T1222a.md](../../audits/usage-2026-12-23-T1222a.md) ; constats, questions et décisions du
> 23/12/2026 : [usage-t1222a-questions.md](usage-t1222a-questions.md) (22 questions, toutes répondues).
> Ordre : socle, module Document, puis cœur. Un lot = un module ou le cœur seul.
> Aucun texte, icône ni couleur en dur (module Personnalisation). Pas de nouvelle route `/api` dans ce plan.
> Lignes de code relevées le 23/12/2026, par recherche directe : `graphify` est absent de l'environnement.

| Lot | Titre | Module | Dépend de | Statut |
|---|---|---|---|---|
| 1 | `creerCombo` : options cherchées à la demande | socle | — | FAIT (23/12/2026) |
| 2 | Titre : la dernière cellule crée un Élément enfant | `modules/document` | — | FAIT (23/12/2026) |
| 3 | Notification des notes à prendre | cœur (serveur) | — | FAIT (23/12/2026) |
| 4 | Accueil et page document sans 403, widget « À prendre » | cœur (client) | — | FAIT (23/12/2026) |
| 5 | Salarié sans agence rattaché à la société de base | cœur (serveur, SQL) | — | FAIT (23/12/2026) |
| 6 | Individus de la structure dans tous les choix | cœur (client) | — | FAIT (23/12/2026) |
| 7 | Client du document différent de celui du marché ou du chantier | cœur (règle répliquée) | — | FAIT (23/12/2026) |
| 8 | Entête : coordonnées du nouveau tiers, champ Tiers en combo | cœur (client) | 1 | FAIT (23/12/2026) |
| 9 | Marge nette du document : règle répliquée | cœur (règle répliquée) | — | FAIT (23/12/2026) |
| 10 | Marge nette : totaux de l'entête et confirmation de validation | cœur (client) | 9 | FAIT (23/12/2026) |
| 11 | Aides de l'onglet Lignes | cœur (client) | 2 | FAIT (23/12/2026) |
| 12 | « Demander la validation » | cœur (client) | 3, 6, 10 | FAIT (23/12/2026) |
| 13 | Tests e2e et documentation | cœur | 1 à 12 | FAIT (23/12/2026) |

Les lots 4, 7, 8, 10, 11 et 12 touchent `document.js`, `panneaux-btp.js` ou `client/personnalisation/fr.json` : les jouer
l'un après l'autre, pas en parallèle.

## Écarts avec les constats

Relus dans le code, ils changent le contenu des lots, pas les réponses.

- **Q5** : la route existe déjà. `GET /api/structure/individus` (`src/LogiBTP.Api/Btp/IndividusStructure.cs:40`) lit la
  société de base et ses niveaux inférieurs ; seule la fiche chantier l'emploie (`individusStructure`,
  `panneaux-btp.js:69`). Le lot 6 la réutilise.
- **Q6** : `synchroniserSalarie` n'existe plus côté JS (`client/src/app/annuaire/salaries.js` ne contient que
  `rolesSalarie`). La règle est donc côté serveur seulement ; il n'y a rien à répliquer.
- **Q9** : `controlesValidation` ↔ `ControlerValidation` produit des erreurs **bloquantes**. Un avertissement va dans
  `controlesSaisie` (client) et `AvertissementsAsync` (`SpecialisationBtp.cs:282`).
- **Q13** : dans la grille, c'est **Tab** en fin de dernière cellule qui crée une ligne (`grille.js:640` puis `:606`).
  Entrée passe à la ligne du dessous (`:639`) et ne crée rien.
- **Q15** : une demande automatique existe déjà quand un valideur dépasse sa limite de montant (`MontantDepasseAsync`,
  `SpecialisationBtp.cs:413-430`). Le lot 12 reprend ses conventions (tâche, groupe d'indices, échéance à 2 jours).
- **Q18** : l'onglet Analyse calcule en `Number` (`analyse-calcul.js:38-66`), ce que le CLAUDE.md interdit pour un
  montant. Le lot 9 écrit la règle en décimal, répliquée avec celle de `MARGE_MIN` (`SpecialisationBtp.cs:318-330`).

---

## Lot 1 : options cherchées à la demande dans `creerCombo` (socle) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `socle/js/src/ui/combo.js`, `socle/js/src/ui/liste-deroulante.js`, `socle/js/test/combo.test.js`
  (nouveau).
- **Contenu** (Q12 b) : `creerCombo` ne connaît que des options fixes (`combo.js:15-24`). Deux options facultatives :
  - `rechercher(texte)` : promesse d'options, appelée après 250 ms de frappe. Une réponse arrivée après une frappe plus
    récente est ignorée. Une erreur laisse la liste vide.
  - `listeComplete(texte)` : appelée par F4 avec le texte tapé, à la place de l'ouverture de la liste locale.
  - Sans ces options, le comportement ne change pas.
- **Critère de fin** : `npm test --workspace socle/js` vert, avec les cas : filtre après recherche, réponse périmée
  ignorée, F4 transmet le texte tapé, combo à options fixes inchangé.

## Lot 2 : la dernière cellule d'un Titre crée un Élément enfant (module Document) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `modules/document/js/ui/editeur-document.js` (`inserer`, `:1653-1676`), une fonction pure du type et de la
  position d'insertion dans `modules/document/js/src/`, `modules/document/js/test/insertion.test.js` (nouveau).
- **Contenu** (Q13 b) :
  - Insertion `memeType` depuis un Titre : un **Élément enfant** au lieu d'un Titre frère. Seule la touche Tab en fin de
    dernière cellule passe par là (`grille.js:606`).
  - Si le Titre a déjà des enfants, le nouvel Élément est placé en dernier (`placer`, `arbre.js:65`).
  - Inchangés : Ctrl+Entrée, Ctrl+Maj+Entrée, Alt+Entrée, les autres types de lignes, les lignes limitées par règle.
- **Critère de fin** : `npm test --workspace modules/document/js` vert, avec les cas : Titre → Élément enfant, Élément →
  Élément, Sous-total et pied inchangés, lignes limitées → Texte.

## Lot 3 : notification des notes à prendre (cœur, serveur) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `src/LogiBTP.Api/Btp/NotificationsBtp.cs` (`SourceNotesAPrendre`), `src/LogiBTP.Api/Program.cs` (`:192`,
  `AddSourceNotifications`), `tests/LogiBTP.Calcul.Tests/NotesAPrendreBaseTests.cs` (nouveau, sur le modèle de
  `McpDocumentsBtpBaseTests.cs`).
- **Contenu** (Q1 a, Q2 a, Q3) : source `crm-a-prendre`, période d'une minute, type (`crm`, `A_PRENDRE`), niveau INFO,
  lien `/crm/note/{id}`. Elle ne produit rien si le module CRM est inactif, comme `SourceRappelsCrm`.
  - **Note à prendre** : mêmes conditions que la vue (`ServiceCrm.cs:188` et `:195`) : sans responsable, avec un service,
    non close, non archivée, et pas une réponse (`not_parent_id` nul).
  - **Événement** : le dernier de `crm_note_historique` parmi trois. Le déclencheur les écrit tous
    (`modules/crm/db/095_crm_schema.sql:84-101`) avec leur auteur dans `nhi_par` :
    - CREATION ;
    - SERVICE avec un `nhi_apres` non nul ;
    - RESPONSABLE avec un `nhi_apres` nul : c'est « Rendre au service » (`ServiceCrm.cs:408`), ou un responsable vidé.
  - **Destinataires** : `DestinatairesBtp.MembresAsync` du service actuel, sauf l'auteur de l'événement (comparaison sans
    casse).
  - **Pas d'historique ancien** : événements des 7 derniers jours seulement. Pour CREATION, la date retenue est la plus
    ancienne de `nhi_le` et `not_cree_le` : la reprise MDE insère de vieilles notes de service dont l'historique est daté
    du jour (`DomainesSuiviChantier.cs:312`).
  - **Jamais deux fois** : clé `crm-a-prendre:{not_id}:{srv_id}:{nhi_id}`, unique par utilisateur
    (`008_notification.sql:25`). Les 7 jours restent sous la purge (`PurgeJours`, 90 jours), qui efface les clés.
  - **Pas de date de dernière exécution** comme borne : elle avance même quand la source échoue
    (`PlanificateurNotifications.cs`), et des événements seraient perdus.
  - **Notes protégées** : l'objet d'une note privée ou RGPD n'est pas écrit dans la notification (même masquage que
    `ServiceCrm.cs:245`).
- **Critère de fin** : `dotnet test LogiBTP.slnx`, avec `LOGIBTP_TEST_PG` posée. Cas : création, changement de service et
  rendu → une notification par membre, aucune pour l'auteur ; second passage → aucune ; note de plus de 7 jours, note
  reprise, réponse, note close → aucune ; note privée → objet absent.

## Lot 4 : widget « À prendre » et profil sans 403 (cœur, client) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/navigation/widgets.js`, `client/src/app/pages/document.js` (`:343`, `:361`),
  `client/personnalisation/fr.json` et `images/icones.json`, `client/test/widgets.test.js` (nouveau).
- **Contenu** (Q4 a, Q20 a) :
  - Widget `crm-a-prendre` : `api.crm.notes({ vue: 'a_prendre' })`, 8 lignes au plus, lien `/crm?vue=a_prendre`, module
    CRM et droit `crm`. Ajouté à `WIDGETS_DEFAUT` (`:135`).
  - Widget Alertes (`:63-79`) : `ged.parametres()` n'est appelé qu'avec `app.peut('parametres', CONSULTER)`. Sans ce
    droit, l'alerte « hors coffre » n'est pas calculée ; les autres restent.
  - Tous les widgets : une erreur `ACCES_REFUSE` devient un texte du dictionnaire, posé dans `catalogueWidgets`. Le module
    Navigation, qui affiche le message, ne change pas.
  - Page document : `referentielEmissionFe()` seulement avec `app.peut(NOEUD_FE, CONSULTER)`, `comptabilite.regle()`
    seulement avec `app.acces('comptabilite')`. Sans droit : `null`, comme aujourd'hui après l'erreur.
- **Critère de fin** : `npm test --workspace client` vert. Cas : sans droit `parametres`, `ged.parametres` n'est pas appelé
  et les autres alertes sortent ; `ACCES_REFUSE` → texte du dictionnaire ; CRM inactif → widget absent. Contrôle manuel avec
  un compte SAISIE : accueil puis devis, aucun 403 dans la console.

## Lot 5 : salarié sans agence rattaché à la société de base (cœur, serveur et SQL) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `src/LogiBTP.Api/Btp/SalariesAnnuaire.cs` (`:80-92`, et le commentaire d'entête qui cite
  `synchroniserSalarie`), `db/1.10_salaries_rattachement.sql` (nouveau), `db/installation/scripts.txt` (par
  `npm run manifeste`), `tests/LogiBTP.Calcul.Tests/SalariesAnnuaireBaseTests.cs` (nouveau).
- **Contenu** (Q6 a, Q7 c) :
  - **Synchronisation** : agence vide et aucun rattachement à la structure → création à la société de base
    (`v_agences_societe`, profondeur 0).
  - **Agence renseignée ensuite** : l'`UPDATE` actuel déplace déjà le rattachement (`rat_per_id` remplacé, `:86`) et
    l'`INSERT` ne joue que si rien n'a été déplacé (`:90`). Il ne reste donc qu'un rattachement.
  - **Défaut à corriger dans le même lot** : cet `UPDATE` vise **tous** les rattachements à la structure. Un salarié
    rattaché à la fois à la société et à une agence viole `UNIQUE (rat_ind_id, rat_per_id)` (`070_annuaire_schema.sql:150`).
    N'en déplacer qu'un : celui de l'agence visée s'il existe, sinon le principal, sinon le plus ancien. Les autres ne sont
    pas touchés.
  - **Agence vidée** : le rattachement existant reste où il est, comme aujourd'hui.
  - **Script** : salariés actifs avec un individu (`sal_ind_id`) et sans aucun rattachement à la structure → rattachement
    à leur agence (`sal_agence_per_id`), sinon à la société de base, avec fonction et date d'entrée. `NOT EXISTS` et
    `ON CONFLICT DO NOTHING` : un second passage n'ajoute rien. Un rattachement inactif d'un salarié actif n'est pas
    réactivé : le script affiche leur nombre (`RAISE NOTICE`).
- **Critère de fin** : `npm run manifeste`, puis `dotnet test LogiBTP.slnx` avec `LOGIBTP_TEST_PG`. Cas : sans agence → un
  rattachement à la société ; agence renseignée ensuite → le même, déplacé ; deux rattachements au départ → pas d'erreur ;
  script joué deux fois → même nombre de lignes.

## Lot 6 : individus de la structure dans tous les choix (cœur, client) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/panneaux-btp.js` (`individusStructure` `:69`, `redacteurs` `:355`),
  `client/src/app/crm/crm.js` (`:18-21`), `client/src/app/pages/document.js` (`:510`),
  `client/src/app/pages/parametres-services.js` (`:29`), `client/src/app/import/devis-a-verifier.js` (`:27`),
  `client/test/individus-structure.test.js` (nouveau).
- **Contenu** (Q5 a, Q8 a) :
  - `individusSociete` remplacé par `individusStructure` dans ces cinq appels. `individusSociete` ne reste que comme repli
    interne.
  - **Droits** : la route relève du nœud `structure` (`SpecialisationDroitsBtp.cs:215`). Le profil SAISIE a
    `structure/CONSULTER` et `crm/CREER` (`db/221_droits.sql:53` et `:60`) : il lit la liste et crée des notes. Rien à
    déclarer.
  - **Cache** : `app.individusCrm` vidé quand `SUJET_FENETRE.ENREGISTRE` annonce une fiche `TYPE_FICHE.SALARIE` ou
    `TYPE_FICHE.INDIVIDU` (publié par `pages/fiche.js:125`). Un échec de lecture n'est pas gardé en cache.
- **Critère de fin** : `npm test --workspace client` vert. Cas : salarié d'agence présent, repli si la route refuse, cache
  vidé après l'enregistrement d'un salarié. Contrôle manuel : Noël André est proposé comme Responsable et Destinataire.

## Lot 7 : client du document différent de celui du marché ou du chantier (cœur, règle répliquée) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : opus. Puis `revue-parite`.
- **Fichiers** : `client/src/calcul/controles-btp.js` ↔ `src/LogiBTP.Domaine/ControlesEntete.cs` (nouveau),
  `client/src/calcul/index.js`, `src/LogiBTP.Api/Btp/SpecialisationBtp.cs` (`AvertissementsAsync`),
  `client/src/app/pages/document.js` (`brancherNotifications`, `:585-640`), `client/personnalisation/fr.json`,
  `tests/controles/01_client_chantier.json` (nouveau), `client/test/controles-btp.test.js`,
  `tests/LogiBTP.Calcul.Tests/ControlesEnteteTests.cs` (nouveau).
- **Règle répliquée** (Q9 b), code `CLIENT_CHANTIER` :
  - **Pièces** : famille V seulement. Dans les achats et la sous-traitance, le tiers est un fournisseur ; les ordres et les
    pièces de stock n'ont pas de client à comparer.
  - **Client de référence** : celui du marché rattaché s'il est de vente (`mar_sens` = V) et a un tiers ; sinon celui du
    chantier (`cha_tiers_id`). Un seul avertissement, qui nomme le marché ou le chantier.
  - **Rien à signaler** : tiers du document vide, ou aucun client de référence.
- **Contenu** :
  - Saisie : avertissement sans ligne dans le panneau des notifications, qui l'accepte déjà. Les référentiels de la page
    portent `tiers_id` et `sens` (`Structure.cs:45-48`).
  - Validation : message ajouté à `AvertissementsAsync`, donc à la fenêtre « n points à vérifier ». Jamais bloquant.
- **Critère de fin** : `npm test --workspace client` et `dotnet test LogiBTP.slnx` verts sur le même jeu : client égal,
  client différent, marché prioritaire sur le chantier, marché de sous-traitance ignoré, achat ignoré, tiers vide.

## Lot 8 : coordonnées du nouveau tiers et champ Tiers en combo (cœur, client) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `client/src/app/panneaux-btp.js` (`modifierIntervenants`, `:281-288`, `rechargerContact`),
  `client/src/app/structure/intervenants.js` (`:209-245`), `client/personnalisation/fr.json`,
  `client/test/intervenants.test.js` (nouveau).
- **Contenu** :
  - **Q10 a**, pièce modifiable seulement. Au changement de tiers : si `ent_contact_client.per_id` est celui de l'ancien
    tiers, les coordonnées du nouveau sont chargées d'office ; sinon `confirmer` le propose. Serveur injoignable : bloc
    inchangé, message qui renvoie à ⟳.
  - **Q12 b** : le `datalist` natif devient un `creerCombo` avec `rechercher` (`rechercherPersonnes`) et `listeComplete`.
    F4, le double-clic et la loupe transmettent le texte tapé dès qu'il diffère du nom du tiers posé.
  - À conserver : tiers figé d'une pièce transformée, création d'un tiers provisoire avec le nom tapé, champ vidé → tiers
    retiré, contact principal proposé.
  - Le tableau sert aussi aux fiches de la structure (`fiche-structure.js:88`) : même comportement.
- **Critère de fin** : `npm test --workspace client` vert. Cas : contact de l'ancien tiers → rechargé ; autre contact →
  question ; pièce validée → rien ; F4 sur un tiers posé avec « Érables » tapé → liste filtrée sur « Érables ».

## Lot 9 : marge nette du document, règle répliquée (cœur) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : opus. Puis `revue-parite`.
- **Fichiers** : `client/src/calcul/marge.js` (nouveau) ↔ `src/LogiBTP.Calcul/MargeNette.cs` (nouveau),
  `client/src/calcul/index.js`, `src/LogiBTP.Api/Btp/SpecialisationBtp.cs` (`:318-330` appelle la règle),
  `tests/controles/02_marge_nette.json`, `client/test/marge.test.js`, `tests/LogiBTP.Calcul.Tests/MargeNetteTests.cs`
  (nouveaux).
- **Règle répliquée** (Q18), celle de `MARGE_MIN` :
  - Lignes vendues : lignes de prix hors composantes d'ouvrage, de type de prix effectif V.
  - Vente = somme de `lig_montant_ht` / (`lig_coef_fa` × `lig_coef_prorata`) ; revient = somme de `lig_montant_pr`.
  - Marge = vente − revient ; taux = marge / vente, nul si la vente n'est pas positive.
  - `decimal.js` côté client. La règle rend des valeurs non arrondies ; l'affichage arrondit par la fonction du moteur.
- **Changement de résultat** : `MARGE_MIN` ne regarde aujourd'hui que le type de prix de la ligne, pas celui de ses tranches
  (`SpecialisationBtp.cs:296-297`). Avec le type effectif, une ligne vendue dans une tranche en option sort du calcul,
  comme dans l'onglet Analyse.
- **Critère de fin** : `npm test --workspace client` et `dotnet test LogiBTP.slnx` verts sur le même jeu : lignes simples,
  ouvrage composé, remise, frais annexes et prorata, tranche en option, vente nulle. Un cas compare la marge à celle de
  l'onglet Analyse, au centime près sur des lignes sans arrondi.

## Lot 10 : marge nette affichée avant de valider (cœur, client) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/panneaux-btp.js` (`lignesTotaux`, `:705`), `client/src/app/documents/avertissements.js`,
  `client/src/app/pages/document.js` (`valider`, `:1326-1345`), `client/personnalisation/fr.json`, `e2e/outils/documents.ts`
  (`valider`), `client/test/marge-affichage.test.js` (nouveau).
- **Contenu** (Q18 c) :
  - **Qui** : `definition.droits` contient `VALIDER`. Le serveur y met les actions permises sur le type de la pièce
    (`DocumentService.cs:49` et `:78-84`).
  - **Quelles pièces** : la portée de `MARGE_MIN`, soit les ventes (famille V) non issues d'une transformation
    (`editeur.transforme`) et hors documents d'avancement.
  - **Totaux de l'entête** : une ligne « Marge nette », montant et taux.
  - **Confirmation** : la marge au-dessus des avertissements. Sans avertissement, aucune fenêtre ne s'ouvre aujourd'hui
    (`avertissements.js:17`) : elle s'ouvre désormais pour ces pièces, avec la marge seule. `TRANSFORMER` est inchangé.
  - L'outil e2e `valider` accepte cette fenêtre. Quelques scénarios cliquent « Valider » sans lui : vérifier ceux qui
    portent sur une vente directe (`sous-traitance-paiement-direct.spec.ts:43`).
- **Critère de fin** : `npm test --workspace client` vert. Cas : avec VALIDER → ligne et rappel ; sans VALIDER, achat,
  pièce transformée → ni l'un ni l'autre. Contrôle manuel sur un devis de démo : même marge que l'onglet Analyse.

## Lot 11 : aides de l'onglet Lignes (cœur, client) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/editeur-btp.js` (`titreCellule` de la quantité, `:314`), `client/src/app/panneaux-btp.js`
  (`calculDetail`, `:694`), `client/src/app/pages/document.js` (`aideRaccourcis`, `:1680-1690`),
  `client/personnalisation/fr.json`, `client/test/aides-lignes.test.js` (nouveau).
- **Contenu** :
  - **Q13 a** : l'aide-mémoire des raccourcis explique la création d'une ligne de prix sous un Titre : Tab en fin de ligne,
    ou Alt+Entrée. La touche est lue par `libelleRaccourci`.
  - **Q14 a** : infobulle sur la quantité d'un Titre : elle multiplie la tranche et sert au métré et aux variables `$`.
  - **Q19 a** : détail du calcul d'une ligne liée à la bibliothèque et sans PV fixe : « PV recalculé par les coefficients du
    devis ». Sans objet si `lig_pv_fixe`.
- **Critère de fin** : `npm test --workspace client` vert. Cas : mention présente pour un article sans PV fixe, absente
  avec PV fixe et pour une ligne libre ; infobulle sur un Titre seulement.

## Lot 12 : « Demander la validation » (cœur, client) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `client/src/app/pages/document.js` (`:100`, `:243`, `:714-716`), `client/src/app/pages/crm-note.js`
  (`:28-41`), `client/src/app/crm/crm.js` (`nouvelleSaisie`), `client/personnalisation/fr.json` et `images/icones.json`,
  `client/test/demande-validation.test.js` (nouveau).
- **Contenu** (Q15 a, Q16 a, Q17 c) :
  - **Sans le droit VALIDER** : « Valider » est masqué, et `valider()` refuse aussi l'appel par un raccourci personnalisé
    (`raccourcis.js:43`). « Demander la validation » prend sa place si le CRM est actif et si `app.peut('crm', CREER)`.
  - **CRM inactif, ou pas le droit de créer une note** : « Valider » est masqué, sans remplaçant (Q17 a).
  - **Règle APPROBATION** : le bouton « Approuver » appelle la même route, sous le même droit VALIDER
    (`DocumentService.cs:523`). Il est donc masqué et remplacé de la même façon.
  - **Quand** : pièce modifiable et enregistrée (`ent_id` positif). Modifications en cours : enregistrement proposé
    d'abord. Serveur injoignable : action désactivée, avec une infobulle ; la note n'a pas de file hors ligne.
  - **Note** : `/crm/note/nouveau` accepte aussi `objet`, `srv`, `echeance` et `a_prendre`. Tâche rattachée au document par
    son groupe d'indices (`ent_groupe_id`, sinon `ent_id`), objet « Validation demandée : type, numéro, montant HT »,
    échéance à 2 jours. `a_prendre` laisse le responsable vide (une tâche prend sinon son auteur, `:40`). Service :
    `ent_srv_id` s'il est posé, sinon l'utilisateur choisit un service ou un responsable. Rien n'est créé avant
    « Enregistrer ».
  - **Renvoi pour correction** : gestes existants, sans code. Le valideur répond à la note avec son motif, puis met l'auteur
    comme Responsable : la tâche revient dans « Mes tâches » de l'auteur.
- **Critère de fin** : `npm test --workspace client` vert. Cas : avec et sans VALIDER, CRM inactif, sans `crm/CREER`,
  APPROBATION active, pièce créée hors ligne, API perdue, adresse de la note préremplie.

## Lot 13 : tests e2e et documentation (cœur) : FAIT (23/12/2026)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `e2e/crm-notes.spec.ts`, `e2e/commercial-devis.spec.ts`, `e2e/outils/crm.ts`, `e2e/outils/documents.ts`,
  `documentation/modules/CLIENT.md`, `SRC.md`, `DB.md`, `documentation/JOURNAL-LOTS.md`, `TODO.md`.
- **Contenu** :
  - Note à prendre par le service Administration → notification du compte `e2e_crm` (créé par `compteDeTest`, profil
    SAISIE), aucune pour l'auteur. `POST /api/notifications/executer` (administrateur) évite d'attendre le planificateur.
  - Salarié d'une agence proposé comme Responsable et Destinataire.
  - Devis d'un compte SAISIE : « Valider » absent, « Demander la validation » → tâche visible dans « À prendre » du service.
  - Devis d'un administrateur : marge dans les totaux et dans la confirmation.
  - Mentions périmées de `synchroniserSalarie` corrigées dans `documentation/modules/CLIENT.md`. Celles de `MODULES.md` et
    des CLAUDE.md sont à traiter par le lot, hors de la présente procédure.
- **Critère de fin** : e2e verts sur un poste de développement (étiquette `@api`, exclus de la CI) ; `npm test` et
  `dotnet test LogiBTP.slnx` verts.

---

## Points à signaler

1. **La marge est déjà visible sans le droit VALIDER** : onglet Analyse (`document.js:77`), détail de calcul d'une ligne
   (`panneaux-btp.js:701`), colonnes PA, FG et Bénéf. de la grille (`editeur-btp.js:371`). La restriction de Q18 ne porte
   que sur le nouvel affichage. Un profil SAISIE pourra donc toujours lire la marge dans l'onglet Analyse. L'étendre serait
   une autre décision.
2. **Un clic de plus** : la confirmation de validation s'ouvrira pour toute vente directe, même sans avertissement (lot 10).
   Sans cela, le rappel de marge n'apparaîtrait que s'il y a déjà un avertissement.
3. **Marge absente des pièces transformées** (commande ou facture issue d'un devis) et des situations : portée de
   `MARGE_MIN`. À élargir si tu la veux aussi à la validation d'une commande.
4. **Touche Tab, pas Entrée** (Q13) : le lot 2 change le geste qui crée une ligne aujourd'hui. Faire créer une ligne par
   Entrée toucherait la grille du socle, donc tous les écrans.
5. **Le renvoi pour correction n'alerte pas l'auteur** : les trois événements de Q3 visent un service, pas une personne. Une
   réponse ou une tâche réassignée ne produit aucune notification ; l'auteur la voit dans « Mes tâches ».
6. **`MARGE_MIN` change légèrement** pour les pièces qui ont une tranche en option (lot 9).
7. **Lot 6 plus large que Q5** : les membres des services et les ordres d'exécution lisent la même liste incomplète. Ils
   sont corrigés avec ; sans cela, un salarié d'agence ne pourrait pas être ajouté à un service, donc pas être notifié.
8. **Demandes automatiques** : les tâches créées au dépassement d'une limite de montant seront notifiées aussi (lot 3).
9. **Envoyer, Validé par le tiers, Rejeter** exigent aussi VALIDER côté serveur (`DocumentService.cs:796`, étapes
   datées), mais restent proposés à la SAISIE. Hors de Q17, non traité.
10. **Profils créés par la société** : sans le nœud `structure`, la liste des individus retombe sur l'annuaire, limité à la
    société de base.

## Reporté au TODO

- **Q3 b** : quand un membre prend la note, marquer traitées les notifications des autres (marquage par clé, module
  Notifications).
- **Q11 a** : proposer de retirer les intervenants repris de l'ancien chantier (mémoriser leur origine dans
  `ent_intervenants`).
- **Q21** : adresse « / » avant « Quitter quand même ? » (module Navigation) ; premier caractère perdu après Entrée, à
  rejouer à la prochaine campagne.

Hors plan (Q22) : corriger `scenarios.md` (CH-2026-001 et son vrai client) et vérifier l'individu lié au compte
`test_gerant`.

## SQL à appliquer sur le poste

- `db/1.10_salaries_rattachement.sql` (lot 5), seul script du plan. La dernière mineure du cœur est `1.9` ; l'ordre est
  numérique, `1.10` vient après. Prendre le numéro suivant si une autre mineure est publiée avant ce lot.
- Après `npm run manifeste`, il passe par la mise à jour habituelle de chaque base de société.
- Avant, pour mesurer l'effet : salariés actifs sans rattachement à la structure.

```sql
SELECT s.sal_id, s.sal_nom, s.sal_prenom, s.sal_ind_id, s.sal_agence_per_id
FROM salarie s
WHERE s.sal_actif AND NOT EXISTS (SELECT 1 FROM rattachement r JOIN v_agences_societe a ON a.per_id = r.rat_per_id
                                  WHERE r.rat_ind_id = s.sal_ind_id AND r.rat_actif);
```
