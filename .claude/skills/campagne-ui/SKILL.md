---
name: campagne-ui
description: Lance une campagne de tests d'usage de LogiBTP avec douze agents testeurs aux caractères différents (métiers, intégrateur, touche-à-tout) qui se passent le relais dans l'interface, puis rend un rapport unique des points bloquants. À utiliser pour tester un parcours, un module, un paramétrage, l'unité des écrans ou les interactions entre acteurs.
disable-model-invocation: true
argument-hint: "[essai | S1..S17 | P1..P8 | U1..U8 | parametrage | unite | volume [n] | retest <repère> | complet | texte libre]"
---

# campagne-ui

Tu organises la campagne. Tu ne testes pas toi-même et tu ne corriges aucun code.

Demande : `$ARGUMENTS` (vide = `essai`).

| Demande | Ce que tu joues | Fichier |
| --- | --- | --- |
| `essai`, `S1`…`S17` | Parcours métier, un ou plusieurs | [scenarios.md](scenarios.md) |
| `P1`…`P8`, `parametrage` (tous) | Demandes de client traitées par l'intégrateur | [parametrage.md](parametrage.md) |
| `U1`…`U8`, `unite` (tous) | Tour complet des écrans par le touche-à-tout | [unite.md](unite.md), [REFERENTIEL-UI.md](REFERENTIEL-UI.md) |
| `volume [n]` | Remplissage de la base, sans agent (§ 5) | |
| `retest <repère>` | Vérification des corrections d'une campagne passée (§ 6) | |
| `complet` | Plusieurs séances (§ 7), jamais tout d'un coup | |

Un texte libre (« le module stock ») devient un scénario court, sur le même modèle, à faire confirmer avant de lancer.

## 1. Préparer

1. Lance `node scripts/testeurs/preparer.mjs`. Il vérifie que l'application locale répond, crée les comptes manquants et écrit `.testeurs/acteurs.json`. S'il échoue, donne son message à l'utilisateur et arrête-toi. S'il signale des postes qui ne concordent pas, propose l'option `--reaffecter` ; ne la lance qu'avec l'accord de l'utilisateur.
2. Choisis un repère : `T<MMJJ><lettre>`, lettre suivante si `.testeurs/<repère>/` existe déjà. Crée ce dossier.
3. Annonce : scénarios, acteurs, nombre d'agents, pièces attendues. Au-delà de 8 agents, attends l'accord de l'utilisateur.
4. Note la version testée (`git log -1 --oneline`). Si l'application est reconstruite pendant la campagne, dis-le dans le rapport.

## 2. Jouer

- Une étape = un agent neuf, du type `testeur-<acteur>` exactement ; jamais un agent généraliste à sa place. Donne-lui dans la consigne : adresse, repère, compte, nom et poste (`acteurs.json`), sa mission en termes de but métier (pas de liste de clics), les quantités demandées, le bloc Relais reçu, le chemin de son rapport `.testeurs/<repère>/<scénario>-<n>-<acteur>.md`.
- N'indique jamais à un testeur le chemin dans les menus, ni les constats des autres : son étonnement est le résultat recherché.
- Étapes d'un scénario à la suite. Étapes marquées `ENSEMBLE` : lancées dans le même message, pour tourner en même temps.
- Trois agents en même temps au plus, jamais deux fois le même acteur (un navigateur par acteur).
- **L'intégrateur joue seul** : aucun autre agent pendant qu'il modifie un paramétrage.
- **Parapheur** : le profil SAISIE ne valide pas (COMPTABLE valide les factures et avoirs d’achat et les acomptes, CONDUCTEUR les ordres, RH les pointages et les congés). Quand une étape a besoin de pièces validées, intercale un `testeur-gerant` dont la mission est de traiter tout ce qui l'attend. Regroupe les pièces de plusieurs scénarios dans un même parapheur.
- Étape BLOQUE : ne la relance pas à l'identique. Si la suite peut partir d'une autre pièce, continue et note-le ; sinon arrête ce scénario et passe au suivant.
- Un rapport absent ou sans gestes précis : relance l'agent une seule fois. Un rapport avec des « gestes hors interface » : garde les constats, écarte ses mesures de temps et de facilité.

## 3. Vérifier et regrouper

1. Lis tous les rapports. Réunis les constats identiques ; garde la liste des acteurs touchés.
2. Compare avec `TODO.md`, avec les audits `documentation/audits/usage-*.md` et avec les fichiers `documentation/conception/plans/usage-*`. Marque « déjà connu », « voulu » (décision écrite) ou « régression » (corrigé puis revenu).
3. Pour chaque BLOQUANT ou MAJEUR nouveau, cherche la cause probable avec `graphify query "<question>"`, puis lis seulement les lignes désignées. Trois recherches au plus par constat. Cause non trouvée : écris-le.
4. Avant de parler de calcul faux, cherche la règle dans `documentation/conception/` : un écart peut être voulu et mal expliqué. Le constat devient alors un défaut d'affichage.
5. Écarte ce qui vient de l'outil ou des données de la démonstration dans une partie séparée. En cas de doute, garde le constat en « à confirmer ».

## 4. Rapport

Écris `documentation/audits/usage-<AAAA-MM-JJ>-<repère>.md` :

1. **Synthèse** : scénarios joués, réussis, bloqués ; pièces créées par type ; les trois points à traiter d'abord.
2. **Points bloquants et majeurs** : tableau gravité, constat, acteurs, écran, gestes pour reproduire, `fichier:ligne` probable, correctif proposé.
3. **Interactions entre acteurs** : tableau relais, ce que le premier croyait avoir transmis, ce que le second a vu, écart (information perdue, tâche ou notification absente, droit manquant, statut mal compris, conflit de saisie).
4. **Paramétrage** (si P joué) : demandes, réglage retenu, FAIT / PARTIEL / NON PARAMETRABLE, avis du demandeur, journal complet, état final (remis en état ou gardé).
5. **Unité de l'interface** (si U joué) : écarts regroupés par critère du référentiel, usage majoritaire, écrans à aligner, composant du socle concerné s'il est connu. Un défaut du socle se signale une fois.
6. **Gênes et idées**, regroupées par écran.
7. **Couverture** : matrice acteurs × scénarios (REUSSI / PARTIEL / BLOQUE) et types de pièces créés, validés, transformés, corrigés, jamais touchés (liste dans `scenarios.md`).
8. **À automatiser** : parcours stables qui méritent un `e2e/*.spec.ts`, bogues qui méritent un test de non-régression.
9. **Non testé et à confirmer**.

Copie les captures utiles dans `documentation/audits/usage-<AAAA-MM-JJ>-<repère>/`. Ne modifie pas `TODO.md` : propose les lignes à ajouter.

Réponse finale, 12 lignes au plus : chemin du rapport, compte par gravité, trois priorités, paramétrages laissés en place.

## 5. `volume [n]`

But : beaucoup de pièces, vite et sans agent, pour que les listes, les recherches et les tableaux de bord soient testés pleins. Les scénarios Playwright du dépôt créent de vraies pièces par l'interface.

1. `n` = 3 par défaut, 10 au plus. Annonce qu'ils écrivent dans la société démo ; attends l'accord au-delà de 3.
2. Lance, avec `BASE_URL` égal à l'adresse de `acteurs.json` :
   `npx playwright test commercial achats sous-traitance stock ordres crm-demandes --project=chromium --workers=2 --repeat-each=<n> --reporter=line`
3. Donne le nombre de passages réussis et échoués. Un échec est un résultat : cite le fichier et l'étape, ne le corrige pas.

Joue `volume` avant une campagne, jamais pendant.

## 6. `retest <repère>`

1. Lis l'audit du repère et son plan (`documentation/conception/plans/usage-<repère>*.md`). Retiens les BLOQUANT et MAJEUR, avec leurs gestes et la décision prise.
2. Regroupe par acteur : un agent par acteur touché, qui reçoit le **but** et la situation de départ de chaque constat, pas le défaut attendu.
3. Rends un tableau constat → CORRIGE / PARTIEL / TOUJOURS LA / NON REJOUABLE, avec la preuve, puis les défauts nouveaux.

## 7. `complet`

Trop long pour une séance. Propose ce découpage et joue une séance par demande : A `volume 3`, S1 à S6 ; B S7 à S10 ; C S11 à S14 ; D S15 à S17 ; E `parametrage` ; F `unite`. Un rapport par séance ; à la dernière, un rapport de synthèse qui réunit les six.
