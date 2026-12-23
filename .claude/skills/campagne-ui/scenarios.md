# Scénarios à plusieurs acteurs

Données de la démonstration : clients « SCI Les Érables » et « Rhône Habitat », fournisseur « Matériaux Rhône-Alpes », sous-traitant « Plomberie Dupuis et Fils », chantiers CH-2026-001 et CH-2026-002, articles PARP20 (parpaing) et BA13 (plaque de plâtre).

Le profil SAISIE n'a pas, par défaut, le droit de valider : le passage au gérant est voulu.

## essai – vérifier le dispositif (2 agents)

1. commerciale : créer un devis de trois lignes pour « SCI Les Érables », rattaché à CH-2026-001, l'enregistrer et le faire parvenir au gérant pour validation.
2. gérant : retrouver ce devis, juger s'il peut partir, le valider.

## S1 – De la demande à la commande (4)

1. commerciale : un prospect appelle pour une extension ; enregistrer la demande, ouvrir le projet, faire un devis avec une remise.
2. gérant : contrôler, demander une correction (sans la faire lui-même) par le moyen qu'il trouve dans le logiciel.
3. commerciale : trouver cette demande de correction, réviser le devis.
4. gérant : valider la nouvelle version, vérifier que l'ancienne ne peut plus partir ; le client accepte : passer en commande et en marché.

## S2 – Du chantier à la livraison (5)

1. conducteur : sur un chantier, exprimer un besoin de 200 parpaings et 40 plaques, et le transformer en commande fournisseur.
2. gérant : valider la commande.
3. magasinier : le camion livre 150 parpaings et 40 plaques ; enregistrer la réception réelle.
4. conducteur : savoir, sans téléphoner, ce qui est arrivé et ce qui manque.
5. comptable : la facture du fournisseur arrive pour la totalité ; la contrôler et signaler l'écart.

## S3 – Situation, facture et règlement (4)

1. conducteur : sur un marché du repère (ou créé pour l'occasion), établir une situation à 30 %, puis une autre à 55 %.
2. comptable : contrôler les montants (cumul, précédent, retenue, TVA) et préparer la facture d'avancement.
3. gérant : valider ; dire en moins d'une minute combien le client doit encore.
4. comptable : enregistrer un règlement partiel, puis le solde ; vérifier la pièce, la liste et l'échéance.

## S4 – Planning, terrain et heures (3)

1. conducteur : planifier demain et un jour ouvré passé pour le chef d'équipe (nom dans `acteurs.json`) sur CH-2026-001.
2. chef-equipe : retrouver ce qui est prévu, pointer le jour passé avec une heure de plus que prévu.
3. conducteur : retrouver ces heures, comprendre l'écart, les valider s'il en a le droit.

## S5 – En même temps sur la même chose (2 + 2)

Préparation : commerciale crée un devis de cinq lignes et donne le relais aux deux acteurs suivants.

1. ENSEMBLE, sur ce devis : commerciale change des quantités et ajoute une ligne en prenant son temps ; comptable ouvre le même devis, corrige l'objet et enregistre. Chacun note ce qu'il apprend de la présence de l'autre et relit la pièce à la fin.
2. gérant : ouvrir le devis, dire quelles modifications ont été gardées, et de qui.

À comparer dans le rapport : modification écrasée sans avertissement = BLOQUANT.

## S6 – Droits et erreurs (3)

1. magasinier : sortir 10 plaques pour un chantier, se rendre compte de l'erreur (il en fallait 6), corriger.
2. chef-equipe : essayer d'ouvrir un devis et la liste des salariés ; juger le message affiché. Un montant ou une donnée personnelle visible = BLOQUANT.
3. commerciale : essayer de valider son propre devis ; juger si elle comprend quoi faire ensuite.
