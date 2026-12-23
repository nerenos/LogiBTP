# Campagne d'usage T1223c : plan par lots

> Validé le 23/12/2026 (« ok pour les recommandations. Lance le dev ») : il suit les recommandations de
> [usage-t1223c-questions.md](usage-t1223c-questions.md) (18 questions, 7 bloquantes, toutes répondues).
> Audit : [usage-2026-12-23-T1223c.md](../../audits/usage-2026-12-23-T1223c.md). Version relue : `main` au commit
> `f3f53b5`, par recherche directe (`graphify` absent de l'environnement).
> Ordre : socle, modules (Document, Notifications), puis cœur. Un lot = un module ou le cœur seul, une dizaine de
> fichiers au plus. Aucun texte, icône ni couleur en dur (module Personnalisation) ; codes dans `codes.js` ↔ `Codes.cs` ;
> montants en decimal.js côté JS.

| Lot | Titre | Module | Dépend de | Statut |
|---|---|---|---|---|
| 1 | Grille : saisie perdue signalée, double rendu au `blur` | socle | — | FAIT (23/12/2026) |
| 2 | Actions accordées hors profil (point d'accroche des droits d'un type) | `modules/document` | — | FAIT (23/12/2026) |
| 3 | Situation : déjà facturé et reste au net HT (règle répliquée) | `modules/document` | — | FAIT (23/12/2026) |
| 4 | Libellés du cycle par famille (« Validé par le tiers ») | `modules/document` | 3 | FAIT (23/12/2026) |
| 5 | Notifications d'un élément marquées traitées | `modules/notification` | — | FAIT (23/12/2026) |
| 6 | Magasinier : pièces de stock et bon de réception | cœur (serveur) | 2 | FAIT (23/12/2026) |
| 7 | Retenue de garantie : TTC net, visible en brouillon | cœur (serveur) | — | FAIT (23/12/2026) |
| 8 | Validation des pièces d'avancement : fenêtre de contrôle ; statut annoncé | cœur (client) | 3, 7 | FAIT (23/12/2026) |
| 9 | Règlements : retenue non exigible, libellés, dates | cœur (client) | — | FAIT (23/12/2026) |
| 10 | Demande de validation : service et valideur du demandeur | cœur (client) | — | FAIT (23/12/2026) |
| 11 | Suppression d'un brouillon et clôture de ses demandes | cœur | — | FAIT (23/12/2026) |
| 12 | Marge nette : pièces collées, barre sous la grille, décimal | cœur (client) | — | FAIT (23/12/2026) |
| 13 | Unités : conversion absente signalée, libellé en infobulle | cœur (client) | — | FAIT (23/12/2026) |
| 14 | Tâches closes hors de « À traiter » ; widget « Mes tâches » | cœur | 5, 11 | FAIT (23/12/2026) |
| 15 | Terrain : planifié en minutes, horaire, largeur, bouton fixé | cœur (client) | — | FAIT (23/12/2026) |
| 16 | Magasin : disponible au comptoir, dépôts e2e | cœur | 6 | FAIT (23/12/2026) |
| 17 | Réception : reste lisible, unités et excédent avant la création | cœur (client) | — | FAIT (23/12/2026) |
| 18 | Divers interface : liste sans droit, FE en erreur, copie, erreur brute | cœur (client) | 1 | FAIT (23/12/2026) |
| 19 | e2e, documentation et TODO | cœur, e2e, docs | 1 à 18 | FAIT (23/12/2026) |

**Fichiers partagés** : jouer ces lots l'un après l'autre, pas en parallèle.
- `client/src/app/pages/document.js` : lots 8, 11, 17, 18.
- `client/personnalisation/fr.json` : tous les lots du cœur (6 à 18).
- `src/LogiBTP.Api/Btp/SpecialisationBtp.cs` : lots 6, 7, 11, 14.
- `client/src/app/editeur-btp.js` : lots 13, 17.
- `modules/document/js/personnalisation/fr.json` : lots 3, 4.

**Règles répliquées JS / C#** : seul le lot 3 en change une (`infoSituation` ↔ `InfoSituation` du MoteurDocument). La
retenue (lot 7) reste une pose de postes côté serveur (`PostesMarche.cs`, C# seul) ; le calcul du pied du moteur ne
change pas (Q4 a). Le lot 2 ajoute un point d'accroche C# (droits), sans miroir JS.

**SQL** : aucun script dans ce plan si les recommandations sont retenues. Prochaine mineure libre du cœur :
`db/1.12_<nom>.sql` (`db/1.11_crm_type_validation.sql` est la dernière), puis `npm run manifeste`. Cas où il en faudrait
une : Q1 b (droits `documents/S` du profil SAISIE), Q10 b (service valideur par famille), Q9 si la vue des factures
n'expose pas le reste dû.

---

## Lot 1 : grille, saisie perdue signalée et double rendu au `blur` (socle)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `socle/js/src/ui/grille.js` (`#valider` `:598-628`, retrait des lignes `:279`, `blur` `:567`,
  `#celluleSuivante` `:631-646`), `socle/js/personnalisation/fr.json`, `socle/js/test/grille-edition.test.js` (nouveau).
- **Contenu** (C-N1, C-N6, à rejouer d'abord) :
  - Ligne renumérotée pendant la saisie (identifiant provisoire remplacé) : la valeur est reportée sur la ligne de même
    position si elle existe encore, sinon un message « Saisie non prise en compte : la ligne a changé » (texte du
    dictionnaire) remplace l'abandon silencieux (`:602-603`).
  - Garde de réentrance : pendant un rendu, le `blur` du champ d'édition ne valide plus (drapeau posé avant le retrait des
    lignes) ; le retrait d'une ligne déjà détachée est ignoré.
  - Rejouer Tab en fin de Titre, Alt+Entrée, Tab sur Nature / quantité (gênes du § 5) : noter au TODO ce qui ne se
    reproduit pas.
- **Jeux de tests** : saisie d'un libellé de Titre puis Tab ; ligne renumérotée pendant l'édition ; Tab, Échap,
  Ctrl+Entrée enchaînés sans exception.
- **Critère de fin** : `npm test --workspace socle/js` vert avec les trois cas.
- **Statut** : FAIT (23/12/2026).

## Lot 2 : actions accordées hors profil (module Document)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `modules/document/dotnet/LogiBTP.Documents.Web/SpecialisationDocument.cs` (nouvelle méthode virtuelle),
  `modules/document/dotnet/LogiBTP.Documents.Web/DocumentService.cs` (`PeutAsync` `:74-76`, `ActionsAsync` `:78-84`,
  `VerifierDroit` `:86-89`), `modules/document/dotnet/LogiBTP.Documents.Tests/` (nouveau `ActionsAccordeesTests.cs`).
- **Contenu** (Q1 a) :
  - `Task<IReadOnlyCollection<string>> ActionsAccordeesAsync(Utilisateur u, TypeDocument type, CancellationToken ct)`,
    vide par défaut : actions données en plus du profil (règle de la spécialisation, pas un droit stocké).
  - `PeutAsync` = droit du profil **ou** action accordée ; `ActionsAsync` les ajoute (l'interface reçoit les mêmes
    actions dans `definition.droits`).
  - Un agent (MCP) reste borné par son plafond : l'action accordée ne s'ajoute qu'après `ExigerValidationAgent` /
    `CouvertAsync` (rien n'élargit un agent).
  - FORCER et SUPPRIMER ne sont jamais accordés par ce biais (garde dans le service).
- **Jeux de tests** : action accordée sans droit de profil → permise ; non accordée → `ACCES_REFUSE` ; FORCER accordé →
  ignoré ; agent sans plafond → refusé.
- **Critère de fin** : `dotnet test` du module Document vert.
- **Statut** : FAIT (23/12/2026).

## Lot 3 : situation, déjà facturé et reste au net HT (module Document, règle répliquée)

- **Agent** : `lot-dev` puis `revue-parite`. **Modèle** : opus.
- **Fichiers** : `modules/document/js/src/moteur-document.js` (`infoSituation` `:1049-1058`, pied `:707-790`),
  `modules/document/dotnet/LogiBTP.Documents/Calcul/MoteurDocument.cs` (`InfoSituation` `:1183-1192`, `AvancementPied`
  `:398-422`), `modules/document/tests/cas/20_situation_remise_pied.json` (nouveau, à côté de `14_situation_precedent.json`
  et `16_situation_pied.json`), `modules/document/js/ui/panneaux.js` (`:676-680`), `modules/document/js/ui/editeur-document.js`
  (infobulle des colonnes, `:1488`), `modules/document/js/personnalisation/fr.json` (`:266-267`, `:504`, `:517`).
- **Contenu** (Q6 b) :
  - Bloc sous les totaux d'une situation (présentation C) : précédent et période multipliés par le rapport
    HT net / HT des lignes **du cumul** (postes de pied HT en % ou coefficient ; les postes en mode avancement sont déjà
    comptés), arrondis par la fonction d'arrondi unique du moteur. Sans poste HT : inchangé.
  - Colonnes de la grille inchangées (par ligne) ; infobulle « Montants des lignes, avant remise de pied » quand le pied a
    un poste HT.
  - Version du moteur incrémentée (règle de calcul changée).
- **Jeux de tests** : cas du jeu commun : situation à 85 % sur un marché à remise de pied de 3 % (attendu de l'audit :
  déjà facturé 12 191,01, reste 3 325,00 à la place de 12 568,05 et 3 427,65) ; majoration de pied ; situation sans
  poste HT (inchangée).
- **Critère de fin** : `npm test`, `npm run exporter-resultats`, `dotnet test LogiBTP.slnx` verts ; `revue-parite` sans écart.
- **Statut** : FAIT (23/12/2026).

## Lot 4 : libellés du cycle par famille (module Document)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `modules/document/js/personnalisation/fr.json` (libellés des actions du cycle), l'écran ou le panneau du
  module qui affiche « Validé par le tiers » (à localiser : `modules/document/js/ui/`), un test du module.
- **Contenu** (Q17) : libellé choisi par la famille du type : « Confirmé par le fournisseur » (achats, sous-traitance),
  « Accepté par le client » (ventes) ; clé générique gardée en repli. Aucun code ni statut ne change.
- **Jeux de tests** : libellé d'une commande fournisseur, d'un devis, d'un type sans famille connue.
- **Critère de fin** : `npm test --workspace modules/document/js` vert.
- **Statut** : FAIT (23/12/2026).

## Lot 5 : notifications d'un élément marquées traitées (module Notifications)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `modules/notification/dotnet/LogiBTP.Notifications.Web/ServiceNotification.cs` (`MarquerAsync` `:168`),
  `modules/notification/dotnet/LogiBTP.Notifications.Web/Extensions.cs` (aucune route nouvelle si l'appel reste interne),
  tests du module (projet à créer s'il n'existe pas, sinon tests de base du cœur au lot 14), `modules/notification/CLAUDE.md`
  inchangé.
- **Contenu** (Q14 a) : `MarquerElementTraiteAsync(module, typeElement, idElement, ct)` : pose `ntf_traitee_le` sur les
  notifications non traitées de cet élément, pour tous les destinataires. Colonnes existantes
  (`modules/notification/db/008_notification.sql`) : pas de script.
- **Jeux de tests** : deux destinataires notifiés pour une note, marquage par élément → plus rien dans « À traiter » ;
  autre élément intact.
- **Critère de fin** : `dotnet test LogiBTP.slnx` vert.
- **Statut** : FAIT (23/12/2026).

## Lot 6 : magasinier, pièces de stock et bon de réception (cœur, serveur)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `src/LogiBTP.Api/Btp/SpecialisationBtp.cs` (surcharge de `ActionsAccordeesAsync` du lot 2 ;
  `ControlerValidationAsync` pour la réception), `src/LogiBTP.Api/Btp/StockBtp.cs` (`MagasinierAsync` `:180-184`, réutilisé),
  `src/LogiBTP.Api/Btp/MagasinBtp.cs` (`PieceAsync` `:83-114`, rien à changer si le lot 2 suffit : à vérifier),
  `src/LogiBTP.Domaine/Codes.cs` ↔ `client/src/app/codes.js` (code de refus), `client/src/app/documents/demande-validation.js`
  (refus → proposition de demande), `client/personnalisation/fr.json`, test de base (comme `NotesAPrendreBaseTests`).
- **Contenu** :
  - (Q1 a) Magasinier (service LOGISTIQUE) : CONSULTER, CREER, MODIFIER, VALIDER accordés sur la famille S ; le compte non
    magasinier garde les droits de son profil.
  - (Q2 a) VALIDER accordé sur `A_RECEPTION` au magasinier ; si une ligne dépasse la commande (même calcul que
    `RECEPTION_DEPASSEE`, lot 11 de T1223a), refus `RECEPTION_DEPASSEE_MAGASINIER` (403, message : « Réception au-delà de
    la commande : demandez la validation ») ; l'interface propose « Demander la validation ». Un profil qui a VALIDER par
    son profil n'est pas concerné.
- **Jeux de tests** : magasinière SAISIE → sortie au comptoir validée, `S_SORTIE` par `/documents` créée ; SAISIE non
  magasinier → refusé comme avant ; réception sans dépassement validée par la magasinière ; avec dépassement → code de
  refus ; parité des codes.
- **Critère de fin** : `npm test` et `dotnet test LogiBTP.slnx` verts.
- **Statut** : FAIT (23/12/2026).

## Lot 7 : retenue de garantie, TTC net et visible en brouillon (cœur, serveur)

- **Agent** : `lot-dev`. **Modèle** : opus.
- **Fichiers** : `src/LogiBTP.Api/Btp/PostesMarche.cs` (`Appliquer` `:125-168`, `Placer` `:176-191`),
  `src/LogiBTP.Api/Btp/SpecialisationBtp.cs` (`CompleterValidationAsync` `:678-680` ; transformation : `PreparerContenuSource`
  `:1015` ou point d'accroche après transformation ; enregistrement d'un brouillon du marché),
  `src/LogiBTP.Api/Btp/Structure.cs` (`:206`, inchangé sauf factorisation), `tests/LogiBTP.Calcul.Tests/PostesMarcheTests.cs`
  (nouveau), test de base sur une facture d'avancement.
- **Contenu** :
  - En tête : vérifier sur SI2026-00027 (base demo) l'absence de ligne TVA à la racine ; si une ligne TVA existe, arrêter
    et revenir à Q4 (cause ailleurs).
  - (Q3 a, Q4 a) `Appliquer` : avant de placer un poste TTC, ajoute à la racine une ligne TVA si elle n'en a pas (comme
    `MagasinBtp.cs:109-110`), placée avant les postes TTC.
  - (Q5 a) Postes du marché appliqués aussi à la facture issue d'une transformation (situation → facture d'avancement) et
    à l'enregistrement d'un brouillon de facture du marché : la retenue est visible avant la validation.
  - Factures déjà validées : inchangées (point à signaler).
- **Jeux de tests** : facture d'avancement sans ligne TVA → TVA ajoutée, retenue = 5 % du TTC net (6 649,64 HT, TVA
  1 329,93 → retenue 398,98) ; facture avec ligne TVA → inchangée ; poste HT (remise) toujours avant la TVA ; brouillon
  transformé → retenue présente.
- **Critère de fin** : `dotnet test LogiBTP.slnx` vert.
- **Statut** : FAIT (23/12/2026). Point d'accroche `CompleterBrouillonAsync` ajouté au module Document ; SI2026-00027
  reproduit par les tests (base demo absente de l'environnement).

## Lot 8 : validation des pièces d'avancement, fenêtre de contrôle et statut annoncé (cœur, client)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/documents/avertissements.js` (`confirmerAvertissements` `:16-34`, nouveau
  `resumeValidationAvancement` à côté de `resumeValidationAchat` `:40-49`), `client/src/app/pages/document.js`
  (`valider` `:1434-1462`, message `:1461`), `client/personnalisation/fr.json` (`document_btp.page.valide` `:1244`,
  `documents_btp.avertissements`), `client/test/avertissements-avancement.test.js` (nouveau).
- **Contenu** :
  - (Q7) Situation : marché, n° (ou « provisoire »), cumul HT, déjà facturé, reste à facturer (bloc du lot 3), « Retenue
    de garantie {{taux}} % : appliquée à la facture d'avancement ». Facture d'avancement : période HT, TVA, TTC, retenue,
    net à payer (montants du résultat du moteur, decimal.js). Fenêtre toujours ouverte pour ces deux types ; pas de marge.
  - (M11) Message après validation : « Document validé : {{numero}} · {{statut}} » (libellé du statut obtenu).
- **Jeux de tests** : résumé d'une situation, d'une facture d'avancement avec retenue, d'un autre type (null) ; message
  avec statut.
- **Critère de fin** : `npm test --workspace client` vert.
- **Statut** : FAIT (23/12/2026).

## Lot 9 : règlements, retenue non exigible, libellés et dates (cœur, client)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/pages/reglements.js` (`repartirDepuisPiece` `:17-24`, `aRepartir` `:126-128`, dates
  `:134`, `:150`, répartition `:166-176`), `client/personnalisation/fr.json` (`reglements_btp`, `reste_a_payer` `:5950`),
  `client/test/reglements-piece.test.js`.
- **Contenu** :
  - (Q8 a) `repartirDepuisPiece` n'a plus de repli pour une échéance que `aRepartir` écarte (`:19`) : une retenue non
    exigible n'est jamais proposée. Si le montant dépasse les échéances proposées et que la pièce a une retenue non
    exigible : message « Retenue de garantie non exigible : à pointer à la main si le client la paie ».
  - (Q9) « Reste à payer (retenue comprise) » et ligne « dont retenue non exigible » ; colonne « Reste dû » de la liste des
    factures seulement si la vue l'expose déjà, sinon au TODO.
  - Dates par `formatDate` (échéances, règlements, cautions).
- **Jeux de tests** : 7 000 sur SI2026-00026 (une échéance, retenue de 609,55 non exigible) → tout sur
  l'échéance, rien sur la retenue ; retenue exigible (caution consommée, date de libération) toujours proposée.
- **Critère de fin** : `npm test --workspace client` vert.
- **Statut** : FAIT (23/12/2026). Règle d'exigibilité dans `documents/exigibilite.js` ; colonne « Reste dû » au TODO
  (la vue des listes ne l'expose pas).

## Lot 10 : demande de validation, service et valideur du demandeur (cœur, client)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/documents/demande-validation.js` (`urlDemandeValidation` `:35-46`),
  `client/src/app/crm/crm.js` (`RESPONSABLE_DU_SERVICE` `:91`, résolution `:109`), `client/src/app/api.js` (`services`,
  `membresService` `:736-738`, si une lecture manque), `client/personnalisation/fr.json`,
  `client/test/demande-validation.test.js`.
- **Contenu** (Q10 a) : sans `ent_srv_id` (toute pièce hors exécution), le service proposé est celui du demandeur
  (premier service dont son individu est membre, par libellé) et le responsable celui de ce service ; si le demandeur en
  est le responsable, celui du service parent ; sinon note à prendre. Champs modifiables. Une pièce d'exécution garde
  son service.
- **Jeux de tests** : réception d'une magasinière (service Logistique, responsable connu) ; demandeur responsable de son
  service ; demandeur sans service ; ordre d'exécution (service de la pièce).
- **Critère de fin** : `npm test --workspace client` vert.
- **Statut** : FAIT (23/12/2026).

## Lot 11 : suppression d'un brouillon et clôture de ses demandes (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/pages/document.js` (menu de la pièce : action « Supprimer » ; `confirmer` du socle),
  `client/src/app/pages/liste.js` (`:112`, droit SUPPRIMER au lieu de `estAdmin()`), `src/LogiBTP.Api/Btp/SpecialisationBtp.cs`
  (`AvantSuppressionAsync` `:581`, `CloreDemandesValidationAsync` `:547`), `client/personnalisation/fr.json`, test de base
  et `client/test/`.
- **Contenu** (Q11 a) :
  - « Supprimer » proposé sur un brouillon (modifiable, enregistré) quand `definition.droits` contient SUPPRIMER ;
    confirmation ; retour à la liste. Le serveur garde ses refus (`DOCUMENT_LIE`, non modifiable).
  - Liste : bouton de suppression d'une ligne selon le droit du type (la liste connaît le type de la ligne ; sinon,
    serveur seul juge et message traduit).
  - `AvantSuppressionAsync` clôt les notes `VALIDATION` ouvertes de la pièce (même requête que la validation, historique
    « supprimée par … »).
  - Droits par défaut inchangés : SAISIE n'a pas SUPPRIMER ; l'administrateur peut l'accorder à l'écran des droits.
- **Jeux de tests** : brouillon supprimé par l'administrateur → tâche de validation TERMINE ; pièce transformée → refus ;
  bouton absent sans SUPPRIMER.
- **Critère de fin** : `npm test` et `dotnet test LogiBTP.slnx` verts.
- **Statut** : FAIT (23/12/2026). Écart : point d'accroche `ApresSuppressionAsync` ajouté au module Document (la clôture
  doit suivre les refus, dans la transaction) ; demande gardée tant qu'un autre indice en vigueur attend sa validation.

## Lot 12 : marge nette, pièces collées, barre sous la grille, décimal (cœur, client)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/documents/marge-affichee.js` (`:15-21`), `client/src/app/panneaux-btp.js` (`:765`,
  `lignesTotaux` `:769-775`), `client/test/marge-affichee.test.js` (nouveau ou existant).
- **Contenu** (Q12) :
  - En tête : vérifier sur DV2026-00198 que des lignes ont `lig_origine_id` (collage). Si ce n'est pas la cause, la
    chercher (droits de la définition, famille) avant de corriger.
  - « Transformée » pour la marge : présentation d'avancement ou lien de transformation de la pièce (information du
    document complet), plus la seule présence de `lig_origine_id`.
  - Marge aussi dans la barre sous la grille (`compact`), même règle de visibilité (Q18 c de T1222a).
  - `:765` : marge du détail de ligne en decimal.js (`D(...).minus(...)`), plus de `Number`.
- **Jeux de tests** : devis à lignes collées → marge affichée ; commande issue d'un devis → masquée ; profil sans
  VALIDER → masquée ; détail de ligne en décimal.
- **Critère de fin** : `npm test --workspace client` vert.
- **Statut** : FAIT (23/12/2026). Écart : le document complet ne portait pas le lien ; ajout de `transformee`
  (`DocumentCompletBtp`, lien autre qu'une copie). DV2026-00198 non vérifié (base demo absente).

## Lot 13 : unités, conversion absente signalée et libellé en infobulle (cœur, client)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/editeur-btp.js` (`changerUnite` `:679-720`, `modifier` `:756-765`),
  `client/src/app/bibliotheque/appel.js` (`conversionUnite` `:128-140`), colonne d'unité (titre de cellule),
  `client/personnalisation/fr.json` (`document_btp.editeur.unites`), `client/test/appel-unites.test.js`.
- **Contenu** :
  - (Q13 a) Ligne liée à un article, unité nouvelle sans conversion connue : message « Pas de conversion connue de {{avant}}
    vers {{apres}} pour {{article}} : prix inchangé » avec un lien vers la fiche de l'article ; l'article est chargé
    s'il ne l'est pas (`charger: true`) avant de conclure.
  - (Q18 b) Cellule d'unité : code affiché, libellé de l'unité en infobulle.
- **Jeux de tests** : BA13 m2 → pl (conversion proposée) ; m2 → u (message, prix inchangé) ; article non chargé.
- **Critère de fin** : `npm test --workspace client` vert.
- **Statut** : FAIT (23/12/2026). Écart : `message` (application) accepte des `details` pour le lien « Aller » vers la fiche.

## Lot 14 : tâches closes hors de « À traiter » ; widget « Mes tâches » (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `src/LogiBTP.Api/Btp/SpecialisationBtp.cs` (`CloreDemandesValidationAsync` `:547`, appel `:599`),
  `src/LogiBTP.Api/Btp/NotificationsBtp.cs` (sources `crm`), `client/src/app/navigation/widgets.js` (`:46-49`),
  `client/src/app/crm/` (rafraîchissement de la liste sur `SUJET_FENETRE.ENREGISTRE`), `client/personnalisation/fr.json`,
  tests de base (comme `NotesAPrendreBaseTests`) et `client/test/widgets.test.js`.
- **Contenu** (Q14 a, M1 restes) :
  - Clôture d'une demande de validation (validation, suppression du lot 11) : `MarquerElementTraiteAsync` du lot 5 pour
    la note (type d'élément de la source « tâche confiée »).
  - Note prise par un membre (Q3 b de T1222a) : si la prise passe par le module CRM sans accroche, la source
    `SourceNotesAPrendre` ne la voit qu'au passage suivant ; marquer à ce moment (ou laisser au TODO si le module CRM doit
    changer).
  - Widget « Mes tâches » (vue `mes`) parmi les widgets par défaut, module CRM actif.
  - Liste des notes rafraîchie après la clôture (« Terminé » au lieu de « À faire »).
- **Jeux de tests** : demande validée → notifications des destinataires traitées ; widget listé avec le droit `crm`.
- **Critère de fin** : `npm test` et `dotnet test LogiBTP.slnx` verts.
- **Statut** : FAIT (23/12/2026).

## Lot 15 : terrain, planifié en minutes, horaire, largeur, bouton fixé (cœur, client)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/terrain/terrain.js` (`minutesPlanifiees` `:80-83`), `client/src/app/terrain/pointage-terrain.js`
  (`:185`), feuille de style du terrain (variables du thème seulement), `client/personnalisation/fr.json`,
  `client/test/terrain*.test.js`.
- **Contenu** :
  - (N1) `minutesPlanifiees` : somme des poids **en minutes** (pas de `× 60`), arrondie à la minute ; tests réécrits en
    minutes.
  - (Q15) « Horaire 8:00 h » toujours ; « Planifié … » seulement si des tâches ont des heures et qu'elles diffèrent.
  - Largeur : plus de débordement à 390 px ; bouton Enregistrer fixé avec une marge basse réservée qui ne recouvre plus
    Saisie libre, Compléter et Repas.
- **Jeux de tests** : tâche de 480 min sur 8 h d'horaire → rien ; 420 min → « Planifié 7:00 h » ; sans tâche → horaire
  seul.
- **Critère de fin** : `npm test --workspace client` vert ; contrôle à 390 px sur le poste (e2e du lot 19).
- **Statut** : FAIT (23/12/2026).

## Lot 16 : magasin, disponible au comptoir et dépôts e2e (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/stock/magasin.js`, `src/LogiBTP.Api/Btp/MagasinBtp.cs` (lecture du disponible par
  dépôt si elle manque ; route déclarée dans `SpecialisationDroitsBtp.Routes`), `e2e/outils/` (dépôts créés par les
  scénarios : nettoyage ou réemploi), `client/personnalisation/fr.json`, `client/test/`.
- **Contenu** : disponible du dépôt choisi affiché sur chaque ligne de sortie (lecture de `v_stk_stock`) ; dépôts triés
  par code ; scénarios e2e qui réemploient un dépôt nommé au lieu d'en créer un par exécution, et nettoyage des dépôts
  e2e existants par un outil e2e (pas de script SQL).
- **Jeux de tests** : disponible affiché après choix du dépôt ; tri.
- **Critère de fin** : `npm test` et `dotnet test LogiBTP.slnx` verts.
- **Statut** : FAIT (23/12/2026).

## Lot 17 : réception, reste lisible, unités et excédent avant la création (cœur, client)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/editeur-btp.js` (`a_recevoir` `:301-360`), `client/src/app/pages/document.js` (fenêtre
  Transformer), `client/personnalisation/fr.json` (`:733`, `:1258-1259`), `client/test/`.
- **Contenu** :
  - En tête : rejouer M6 (« À recevoir » illisible) et N5 (commande « Soldée » à tort) sur CF2026-00105 ; si N5 se
    reproduit, en trouver la cause (statut SOLDE posé par les réceptions) ou le noter au TODO.
  - Entête de la commande : « Reçu 150 / 200 · reste 50 » par ligne en infobulle, résumé lisible.
  - Fenêtre Transformer : unité de chaque ligne ; alerte d'excédent dès la saisie de la quantité (même calcul que
    `RECEPTION_DEPASSEE`), avant la création.
- **Jeux de tests** : résumé d'une réception partielle ; excédent signalé dans la fenêtre.
- **Critère de fin** : `npm test --workspace client` vert.
- **Statut** : FAIT (23/12/2026).

## Lot 18 : divers interface (cœur, client)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/pages/liste.js` (`:155-165`), `client/src/app/facture-electronique/` (liste des flux),
  `client/src/app/pages/document.js` (entête : « Copie de … »), gestionnaire global des erreurs du client (à localiser),
  `client/personnalisation/fr.json`, `client/test/`.
- **Contenu** :
  - (M15) Sans droit `listes`, la page ne lance aucune lecture (`/api/listes/lot`, `/segments`) et affiche le message du
    lot 9 de T1223a.
  - FE « En erreur » : nombre d'écarts bloquants et lien vers le détail du contrôle.
  - (Q16 a) Entête d'une copie : « Copie de DV2026-00198 » (lien) ; colonne de liste seulement si la vue expose
    `ent_copie_de_id`, sinon au TODO.
  - (C-N6) Une erreur technique non métier s'affiche avec un message générique traduit (détail dans la console), plus le
    texte brut de l'exception.
- **Jeux de tests** : liste sans droit sans appel réseau ; message générique pour une `DOMException`.
- **Critère de fin** : `npm test --workspace client` vert.
- **Statut** : FAIT (23/12/2026).

## Lot 19 : e2e, documentation et TODO (cœur, e2e, docs)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `e2e/commercial-situations.spec.ts`, `e2e/crm-notes.spec.ts`, un scénario terrain et un scénario stock
  (existants ou nouveaux), `e2e/outils/`, `documentation/conception/CONCEPTION-MARCHES-REGLEMENTS.md` (`:455-457`),
  `documentation/modules/DOCUMENT.md`, `documentation/modules/CLIENT.md`, `documentation/JOURNAL-LOTS.md`, `TODO.md`.
- **Contenu** (§ 6 « À automatiser » de l'audit) :
  - N1 : pointage d'un jour planifié, bilan sans « 480:00 h ».
  - C-N3 : répartition d'un règlement partiel sur une facture à retenue non exigible.
  - C-N2 : situation sur un marché à remise de pied de 3 %, déjà facturé égal à la fiche du marché.
  - N4 : demande de validation d'une réception : service et responsable préremplis.
  - Parcours situation → facture d'avancement → règlement partiel dans `e2e/commercial-situations.spec.ts` (retenue au
    TTC net, fenêtre de validation, répartition).
  - Documentation : la règle de la retenue ne change pas (Q3 a) ; préciser dans `CONCEPTION-MARCHES-REGLEMENTS.md` que la
    pose ajoute la ligne TVA et que la retenue est posée dès le brouillon ; point d'accroche des actions accordées
    (`DOCUMENT.md`).
  - TODO : section « Campagne d'usage T1223c », restes et reports ; lignes T1223a closes (Q8).
- **Critère de fin** : e2e verts sur un poste de développement (étiquette `@api`) ; `npm test` et
  `dotnet test LogiBTP.slnx` verts.
- **Statut** : FAIT (23/12/2026). Critère e2e partiel : parcours retenue et règlement, terrain et demande de validation
  verts ; les autres scénarios au TODO.

---

## Points à signaler

1. **Droits du magasinier** (lots 2, 6) : un membre d'un service Logistique crée et valide des pièces de stock et des
   réceptions sans dépassement, quel que soit son profil. Les autres comptes SAISIE ne gagnent rien.
2. **Retenue** (lot 7) : les nouvelles factures du marché la calculent sur le TTC net ; SI2026-00026 et SI2026-00027,
   validées, gardent leur retenue sur le HT (écart à corriger par avoir si besoin, hors plan).
3. **Moteur** (lot 3) : la version du moteur change ; seules les situations en brouillon recalculées affichent la
   nouvelle base.
4. **Un clic de plus** à la validation des situations et des factures d'avancement (lot 8).
5. **Lots à reproduire d'abord** : 1 (C-N1, C-N6), 7 (ligne TVA de SI2026-00027), 12 (lignes collées de DV2026-00198),
   17 (M6, N5).

## Selon les réponses

- Q1 b : lot 2 supprimé ; lot 6 avec `db/1.12_droits_stock_saisie.sql` (puis `npm run manifeste`) et contrôle à la
  validation. Q1 c : lot 2 supprimé ; lot 6 limité aux routes du magasin.
- Q2 b : la partie réception du lot 6 reste au TODO.
- Q3 b : lot 7 change de contenu (base `HT_NET`) et le lot 19 réécrit la règle (`:455`).
- Q4 b ou c : un lot du module Document (moteur, règle répliquée, cas du jeu) avant le lot 7.
- Q6 a : lot 3 réduit aux libellés (sans règle répliquée).
- Q11 b ou c : un lot du module Document (transition « Abandonner ») avant le lot 11.
- Q14 b : lot 5 supprimé ; lot 14 réduit au widget et au rafraîchissement.

## Reporté au TODO (si les recommandations sont retenues)

- Q10 c : lister les comptes ayant VALIDER sur un type (déjà au TODO, Q13 de T1223a).
- Q9 : colonne « Reste dû » de la liste des factures si la vue ne l'expose pas (avec le solde client, `TODO.md:277`).
- Q16 : colonne « Copie de » de la liste des devis si la vue ne l'expose pas.
- Gênes non reproduites aux lots 1 et 17.
- Déjà au TODO, non traités ici : écart Analyse / lignes de la marge (`TODO.md:260-261`), marge d'un devis copié
  (`:262`), pièce vide de « Nouvelle situation » (M13, `:275`), solde client (M14, `:277`).
