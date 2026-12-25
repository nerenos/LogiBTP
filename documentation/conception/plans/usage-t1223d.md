# Campagne de nuit T1223d : plans de développement

> Réponses du 24/12/2026 : recommandations retenues partout, Q1 a (profils métier, « une base que les utilisateurs
> pourront modifier »), Q5 b sauf pour les ouvrages à PV fixe. Questions et causes : [usage-t1223d-questions.md](usage-t1223d-questions.md).
> Audit : [usage-2026-12-24-T1223d.md](../../audits/usage-2026-12-24-T1223d.md). Version relue : `main` au commit
> `dacc19c3` (= version testée `d718becf` + l'audit), par recherche directe (`graphify` absent de l'environnement).
>
> Demande : « découpe sur plusieurs plans, en priorisant les bloquants et urgents, et les modules Vente et Achat ».

## Les cinq plans, dans l'ordre

| Ordre | Plan | Contenu | Lots | Priorité |
| --- | --- | --- | --- | --- |
| 1 | [usage-t1223d-1-droits.md](usage-t1223d-1-droits.md) | Profils métier, RH bloquée, destinataire des demandes de validation, actions grisées (**FAIT** le 24/12/2026) | 5 | BLOQUANT (3 des 6), débloque les acteurs de Vente et d'Achat |
| 2 | [usage-t1223d-2-vente.md](usage-t1223d-2-vente.md) | Argent mal compté en vente : retenue, acompte, ouvrages, PV, avoirs, Ctrl+S, copie, solde client, avenant, situations (**FAIT** le 24/12/2026) | 13 | BLOQUANT (S7-1) et MAJEUR urgents |
| 3 | [usage-t1223d-3-achat.md](usage-t1223d-3-achat.md) | Achats et sous-traitance : sous-traitant non conforme, fenêtre de validation, solde de ligne, retour → avoir, marché de sous-traitance (**FAIT** le 25/12/2026) | 10 | MAJEUR urgents |
| 4 | [usage-t1223d-4-stock-execution.md](usage-t1223d-4-stock-execution.md) | Stock, exécution, SAV : 429, sorties, transformation d'un OE, réception de pose, bon d'intervention (**FAIT** le 25/12/2026) | 7 | BLOQUANT (S14-1) et MAJEUR |
| 5 | [usage-t1223d-5-transverse.md](usage-t1223d-5-transverse.md) | Pointage et planning, FE, bibliothèque, unité (dates, montants, titres), données de démonstration, TODO (**FAIT** le 25/12/2026) | 7 | MAJEUR et unité |

Les plans 1 à 3 sont détaillés lot par lot. Les plans 4 et 5 donnent les lots, leurs fichiers principaux et leur
critère de fin ; leurs fichiers seront relus au lancement, après la fusion des plans 1 à 3 (les mêmes fichiers bougent).

> Points non traités : [usage-t1223d-restes-questions.md](usage-t1223d-restes-questions.md) (analyse du 25/12/2026, répondue) et plan 6 [usage-t1223d-6-restes.md](usage-t1223d-6-restes.md).

## Règles communes

- Un lot = un module ou le cœur seul, une dizaine de fichiers au plus ; ordre socle, modules, cœur dans chaque plan.
- Aucun texte, icône ni couleur en dur (module Personnalisation) ; codes dans `codes.js` ↔ `Codes.cs` ; montants en
  decimal.js côté JS ; combos par `creerCombo`, fenêtres par `confirmer` / `alerter`.
- Règle répliquée JS / C# : dans le même lot que son cas de test, puis `npm test`, `npm run exporter-resultats`,
  `dotnet test LogiBTP.slnx`, et l'agent `revue-parite`.
- Un commit par lot ; les lots d'un plan s'enchaînent sans validation intermédiaire ; une PR par plan.
- Une ligne du TODO par reste ; une tâche faite passe dans `documentation/TACHES.md` par l'utilisateur.

## SQL prévu (mineures, à appliquer avec l'accord écrit de l'utilisateur)

Numéros indicatifs, pris dans l'ordre de passage des lots (dernière mineure du cœur : `db/1.11_crm_type_validation.sql` ;
du module Document : `modules/document/db/1.3_zones_entete_crochet.sql`) ; `npm run manifeste` après chaque ajout.

| Plan | Lot | Script | Objet |
| --- | --- | --- | --- |
| 1 | 1 | `db/1.12_profils_metier.sql` | Profils COMPTABLE, RH, CONDUCTEUR et leurs droits par défaut |
| 2 | 5 | `db/1.13_mode_calcul_ouvrage_ligne.sql` | Colonne BTP `lig_mode_calcul_ouvrage` (D / V, vide = mode du document) |
| 2 | 9 | rejouable de liste (`db/121` ou `db/1.4` à rejouer), si la vue n'a pas le signe | Avoirs en négatif dans les listes |
| 3 | 4 | `modules/document/db/1.4_solde_ligne.sql` | Solde d'une ligne (date, motif, auteur) |
| 3 | 3 | `modules/document/db/1.5_…` si la transformation A_RETOUR → avoir n'existe pas en base | Transformation retour → avoir fournisseur |

## Hors plans (au TODO)

Écarts d'unité R3, R5, R6, R10, R13, R15, R16 (gabarits de pages « maison », chantier à analyser à part) et les GENE
des scénarios, rangés par zone ; S11-2 (provenance) traité par le lot 2 du plan 4.
