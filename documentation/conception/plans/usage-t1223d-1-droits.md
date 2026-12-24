# T1223d, plan 1 : droits par métier et demandes de validation

> Priorité : **BLOQUANT** (S13-1, S13-2, S16-1) et préalable des plans Vente et Achat (comptable qui encaisse l'acompte,
> valideur des pièces). Index : [usage-t1223d.md](usage-t1223d.md). Questions : Q1 a, Q2 a et Q21 (responsables de
> service de la démo) de [usage-t1223d-questions.md](usage-t1223d-questions.md).

| Lot | Titre | Module | Dépend de | Statut |
|---|---|---|---|---|
| 1 | Profils métier par défaut : COMPTABLE, RH, CONDUCTEUR | cœur (`db`, serveur) | — | FAIT (24/12/2026) |
| 2 | RH : contrôle RH avant le contrôle de saisie (congés, pointages) | `modules/pointage` | — | FAIT (24/12/2026) |
| 3 | Destinataire d'une demande de validation : chaîne de repli | cœur (client, serveur) | 1 | FAIT (24/12/2026) |
| 4 | Salarié sans individu : individu créé à l'enregistrement | cœur (serveur) | — | FAIT (24/12/2026) |
| 5 | Actions grisées avec leur motif, refus lisibles | cœur (client), socle et modules Droits, Navigation (accroches) | 1 | FAIT (24/12/2026) |

**Fichiers partagés** : `client/personnalisation/fr.json` (lots 3, 5) ; `scripts/testeurs/preparer.mjs` (lots 1, 3).

**Règles répliquées** : aucune.

---

## Lot 1 : profils métier par défaut (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `db/1.12_profils_metier.sql` (nouveau), `db/installation/scripts.txt` (par `npm run manifeste`),
  `db/221_droits.sql` (lecture : forme des droits du profil SAISIE, `:47-70`), `modules/droits/db/009_droits.sql`
  (lecture : table `profil`), `src/LogiBTP.Api/Btp/SpecialisationDroitsBtp.cs` (nœuds `comptabilite`,
  `facture_electronique`, `rentabilite`, `pointage`, `ressources`, familles E), `src/LogiBTP.Api/Btp/Equipes.cs:249-254`,
  `scripts/testeurs/preparer.mjs:13-25`, `src/LogiBTP.Api.Tests/` (test d'intégration des droits).
- **Contenu** (Q1 a, « une base, les utilisateurs pourront modifier ») :
  - Trois profils non système, non totaux, modifiables et supprimables comme tout profil créé dans le paramétrage :
    COMPTABLE, RH, CONDUCTEUR. Chacun part des droits de SAISIE (copie des lignes `droit_profil` de SAISIE), puis :
    - COMPTABLE : nœuds `comptabilite` et `facture_electronique` (Consulter, Modifier, Créer) ; Rentabilité en
      consultation ; VALIDER sur les règlements, sur l'encaissement d'un acompte (S10-12 : droit exigé à repérer en tête
      de lot, `Acomptes.cs`), sur les factures d'achat et de sous-traitance ;
    - RH : nœud `pointage` en portée TOUT (Consulter, Modifier, Créer, Supprimer) ; congés et paie (déjà permis à un
      membre d'un service ADMINISTRATIF par `EstRhAsync`, le profil l'ouvre aussi hors de ce service) ;
    - CONDUCTEUR : Rentabilité en consultation ; VALIDER sur les types de la famille E (OE, OF, PO, OST, DAP, DAC) ;
      création des équipes : `Equipes.DroitAsync` accepte aussi un compte qui a CREER sur le nœud `ressources/equipes`
      (nouveau sous-nœud, porté par le profil), en plus de l'administrateur et du responsable de service.
  - Réalisé : nœud racine `equipes` et non `ressources/equipes`, car SAISIE a CREER sur `ressources` et en aurait
    hérité ; `GET /api/ressources/equipes/droits` annonce le droit à l'écran (lot 5) ; tests dans
    `tests/LogiBTP.Calcul.Tests/ProfilsMetierBaseTests.cs`.
  - Script idempotent (`ON CONFLICT DO NOTHING`) : ne touche jamais un profil existant du même code ni les droits qu'un
    utilisateur y a changés.
  - Préparateur des testeurs : comptable → COMPTABLE, rh → RH, conducteur → CONDUCTEUR ; un compte existant au mauvais
    profil est corrigé (aujourd'hui « laissé tel quel », `:77`).
- **Critère de fin** : sur une base neuve, `profil` contient les trois codes ; test d'intégration : un compte COMPTABLE
  voit le menu Compta (`GET` d'une route du nœud `comptabilite` en 200), un compte RH valide un congé, un compte
  CONDUCTEUR enregistre une équipe et valide un OE ; SAISIE inchangé (mêmes refus qu'avant). `dotnet test` vert, sauf
  les échecs déjà présents sur `main`.

## Lot 2 : RH, contrôle RH avant le contrôle de saisie (module Pointage)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `modules/pointage/dotnet/LogiBTP.Pointage.Web/ServicePointage.cs` (`SalarieAsync` `:390-395`),
  `ServiceConges.cs` (`ModifierAsync` `:233-250`, `TraiterAsync` `:253-260`, `:133`, `:198`), `ServiceSynthese.cs`
  (lecture), `modules/pointage/dotnet/LogiBTP.Pointage.Tests/` (tests de service).
- **Contenu** (S13-2, défaut de code, § 0 des questions) : `SalarieAsync` accepte un utilisateur reconnu RH
  (`EstRhAsync`) en plus de l'administrateur et de `PeutSaisirAsync` ; donc la RH accepte, refuse et modifie un congé,
  saisit une absence et corrige un pointage d'un autre service. Le chef d'équipe et le salarié gardent leurs portées.
- **Critère de fin** : test : un membre d'un service ADMINISTRATIF au profil SAISIE valide le congé d'un salarié d'un
  autre service et corrige son pointage ; un SAISIE hors service ADMINISTRATIF reste refusé (`POINTER`).
  `dotnet test modules/pointage` vert.

## Lot 3 : destinataire d'une demande de validation, chaîne de repli (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/documents/demande-validation.js` (`urlDemandeValidation` `:45-60`),
  `client/src/app/crm/crm.js` (`:91`, `:120-130`, résolution du responsable), `src/LogiBTP.Api/Btp/` (nouvelle route de
  lecture « valideurs d'un type » : comptes qui ont VALIDER sur le nœud du type, par `IDroits.AutoriseAsync`, rattachée
  dans `SpecialisationDroitsBtp.Routes`), `src/LogiBTP.Api/Btp/SpecialisationBtp.cs` (tâches des pièces créées par une
  transformation), `client/personnalisation/fr.json`, `client/test/demande-validation.test.js`.
- **Contenu** (Q2 a ; N4, S8-5, S10-13, S14-4, S11-1) :
  - Responsable de la tâche : responsable du service de la pièce → responsable du service du demandeur → à défaut,
    tâche « à prendre » adressée en destinataires à **tous les comptes qui ont VALIDER sur le type** (administrateurs
    compris), notifiés ; le premier qui valide la pièce clôt la tâche (règle existante).
  - La fenêtre de la note affiche qui recevra la tâche avant l'enregistrement.
  - Pièce née d'une transformation sans validation automatique (OF, PO, DAP, DAC, OST) : tâche au responsable du service
    de l'ordre, par la même chaîne.
  - Réalisé : chaîne calculée par le serveur seul (`DemandesValidationBtp.cs`) et lue par la note ; un responsable qui ne
    peut pas valider garde la tâche, et ceux qui le peuvent en sont destinataires ; « Mes tâches » montre aussi une tâche
    sans responsable qui m'est adressée ; la note signale une demande déjà ouverte. Les responsables de service de la
    démonstration restent au plan 5, lot 7.
- **Critère de fin** : tests unitaires de la chaîne (trois cas : responsable de la pièce, du demandeur, aucun) ; e2e
  `crm-notes` : demande d'un compte SAISIE sans responsable de service, la tâche apparaît dans « Mes tâches » du gérant.

## Lot 4 : salarié sans individu, individu créé à l'enregistrement (cœur)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `src/LogiBTP.Api/Btp/SalariesAnnuaire.cs`, enregistrement du salarié (fiche SALARIE, à repérer depuis
  `SalariesAnnuaire`), `src/LogiBTP.Api.Tests/`, `TODO.md:305-307`.
- **Contenu** (TODO « Salarié d'une agence », lié à Q2) : un salarié enregistré sans « Individu (annuaire) » reçoit un
  individu créé avec son identité et son rattachement (règle déjà écrite pour l'individu lié) ; il est alors proposé
  comme responsable ou destinataire d'une note. Pas de doublon : un individu de même nom, prénom et naissance dans
  l'agence est repris.
- **Critère de fin** : test : salarié créé sans individu → `sal_ind_id` rempli, individu rattaché à l'agence ; e2e
  `crm-notes` « Salarié d'une agence » vert ; ligne du TODO close.

## Lot 5 : actions grisées avec leur motif, refus lisibles (cœur, client)

- **Agent** : `lot-dev`. **Modèle** : sonnet.
- **Fichiers** : `client/src/app/ressources/` (équipes : bouton de création et Enregistrer), `client/src/app/pointage/`
  (congés : Valider, Refuser), menu (entrées Compta et Rentabilité : motif si absentes), `client/src/app/erreurs.js` ou
  équivalent (message d'un 403 `AccesRefuse` : « Réservé à … » au lieu de « Droit X refusé »), `client/personnalisation/fr.json`.
- **Contenu** (S13-1, S13-2, S16-1, S16-3, R12) : une action que le compte ne peut pas faire est grisée **avant** la
  saisie, avec une infobulle qui dit pourquoi et à qui s'adresser ; un 403 encore reçu affiche le motif métier, jamais le
  code technique. Fiche Rentabilité ouverte sans droit : message « réservé aux profils … » au lieu d'une page vide.
- **Critère de fin** : compte SAISIE : création d'équipe grisée avec motif ; `npm test` vert ; aucun texte en dur
  (contrôle de l'interface du dépôt).
