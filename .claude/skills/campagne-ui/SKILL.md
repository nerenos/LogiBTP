---
name: campagne-ui
description: Lance une campagne de tests d'usage de LogiBTP avec plusieurs agents testeurs aux caractères différents (gérant, commerciale, conducteur, comptable, chef d'équipe, magasinier) qui se passent le relais dans l'interface, puis rend un rapport unique des points bloquants. À utiliser pour tester un parcours, un module ou les interactions entre acteurs.
disable-model-invocation: true
argument-hint: "[essai | S1..S6 | tout | texte libre]"
---

# campagne-ui

Tu organises la campagne. Tu ne testes pas toi-même et tu ne corriges aucun code.

Demande : `$ARGUMENTS` (vide = `essai`). Scénarios : [scenarios.md](scenarios.md). Un texte libre (« le module stock ») devient un scénario court, sur le même modèle, à faire confirmer avant de lancer.

## 1. Préparer

1. Lance `node scripts/testeurs/preparer.mjs`. Il vérifie que l'application locale répond, crée les comptes manquants et écrit `.testeurs/acteurs.json`. S'il échoue, donne son message à l'utilisateur et arrête-toi.
2. Choisis un repère : `T<MMJJ><lettre>`, lettre suivante si `.testeurs/<repère>/` existe déjà. Crée ce dossier.
3. Annonce en trois lignes : scénarios, acteurs, nombre d'agents à lancer. Au-delà de 8 agents, attends l'accord de l'utilisateur.

## 2. Jouer

- Une étape = un agent `testeur-*` neuf. Donne-lui dans la consigne : adresse, repère, compte et nom (`acteurs.json`), sa mission en termes de but métier (pas de liste de clics), le bloc Relais reçu, le chemin de son rapport `.testeurs/<repère>/<scénario>-<n>-<acteur>.md`.
- N'indique jamais à un testeur le chemin dans les menus, ni les constats des autres : son étonnement est le résultat recherché.
- Étapes d'un scénario à la suite. Étapes marquées `ENSEMBLE` : lancées dans le même message, pour tourner en même temps.
- Deux scénarios indépendants peuvent tourner en parallèle s'ils n'emploient pas le même acteur au même moment (un navigateur par acteur). Trois agents en même temps au plus.
- Étape BLOQUE : ne la relance pas à l'identique. Si la suite peut partir d'une pièce de la démonstration, continue et note-le ; sinon arrête ce scénario et passe au suivant.
- Un rapport absent ou sans gestes précis : relance l'agent une seule fois.

## 3. Vérifier et regrouper

1. Lis tous les rapports. Réunis les constats identiques ; garde la liste des acteurs touchés.
2. Compare avec `TODO.md` : marque « déjà connu » avec le numéro de ligne.
3. Pour chaque BLOQUANT ou MAJEUR retenu, cherche la cause probable avec `graphify query "<question>"`, puis lis seulement les lignes désignées. Trois recherches au plus par constat. Cause non trouvée : écris-le.
4. Écarte ce qui vient de l'outil (référence d'élément périmée, attente trop courte, 429) dans une partie séparée. En cas de doute, garde le constat en « à confirmer ».

## 4. Rapport

Écris `documentation/audits/usage-<AAAA-MM-JJ>-<repère>.md` :

1. **Synthèse** : scénarios joués, réussis, bloqués ; les trois points à traiter d'abord.
2. **Points bloquants et majeurs** : tableau gravité, constat, acteurs, écran, gestes pour reproduire, `fichier:ligne` probable, correctif proposé.
3. **Interactions entre acteurs** : tableau relais, ce que le premier croyait avoir transmis, ce que le second a vu, écart (information perdue, tâche ou notification absente, droit manquant, statut mal compris, conflit de saisie).
4. **Gênes et idées**, regroupées par écran.
5. **Matrice** acteurs × scénarios : REUSSI / PARTIEL / BLOQUE.
6. **À automatiser** : parcours réussis et stables qui méritent un `e2e/*.spec.ts`, bogues qui méritent un test de non-régression.
7. **Non testé et à confirmer**.

Copie les captures utiles dans `documentation/audits/usage-<AAAA-MM-JJ>-<repère>/`. Ne modifie pas `TODO.md` : propose les lignes à ajouter.

Réponse finale, 10 lignes au plus : chemin du rapport, compte par gravité, trois priorités.
