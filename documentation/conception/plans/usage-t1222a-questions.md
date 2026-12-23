# Campagne d'usage T1222a : questions avant le plan par lots

> Source : [usage-2026-12-23-T1222a.md](../../audits/usage-2026-12-23-T1222a.md) (campagne d'agents du 22-23/12/2026 :
> 2 MAJEUR, 1 à confirmer, 6 GENE, 4 IDEE). Vérifications faites dans le code de `main` du 16/12/2026, sans graphify
> (absent du conteneur) : recherches et lectures ciblées. Le scénario `.claude/skills/campagne-ui/scenarios.md` est absent
> du conteneur : les points qui le concernent ne sont pas vérifiés.
>
> 22 questions, dont 6 bloquantes (B). Toutes sont répondues (utilisateur, 23/12/2026 : « Q18 C oui pour les profil qui
> peuvent valider. Ok pour le reste ») : Q18 = (c), réservée aux profils qui ont le droit VALIDER sur le type de document ;
> ailleurs, la recommandation est retenue. Aucune question `OUVERT`.
>
> Plan : [usage-t1222a.md](usage-t1222a.md). Il remplace l'esquisse du § 4 et corrige quelques constats du § 1, relus dans
> le code (Q5, Q6, Q9, Q13, Q15, Q18 : voir « Écarts avec les constats »).

## 1. Constats vérifiés

### M1 – Note « à prendre » adressée à un service : personne n'est alerté (MAJEUR) – cause confirmée

- La seule source de notification du CRM est `SourceRappelsCrm` (`src/LogiBTP.Api/Btp/NotificationsBtp.cs:20-56`). Elle part
  de `crm_rappel` et vise l'individu du rappel ou son auteur. Rien n'est produit à la création d'une note ni au changement
  de service.
- Les autres `PublierAsync` du module CRM (`ServiceCrm.Fil.cs:29`, appelés par `ServiceCrm.Validations.cs:231`, `:287`,
  `:427`, `ServiceCrm.Demandes.cs:221`) écrivent des événements du fil d'actualité, pas des notifications.
- Le CLAUDE.md du module CRM l'écrit : « Pas de tâche de fond ni de notification poussée (second temps) ».
- Ce qu'on peut réutiliser :
  - `DestinatairesBtp.MembresAsync(db, service)` (`DestinatairesBtp.cs:27-31`) : identifiants des membres qui ont un compte.
  - Historique des notes `crm_note_historique` (`nhi_quoi` = CREATION, SERVICE, RESPONSABLE…, `modules/crm/db/095_crm_schema.sql:73`).
  - La vue `a_prendre` de la liste des notes (`ServiceCrm.cs:195`) et le menu Suivi > À prendre (`client/src/app/navigation/menus.js:226`).
- « Mes tâches » (vue `mes`, `ServiceCrm.cs:194`) ne montre que les notes dont je suis responsable. Le seul widget CRM
  de l'accueil est `crm-rappels` (`client/src/app/navigation/widgets.js:23`).

### M2 – Le gérant n'est pas proposé comme responsable ou destinataire (MAJEUR) – cause dans le code, pas seulement dans les données

- La chaîne est confirmée : `individusCrm` (`client/src/app/crm/crm.js:18-21`) → `individusSociete`
  (`client/src/app/panneaux-btp.js:28-41`) → `pageRattachements(PERSONNE, societe.id)`. Côté serveur, la condition est
  `r.rat_per_id = @p0` (`modules/annuaire/dotnet/LogiBTP.Annuaire.Web/ServiceAnnuaire.cs:494`).
- **Seuls les rattachements à la société de base sont lus, pas ceux à ses agences.** Or :
  - la démo rattache chaque salarié hors de Lyon à « LogiBTP Démo – Agence de … » (`db/142_annuaire_salaries.sql:17-21`) ;
  - `SalariesAnnuaire.Synchroniser` rattache le salarié à son agence (`v_agences_societe` = société de base et niveaux
    inférieurs, `db/251`, `SalariesAnnuaire.cs:77-92`).

  Un salarié d'agence est donc absent des choix, même avec des données correctes. Hypothèse forte pour Noël André (32
  entrées ≈ salariés de Lyon), à confirmer en base.
- Deuxième défaut : `Synchroniser` ne crée aucun rattachement quand le salarié n'a pas d'agence. L'`INSERT … FROM agence`
  ne renvoie alors aucune ligne (`SalariesAnnuaire.cs:83-90`).
- La liste est gardée pour toute la fenêtre (`app.individusCrm ??=`, `crm.js:19`) : elle n'est jamais invalidée.
- Le même `individusSociete` sert aussi aux rédacteurs des documents (`panneaux-btp.js:27`) : même défaut.

### M3 – Devis rattaché au chantier d'un autre client (à confirmer) – défauts du logiciel confirmés

- **Client posé par le chantier.** Au rattachement d'un chantier, si l'annuaire du document n'a que le tiers, les
  intervenants du marché, du chantier et du projet sont repris d'office (`client/src/app/pages/document.js:1071-1075`,
  `reprendreIntervenants`, `panneaux-btp.js:295-313`). Cette reprise ajoute sans jamais retirer.
- **Aucun contrôle client du document / client du chantier** : ni à la saisie ni à la validation. `controles-btp.js` ne
  contrôle que le chantier des lignes d'achat (`CHANTIER_LIGNE`, `:77`).
- **Changement de tiers** (`modifierIntervenants`, `panneaux-btp.js:281-288`) : `ent_tiers_id` change, mais
  `ent_contact_client` reste l'instantané de l'ancien tiers. Il n'est rechargé que par ⟳ ou, s'il manque, à la validation
  (`ContactsDocument.Completer`, voir `client/src/app/structure/CLAUDE.md`).
- **Sous-traitant resté dans l'annuaire du devis** : c'est l'effet normal de la reprise depuis le chantier. Le chantier
  n'ayant pas changé, ce n'est pas un défaut en soi. Le vrai défaut est l'incohérence client / chantier.
- Partie scénario : `scenarios.md` est absent du conteneur, la mauvaise association CH-2026-001 ↔ SCI Les Érables n'est
  donc pas vérifiée.

### G1 – Pas de « Demander la validation » ; « Valider » proposé à la SAISIE – confirmé

- Le bouton Valider n'est désactivé que si la pièce n'est pas modifiable (`document.js:714`). Le droit n'est pas testé
  côté client, alors que `definition.droits` est disponible (il sert à Dévalider, `:721-722`).
- Le serveur refuse bien : `VerifierDroit(…, Valider)` (`modules/document/dotnet/LogiBTP.Documents.Web/DocumentService.cs:523`).
- Ce qui existe :
  - la règle `APPROBATION` (« approbation interne avant l'envoi », `RegleDocument.cs:35`, conception P17) : le bouton
    devient « Approuver » (`document.js:716`) ;
  - le rejet par le tiers (`rejeter`, `ent_rejete_le`) ;
  - l'avertissement `MARGE_MIN` à la validation (`SpecialisationBtp.cs:45`, `:318-330`), inactif par défaut (-1).

  Il n'existe aucun circuit « demande de validation interne », ni de renvoi pour correction.

### G2 – Champ Tiers : la saisie ne filtre pas, F4 ne reprend pas le texte – en partie confirmé

- Le champ Tiers de l'annuaire du document est un `<input type="search">` avec `<datalist>` natif. Il interroge
  `rechercherPersonnes` après 250 ms (`client/src/app/structure/intervenants.js:228-237`). Ce n'est pas `creerCombo`, que
  le CLAUDE.md racine impose pour les combos.
- F4 ne transmet le texte tapé que si aucun tiers n'est posé : `recherche: x.per_id ? '' : saisie.value.trim()`
  (`intervenants.js:217`). Pour remplacer un client, le texte est donc ignoré.
- Le « ne filtre rien » s'explique sans doute par le datalist natif (affichage variable selon le navigateur, latence).
  À reproduire.

### G3 – Impossible de créer une ligne libre au clavier – infirmé en partie (le raccourci existe)

- Raccourcis de la grille (`socle/js/src/ui/raccourcis.json`) :
  - Ctrl+Entrée = insérer après ;
  - Ctrl+Maj+Entrée = avant ;
  - **Alt+Entrée = insérer un enfant** ;
  - Ctrl+→ = indenter. Ctrl+→ ne crée donc pas un sous-titre : il indente.
- Dans le module Document (`modules/document/js/ui/editeur-document.js:1653-1676`) :
  - « après » reprend le type de la ligne de référence : un Titre donne un Titre ;
  - « enfant » sous un Titre crée un **Élément** : c'est la ligne libre cherchée (Alt+Entrée) ;
  - en fin de dernière cellule, Entrée crée une ligne du même type (`memeType`, `socle/js/src/ui/grille.js:606`) : un Titre
    donne encore un Titre.
- Le document neuf commence par un Titre vide (`insererTrancheVide`, `editeur-document.js:309-320`).
- Les raccourcis figurent dans le menu contextuel (`grille.js:705`) mais restent peu visibles.
- « Quantité saisissable sur un Titre, sans effet » : c'est la quantité de tranche, qui alimente le métré et les
  variables `$` des lignes (`client/src/calcul/moteur-btp.js:171`, `editeur-btp.js:314`). Pas un défaut, mais sans
  explication à l'écran.

### G4 – Aucune marge totale visible avant Valider – confirmé, la marge existe ailleurs

- L'onglet Analyse (Alt+4, `client/src/app/analyse-coefs.js:14`, `:35-37`) donne marge brute et nette par portée.
- Le détail de calcul d'une ligne donne revient et marge (`panneaux-btp.js:701`).
- Les totaux de l'entête n'ont qu'un ajout BTP, le coefficient FA (`lignesTotaux`, `panneaux-btp.js:705-707`). Ce point
  de spécialisation du module (`modules/document/js/ui/panneaux.js:668`) permet d'ajouter la marge dans le cœur seul.
- Aucune restriction de visibilité des prix d'achat par profil n'a été trouvée.

### G5 – Premier caractère perdu après Entrée (non reproduit)

- Rien à vérifier dans le code sans reproduction. Probable effet de l'outil (frappe pendant `editer()` après
  `#valider`, `grille.js:639`).

### I1 – PV inséré différent du « PV net » de la bibliothèque – cause probable confirmée

- `prixArticle` / `valeursArticle` (`client/src/app/bibliotheque/appel.js:105-118`) ne reprennent le PV que s'il est
  fixe (`lig_pv_fixe`). Sinon, le PV est recalculé depuis le PA avec les coefficients du devis.
- Rien ne l'explique à l'écran. Les totaux contrôlés par le testeur sont exacts.

### I2 – Contenu peu cohérent (un seul lot pour plusieurs ouvrages)

- Effet de la saisie de l'agent : rien à faire dans le logiciel.

### I3 – Adresse « / » avant « Quitter quand même ? »

- La confirmation est dans `modules/navigation/js/src/routeur.js:140`. L'adresse change sans doute avant la confirmation
  (popstate / pushState, `:196-219`). Non approfondi, sans effet fonctionnel.

### I4 – Profil SAISIE : appels 403 et « Droit refusé » dans le widget Alertes – confirmé

- Le widget `alertes` (`widgets.js:63-79`) déclare `droit: ['ressources', 'ged']`, mais appelle `ged.parametres()`. Or
  `/api/ged/parametres` est en `ModeRoute.Parametrage` (`src/LogiBTP.Api/Btp/SpecialisationDroitsBtp.cs:167`) : il est
  refusé sans `parametres/CONSULTER` (`modules/droits/dotnet/LogiBTP.Droits.Web/Extensions.cs:105-111`). Le message
  technique « Droit refusé : parametres/CONSULTER » remonte dans le widget.
- `document.js:343` (`referentielEmissionFe`, module Facture électronique actif) et `:361` (`comptabilite.regle()`)
  appellent sans tester le droit. L'erreur est rattrapée (`catch(() => null)`), mais le 403 sort dans la console.

## 2. Questions

| N° | Constat | Question | Options | Recommandation | Statut |
|---|---|---|---|---|---|
| Q1 (B) | M1 | Par quel mécanisme notifier une note « à prendre » ? | (a) nouvelle source périodique du cœur (`SourceNotesAPrendre` dans `NotificationsBtp.cs`) qui lit `crm_note` et `crm_note_historique` (CREATION, SERVICE), avec la clé `crm-a-prendre:{not_id}:{srv_id}:{nhi_id}`, sans toucher au module CRM ; (b) point d'accroche « après écriture d'une note » dans `SpecialisationCrm` (lot du module CRM), publié tout de suite par le cœur | **(a)** : même mode que les autres sources, aucun lot de module, délai d'une minute au plus. (b) seulement si l'immédiateté compte. | RÉPONDU (23/12/2026) : (a) |
| Q2 | M1 | Qui reçoit la notification ? | (a) tous les membres du service ayant un compte (`MembresAsync`), sauf l'auteur ; (b) le responsable du service seulement ; (c) a, avec le niveau Attention pour le responsable | **(a)** : c'est la promesse « visible de tous les membres ». Chacun peut couper le type dans `/parametres/notifications`. | RÉPONDU (23/12/2026) : (a) |
| Q3 | M1 | Quels événements notifier, et que deviennent les notifications des autres membres quand l'un d'eux prend la note ? | Événements : création, changement de service, « Rendre au service ». Prise : (a) rien, la notification reste ; (b) notifications des autres marquées traitées (il faut un marquage par clé dans `ServiceNotification`, donc un lot du module Notifications) | Événements : les trois. Prise : **(a)** dans ce plan, (b) au TODO. | RÉPONDU (23/12/2026) : les trois événements ; prise (a), (b) au TODO |
| Q4 | M1 | Où montrer les notes à prendre de mes services ? | (a) nouveau widget d'accueil « À prendre » (vue `a_prendre` existante), parmi les widgets par défaut ; (b) les inclure dans « Mes tâches » ; (c) a + compteur dans le menu Suivi | **(a)** : « Mes tâches » garde son sens (je suis responsable). | RÉPONDU (23/12/2026) : (a) |
| Q5 (B) | M2 | Qui sont les « individus de notre société » proposés (responsable, destinataires, rédacteur) ? | (a) individus rattachés activement à la société de base **ou à l'un de ses niveaux inférieurs** (`v_agences_societe`), par une route du cœur (une requête au lieu de 50 pages) ; (b) a + individus ayant un compte actif ; (c) tous les individus ayant un compte | **(a)** : c'est la vraie cause, et le rédacteur des documents est corrigé du même coup. Bloquante : nouvelle route et changement de la source des combos. | RÉPONDU (23/12/2026) : (a) |
| Q6 (B) | M2 | Salarié sans agence : faut-il le rattacher d'office à la société de base ? | (a) oui, dans `SalariesAnnuaire.Synchroniser` ↔ `synchroniserSalarie`, avec un script de reprise (mineure `db/`) pour les salariés actifs sans rattachement ; (b) agence rendue obligatoire sur la fiche salarié ; (c) rien | **(a)** : règle répliquée JS / C#, avec un cas de test. Bloquante : modifie les données et ajoute un script. | RÉPONDU (23/12/2026) : (a) |
| Q7 | M2 | Faut-il un contrôle de cohérence entre salariés et rattachements ? | (a) alerte en paramétrage (widget administrateur) : salarié actif sans rattachement actif ; (b) contrôle à la création ou à la réactivation d'un compte lié à un individu ; (c) rien, si Q6 = (a) | **(c)** si Q6 (a) est retenu, sinon **(a)**. | RÉPONDU (23/12/2026) : (c) |
| Q8 | M2 | Quand rafraîchir la liste `individusCrm` gardée par fenêtre ? | (a) à la publication `SUJET_FENETRE.ENREGISTRE` d'un salarié ou d'un individu ; (b) durée de vie courte (5 min) ; (c) jamais | **(a)**. | RÉPONDU (23/12/2026) : (a) |
| Q9 (B) | M3 | Que faire quand le client du document diffère du client du chantier (ou du marché) ? | (a) avertissement non bloquant à la saisie seulement ; (b) a + avertissement à la validation (contrôle répliqué `controlesValidation` ↔ `SpecialisationBtp.ControlerValidation`, avec un cas dans les jeux du cœur) ; (c) blocage à la validation | **(b)** : un client différent peut être légitime (payeur, sous-traitance), d'où un avertissement et non un blocage. Bloquante : règle répliquée. | RÉPONDU (23/12/2026) : (b) |
| Q10 | M3 | Changement de tiers : faut-il recharger les coordonnées du document ? | (a) rechargement automatique si le bloc est encore l'instantané de l'ancien tiers, sinon proposition par `confirmer` ; (b) toujours proposer ; (c) inchangé (⟳ manuel) | **(a)**, en brouillon seulement. | RÉPONDU (23/12/2026) : (a) |
| Q11 | M3 | Changement de chantier : que faire des intervenants repris de l'ancien chantier ? | (a) proposer de les retirer, ce qui impose de mémoriser leur origine dans `ent_intervenants` ; (b) rien | **(b)** dans ce plan : le cas de la campagne vient d'un mauvais chantier, couvert par Q9. (a) au TODO. | RÉPONDU (23/12/2026) : (b), (a) au TODO |
| Q12 | G2 | Champ Tiers de l'annuaire du document | (a) F4 reprend le texte tapé dès qu'il diffère du libellé du tiers posé (`intervenants.js:217`) ; (b) a + passage du datalist à `creerCombo` (règle du CLAUDE.md racine) | **(b)** si le lot reste sous dix fichiers, sinon (a) et le combo au TODO. | RÉPONDU (23/12/2026) : (b) |
| Q13 (B) | G3 | Création d'une ligne de prix au clavier : quel comportement ? | (a) rien ne change, on documente Alt+Entrée (aide de l'onglet Lignes, infobulle) ; (b) dans le module Document, Entrée en fin de dernière cellule d'un Titre crée un Élément enfant (au lieu d'un Titre) ; (c) b + le document neuf commence par un Titre et un Élément vides | **(b) + (a)** : le geste naturel produit la ligne attendue ; Ctrl+Entrée garde son sens. Bloquante : décide s'il y a un lot du module Document (et ses tests). | RÉPONDU (23/12/2026) : (b) + (a) |
| Q14 | G3 | Quantité sur un Titre (quantité de tranche, utile au métré) | (a) garder, avec une infobulle qui explique son rôle ; (b) la cacher tant que la tranche n'a ni métré ni variable `$` | **(a)**. | RÉPONDU (23/12/2026) : (a) |
| Q15 (B) | G1 | Circuit « Demander la validation » d'une pièce | (a) action du menu qui crée une note-tâche du CRM préremplie (élément = pièce, service ou responsable valideur choisi), sans changer le modèle de données, et seulement si le CRM est actif ; (b) circuit propre aux documents : état « validation demandée » (colonne d'entête, historique, notification aux profils qui ont VALIDER) ; (c) réutiliser la règle `APPROBATION` (P17), avec une notification aux profils qui peuvent approuver | **(a)** à court terme : notification par Q1, et réponse ou refus par la note. (b) demanderait sa propre analyse. Bloquante : modèle de données. | RÉPONDU (23/12/2026) : (a) |
| Q16 | G1 | Renvoi pour correction (refus motivé du valideur) | (a) réponse à la note-tâche ; tâche rendue à l'auteur avec un motif ; (b) action « Renvoyer » sur la pièce | Suit Q15 : **(a)** si Q15 = (a). | RÉPONDU (23/12/2026) : (a) |
| Q17 | G1 | Bouton Valider pour un profil sans le droit VALIDER | (a) masqué ; (b) désactivé avec une infobulle ; (c) remplacé par « Demander la validation » (Q15) | **(c)**, sinon (a). Le serveur refuse déjà. | RÉPONDU (23/12/2026) : (c) |
| Q18 | G4 | Marge visible avant de valider : quoi et où ? | Quoi : marge nette (PV HT − PR) en montant et en %, ± marge brute. Où : (a) ligne des totaux de l'entête (`lignesTotaux` de `PanneauxBtp`) ; (b) rappel dans la confirmation de validation ; (c) a + b. Seuil : `MARGE_MIN` existe, inactif par défaut | **(c)**, marge nette seule, calcul repris de l'onglet Analyse (décimal, pas de `Number`). Affichage seulement, rien n'est enregistré. À trancher : faut-il réserver la marge à certains profils ? | RÉPONDU (23/12/2026) : (c), marge nette seule, réservée aux profils qui ont le droit VALIDER sur le type de document |
| Q19 | I1 | Expliquer l'écart entre le PV de la bibliothèque et le PV inséré | (a) infobulle ou ligne du détail de calcul : « PV recalculé par les coefficients du devis (PV non fixe dans la bibliothèque) » ; (b) rien | **(a)**, petite, dans le lot des lignes. | RÉPONDU (23/12/2026) : (a) |
| Q20 | I4 | 403 du profil SAISIE | (a) widget Alertes : appel à `ged.parametres()` toléré (sans catégories, pas d'alerte « hors coffre »), plus aucun message technique dans les widgets (code `ACCES_REFUSE` traduit par `texte()`) ; appels de `document.js:343/361` conditionnés par `app.acces(...)` ; (b) ajouter `parametres` aux droits du widget, ce qui le masque entièrement pour la SAISIE | **(a)**. | RÉPONDU (23/12/2026) : (a) |
| Q21 | I3, G5 | Adresse « / » avant la confirmation ; caractère perdu | (a) TODO (module Navigation), sans lot ; (b) lot du module Navigation | **(a)** pour les deux. Le caractère perdu est à rejouer à la prochaine campagne. | RÉPONDU (23/12/2026) : (a), au TODO |
| Q22 | Campagne | Données de démo et scénario | (a) corriger `scenarios.md` (CH-2026-001 et son vrai client) hors de ce plan ; données de démo inchangées si Q5 = (a) ; (b) script de démo qui rattache aussi chaque salarié d'agence à la société de base | **(a)** : les rattachements d'agence de la démo sont justes, c'est le logiciel qui les ignorait. Vérifier aussi le compte `test_gerant` (individu lié). | RÉPONDU (23/12/2026) : (a) |

## 3. Correctifs évidents (sans question, si les réponses ne les changent pas)

- Tests à ajouter, repris du § 6 de l'audit :
  - e2e « note à prendre → notification des membres du service » dans `e2e/crm-notes.spec.ts` (outils `e2e/outils/crm.ts`) ;
  - test « salarié actif d'une agence proposé comme responsable ».
- Lignes TODO de l'audit : à reprendre dans `TODO.md` pour les seuls points que le plan reporte (Q3 b, Q11 a, Q21).

## 4. Esquisse des lots (remplacée par [usage-t1222a.md](usage-t1222a.md))

Ordre : socle (aucun) → modules → cœur. Un lot = un module ou le cœur seul, au plus une dizaine de fichiers.

| Lot | Portée | Contenu | Fichiers principaux | Dépend | Critère de fin | Selon |
|---|---|---|---|---|---|---|
| 1 | Module Document | Entrée en fin de dernière cellule d'un Titre → Élément enfant ; aide sur Alt+Entrée | `modules/document/js/ui/editeur-document.js`, `modules/document/js/personnalisation/fr.json`, tests `modules/document/js/test/` | – | `npm test --workspace modules/document/js` vert, avec le nouveau cas ; Entrée sur un Titre crée un Élément | Q13 |
| 2 | Cœur (serveur) | Source `SourceNotesAPrendre` (création, changement de service, rendu) vers les membres sauf l'auteur | `src/LogiBTP.Api/Btp/NotificationsBtp.cs`, `src/LogiBTP.Api/Program.cs`, `e2e/crm-notes.spec.ts`, `e2e/outils/crm.ts` | – | e2e : note à prendre → notification pour chaque membre du service ayant un compte ; `dotnet test LogiBTP.slnx` | Q1, Q2, Q3 |
| 3 | Cœur (client) | Widget « À prendre » ; widget Alertes tolérant au 403 ; plus de message technique ; appels de `document.js` conditionnés par les droits | `client/src/app/navigation/widgets.js`, `client/src/app/pages/accueil.js`, `client/src/app/pages/document.js` (l. 343, 361), dictionnaire du cœur | 2 | Connexion SAISIE sur l'accueil puis un devis : aucun 403 dans la console ; le widget À prendre liste la note de la campagne | Q4, Q20 |
| 4 | Cœur (serveur + client) | Individus de notre société, agences comprises (route du cœur) ; salarié sans agence → société de base (`Synchroniser` ↔ `synchroniserSalarie`) ; script de reprise ; invalidation de `individusCrm` | `src/LogiBTP.Api/Btp/SalariesAnnuaire.cs`, route du cœur (Structure ou Annuaire BTP), `SpecialisationDroitsBtp.cs`, `client/src/app/panneaux-btp.js`, `client/src/app/crm/crm.js`, `client/src/app/annuaire/salaries.js`, `db/<maj>.<min>_salaries_rattachement.sql`, `db/installation/scripts.txt` (par `npm run manifeste`), test | – | Test : un salarié actif d'agence figure dans les choix Responsable et Destinataires ; parité `synchroniserSalarie` ; `npm test`, `dotnet test LogiBTP.slnx` | Q5 à Q8 |
| 5 | Cœur (client + serveur) | Contrôle client du document / client du chantier (saisie et validation, répliqué) ; rechargement des coordonnées au changement de tiers ; F4 qui reprend le texte (± `creerCombo`) | `client/src/calcul/controles-btp.js`, `src/LogiBTP.Api/Btp/SpecialisationBtp.cs`, jeu de cas du cœur, `client/src/app/panneaux-btp.js`, `client/src/app/pages/document.js`, `client/src/app/structure/intervenants.js` | – | Cas de contrôle commun JS / C# vert ; devis avec CH-2026-001 et un autre client → avertissement ; changement de client → coordonnées du nouveau client | Q9, Q10, Q12 |
| 6 | Cœur (client) | Marge nette (montant, %) dans les totaux de l'entête et dans la confirmation de validation ; infobulles du PV recalculé et de la quantité de tranche | `client/src/app/panneaux-btp.js`, `client/src/app/analyse-calcul.js` (réutilisation), `client/src/app/pages/document.js`, dictionnaire, test client | – | Test client : marge affichée = marge nette de l'onglet Analyse sur le devis de démo | Q14, Q18, Q19 |
| 7 | Cœur (client) | « Demander la validation » (note-tâche CRM préremplie) ; bouton Valider remplacé sans le droit VALIDER ; renvoi par réponse à la note | `client/src/app/pages/document.js`, `client/src/app/crm/crm.js` ou `panneau-suivi.js`, dictionnaire, `e2e/commercial-devis.spec.ts` | 2 | e2e : SAISIE → « Demander la validation » → le gérant est notifié et voit la tâche ; Valider absent pour la SAISIE | Q15 à Q17 |

Hors plan :
- `scenarios.md` de la campagne, hors dépôt du conteneur (Q22).
- TODO : marquage des notifications par clé (Q3 b), origine des intervenants (Q11 a), adresse « / » et caractère perdu (Q21).
- Si Q15 = (b), le circuit propre aux documents demande sa propre analyse : module Document puis cœur.
