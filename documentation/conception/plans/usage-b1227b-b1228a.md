# Campagnes d'usage B1227B et B1228A (27 et 28/12/2026)

Audits : `documentation/audits/usage-2026-12-27-B1227B.md` (parcours des écrans) et `usage-2026-12-28-B1228A.md` (intégrateur,
paramétrage), sur le poste, non suivis par git.

## Décisions de l'utilisateur (28/12/2026)

| Question | Décision |
| --- | --- |
| Q1 Situations déjà faussées | base de démonstration : aucun rattrapage, la base est recréée à zéro et la création est vérifiée |
| Q2 Droit « montants de vente » | masque les prix de vente **et** les coefficients ; accordé à tous les profils sauf Magasinier |
| Q3 Échéances | bases « à la commande » et « à la réception », et % d'acompte sur la condition de règlement |
| Q4 Textes d'une pièce issue d'une autre | modèle du type cible, sauf texte personnalisé |
| Q5 Congé validé | jours figés à la validation |
| Q6 Type de note réservé à un service | réservé à la saisie seule ; module SAV coupé : les interventions restent, l'écran l'explique |
| Q7 Reçu d'acompte | pointé d'office si un seul règlement a le même montant |
| Q8 Unité de l'interface (E1 à E10) | chantier séparé, plus tard |

## Réalisé

| Lot | Contenu |
| --- | --- |
| 1 et 2 | dotations, copie d'un profil, membres d'un service, « Envoyer plus tard », dates impossibles refusées |
| 3 | pièces de stock sans TVA, échéance ni net à payer |
| 4 | condition du client sur une pièce neuve, textes du type cible, reçu d'acompte pointé |
| 5 | base créée de zéro vérifiée (voir plus bas) |
| 6 | état de la pièce identique à la liste, panneaux repliés en fenêtre étroite, montant à demander |
| 7 (`db/1.29`) | nœud de droits `montants_vente`, masqué par le serveur (`Btp/MontantsVente.cs`) ; profil MAGASINIER livré ; refus de droits durables à l'écran |
| 8 | vue d'origine par défaut, filtres rapides propres à la vue, champs ajoutés en tête du concepteur |
| 9 (`pointage 1.1`, `db/1.30`) | jours d'un congé validé figés (`pco_jours`), tâche « Congé demandé » fermée avec la demande, types de note réservés, confirmation avant de couper un module, thèmes de ses listes masqués |
| 10 (`document 1.5`) | bases `COMMANDE` et `RECEPTION`, `cpa_acompte` repris sur le devis, conditions `30CDE_30J` et `40CDE_REC` livrées |
| 11 | gênes d'écran ci-dessous |

Lot 11 : « Valider » en sous-traitance ; analyse des achats sans prix client ni marge ; vue « Mouvement » des pièces de stock (coût seul) ;
compteur des listes égal au total ; « Supprimer » proposé sur un brouillon seulement ; prix unitaires non additionnés ; élément des
documents de la GED en toutes lettres ; facture « déjà émise » ; brouillon « en attente de validation par… » ; dépassement de la limite
annoncé comme une demande transmise ; « Livrée en partie » seulement après un bon de livraison ; réception avec réserves sans détail ;
décocher « Consulter » retire les autres actions (JS et C#) ; nouveau profil proposé sans recharger ; colonne Total du pointage à 1440 px.

## Base créée de zéro

- Tous les scripts du manifeste, démonstration comprise, passent sur une base vide.
- Défaut trouvé et corrigé : `db/1.30` lisait une colonne de `pointage 1.1`, joué après elle (`-- requiert: pointage 1.1`).
- La base neuve a le profil MAGASINIER, mais aucun compte ne le porte : le donner aux comptes du magasin.

## SQL

Base recréée à zéro : rien à faire. Base gardée (avec accord écrit) : `modules/document/db/1.5`, `modules/pointage/db/1.1`, `db/1.29`,
`db/1.30`, puis rejouer `db/176`, `db/300` et `db/121`, avant de relancer l'API.

## Restes

- Interface unifiée (E1 à E10) : chantier à part.
- Pastille « Compteurs » du matériel : sens du « 0 » à préciser.
- AV2026-00010 (B1227B) : non vérifié.
