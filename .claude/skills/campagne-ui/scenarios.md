# Scénarios métier

Entre parenthèses : nombre d'agents. Les quantités sont des objectifs ; un agent qui n'y arrive pas dit combien il a fait et pourquoi.

## Données de la démonstration

- Clients « SCI Les Érables » (chantiers CH-2026-002 et CH-2026-003, marchés M-2026-002-1 et M-2026-003-1) et « Rhône Habitat » (aucun marché : à créer si besoin). CH-2026-001 « Maison Martin » appartient à une autre cliente : ne pas l'associer aux Érables.
- Fournisseur « Matériaux Rhône-Alpes » (il existe aussi une agence du même nom), loueur « LocaPro », sous-traitant « Plomberie Dupuis et Fils ».
- Articles PARP20 (parpaing : stock à l'unité, achat à la palette, vente au m²) et BA13 (plaque : stock et vente au m², achat à la plaque).
- Le profil SAISIE ne valide pas : voir « Parapheur » dans SKILL.md. Une situation de travaux n'applique pas la retenue de garantie, la facture oui.

## Types de pièces à couvrir

Vente : devis, commande, bon de livraison, retour, situation, situation de production, facture, facture d'avancement, demande d'acompte, avoir. Achat : demande de prix, commande, réception, retour, facture, situation fournisseur, avoir. Sous-traitance : appel d'offres, commande, facture d'avancement, avoir. Stock : demande, réservation, entrée, sortie, transfert, inventaire. Ordres : exécution, bureau d'études, méthodes, fabrication, colisage, livraison, pose, demande d'achat, demande d'approvisionnement, sous-traitance, SAV, entretien.

---

## essai – vérifier le dispositif (2)

1. commerciale : créer un devis de trois lignes pour « SCI Les Érables », rattaché à CH-2026-002, l'enregistrer et le faire parvenir au gérant pour validation.
2. gérant : retrouver ce devis, juger s'il peut partir, le valider.

## S1 – De la demande à la commande (4)

1. commerciale : un prospect appelle pour une extension ; enregistrer la demande, ouvrir le projet, faire un devis avec une remise.
2. gérant : contrôler, demander une correction (sans la faire lui-même) par le moyen qu'il trouve dans le logiciel.
3. commerciale : trouver cette demande de correction, corriger le devis.
4. gérant : valider la nouvelle version, vérifier que l'ancienne ne peut plus partir ; le client accepte : passer en commande et en marché.

## S2 – Du chantier à la livraison (5)

1. conducteur : sur un chantier, exprimer un besoin de 200 parpaings et 40 plaques, et le transformer en commande fournisseur.
2. gérant : valider la commande.
3. magasinier : le camion livre 150 parpaings et 40 plaques ; enregistrer la réception réelle.
4. conducteur : savoir, sans téléphoner, ce qui est arrivé et ce qui manque.
5. comptable : la facture du fournisseur arrive pour la totalité ; la contrôler et signaler l'écart.

## S3 – Situation, facture et règlement (5)

1. conducteur : créer un devis de quatre lignes pour « SCI Les Érables », le mener jusqu'au marché avec le parapheur, puis établir une situation à 30 %.
2. gérant (parapheur) : valider ce qui l'attend.
3. comptable : contrôler la situation, produire la facture d'avancement (retenue de garantie, TVA), puis établir la situation suivante à 55 %.
4. gérant : valider ; dire en moins d'une minute combien le client doit encore.
5. comptable : enregistrer un règlement partiel, puis le solde ; vérifier la pièce, la liste et l'échéance.

## S4 – Planning, terrain et heures (3)

1. conducteur : planifier demain et un jour ouvré passé pour le chef d'équipe (nom dans `acteurs.json`) sur CH-2026-001.
2. chef-equipe : retrouver ce qui est prévu, pointer le jour passé avec une heure de plus que prévu.
3. conducteur : retrouver ces heures, comprendre l'écart, les valider s'il en a le droit.

## S5 – En même temps sur la même chose (6)

0. commerciale : créer un devis de cinq lignes et donner le relais.
1. ENSEMBLE, sur ce devis : commerciale change des quantités et ajoute une ligne en prenant son temps ; comptable ouvre le même devis, corrige l'objet et enregistre. Chacun note ce qu'il apprend de la présence de l'autre et relit la pièce à la fin.
2. gérant : ouvrir le devis, dire quelles modifications ont été gardées, et de qui.
3. ENSEMBLE : rh et conducteur modifient la même fiche chantier (dates pour l'un, conducteur ou commentaire pour l'autre).

Modification écrasée sans avertissement = BLOQUANT.

## S6 – Droits et erreurs (4)

1. magasinier : sortir 10 plaques pour un chantier, se rendre compte de l'erreur (il en fallait 6), corriger.
2. chef-equipe : essayer d'ouvrir un devis et la liste des salariés ; juger le message affiché. Un montant ou une donnée personnelle visible = BLOQUANT.
3. commerciale : essayer de valider son propre devis ; juger si elle comprend quoi faire ensuite.
4. rh : chercher le salaire et les données confidentielles d'un salarié ; dire ce qui est visible, masqué, et si l'accès est signalé.

---

## S7 – Gros chiffrage (5) – 6 devis, 1 de 60 lignes

1. metreur : préparer la bibliothèque du dossier : cinq articles et deux ouvrages composés, avec prix d'achat et unités différentes.
2. metreur : devis de 60 lignes en cinq tranches pour « Rhône Habitat » : ouvrages de l'étape 1, dix lignes au métré, une tranche en option, une variante, une tranche multipliée par trois logements identiques.
3. commerciale : reprendre ce devis : analyser la marge, appliquer une remise en pied, retenir l'option, en faire quatre déclinaisons par copie (autre client, autre taux de TVA, version allégée, version sans pose).
4. gérant : comparer les cinq devis, en valider deux, dire lequel gagne le plus.
5. metreur : le client négocie après envoi : produire l'indice suivant du devis validé, changer dix lignes d'un coup, vérifier ce que devient l'indice précédent.

## S8 – Achats complets (7) – 3 demandes de prix, 2 commandes, 3 réceptions, 1 retour, 2 factures, 1 avoir

1. acheteur : consulter trois fournisseurs pour huit articles, saisir leurs réponses (prix et délais différents), comparer, répartir en deux commandes chez deux fournisseurs et pour deux chantiers.
2. gérant (parapheur).
3. magasinier : recevoir la première commande en deux fois, la seconde en une fois avec deux articles abîmés à renvoyer.
4. gérant (parapheur).
5. acheteur : suivre les reliquats, solder une ligne qui n'arrivera pas, enregistrer le retour.
6. comptable : saisir les deux factures (l'une avec un prix différent de la commande) et l'avoir du retour, imputer l'avoir, régler le reste.
7. acheteur : vérifier que les nouveaux prix servent (ou non) au prochain devis et à la prochaine commande.

## S9 – Sous-traitance et paiement direct (6)

1. acheteur : appel d'offres auprès de deux sous-traitants pour un lot de CH-2026-002, choix, commande de sous-traitance liée au marché de vente.
2. gérant (parapheur) : valider, vérifier les pièces administratives du sous-traitant (attestations, dates).
3. conducteur : constater l'avancement à 40 % puis à 70 %.
4. comptable : factures d'avancement du sous-traitant (autoliquidation, retenue ou caution), demande de paiement direct, lien avec la facture au client.
5. gérant (parapheur).
6. comptable : vérifier le reste agréé, le cumul et ce que le client paie à chacun.

## S10 – Un chantier facturé de bout en bout (8) – 1 acompte, 4 situations, 4 factures, 1 avoir, 5 règlements

1. commerciale : devis de huit lignes, deux taux de TVA, condition de paiement en deux échéances ; jusqu'à la commande.
2. gérant (parapheur) : valider, passer en marché avec retenue de garantie de 5 %.
3. comptable : demande d'acompte de 20 %, règlement de l'acompte.
4. conducteur : situations à 25 %, 50 % et 75 %, chacune après la facture de la précédente ; un avenant de deux lignes au milieu.
5. comptable : les factures d'avancement ; vérifier à chaque fois cumul, précédent, déduction de l'acompte, retenue, TVA. À alterner avec l'étape 4 et le parapheur, autant de fois que nécessaire.
6. comptable : la troisième facture est fausse : avoir, reprise de la situation, nouvelle facture.
7. conducteur : dernière situation à 100 %, réception du chantier, une réserve.
8. comptable et gérant (deux agents à la suite) : retenue à libérer, solde du client, relance de l'échéance en retard jusqu'à l'envoi (non cliqué), rentabilité du chantier : budget, engagé, facturé.

## S11 – Du devis à la pose (8) – une dizaine d'ordres

1. commerciale : devis de menuiserie : une fourniture fabriquée, une achetée, une prise en stock, une sous-traitée, une pose.
2. gérant (parapheur) : validation, commande, marché.
3. conducteur : lancer l'exécution ; vérifier que chaque ligne part vers le bon service.
4. metreur : ordre du bureau d'études et ordre des méthodes : les prendre en charge, les terminer.
5. magasinier : fabrication terminée : colisage, livraison, réservation et transfert du stock.
6. acheteur : la demande d'achat et la sous-traitance.
7. technicien : la pose sur le terrain, réception avec une réserve.
8. conducteur : dire où en est chaque ligne sans ouvrir plus de trois écrans ; retrouver ce qui bloque et ce qui est en retard.

## S12 – Un mois de magasin (5) – 12 mouvements au moins

1. magasinier : nouveau dépôt ; entrée de six articles, dont deux dans une autre unité ; deux transferts ; trois sorties pour deux chantiers ; un retour de chantier.
2. gérant (parapheur).
3. rh : remettre des équipements (EPI, outillage) à trois salariés ; en reprendre un ; retrouver ce que chacun détient.
4. magasinier : inventaire du dépôt avec trois écarts ; rupture prévue sur un article ; proposition d'approvisionnement.
5. comptable : état valorisé : recalculer le prix moyen de deux articles à la main ; expliquer la différence avec le dernier prix d'achat.

## S13 – Un mois de paie (7) – 5 journées, 3 salariés, 2 congés

1. conducteur : composer une équipe de trois salariés avec le chef d'équipe comme chef ; planifier la semaine ouvrée passée sur deux chantiers.
2. chef-equipe : pointer les cinq jours pour toute l'équipe, avec un absent un jour, des heures supplémentaires un autre et deux chantiers le même jour.
3. ENSEMBLE : chef-equipe demande un congé qui chevauche un jour pointé ; rh cherche les heures manquantes de la semaine.
4. rh : traiter le congé, corriger une journée, valider la semaine, la dévalider pour une erreur, la revalider.
5. rh : habilitations : en ajouter une qui expire bientôt, retrouver qui n'est plus à jour ; un salarié sans la bonne habilitation est-il signalé au planning ?
6. conducteur : le planning tient-il compte du congé accepté ?
7. rh : export de paie du mois jusqu'au fichier ; recalculer un salarié à la main.

## S14 – Après la vente (4)

1. commerciale : un client signale une panne ; enregistrer l'équipement posé (numéro de série, garantie) et la demande.
2. technicien : retrouver le client et l'historique sur le téléphone, intervenir, consommer une pièce, faire signer.
3. comptable : facturer ce qui n'est pas sous garantie.
4. commerciale : répondre au client qui rappelle : où en est-on, combien, encore garanti ?

## S15 – Papiers et suivi (5) – 10 notes, 6 documents, 2 plans

1. conducteur : deux plans avec deux indices, un bordereau à trois destinataires, un visa refusé puis accepté.
2. commerciale : une journée de suivi : appels, rendez-vous, rappels, une réunion privée, une tâche confiée au conducteur, une à prendre par un service.
3. conducteur : retrouver et traiter ce qui lui est confié.
4. rh : ranger six documents, retrouver l'un d'eux par son contenu, en remplacer un par une nouvelle version, en supprimer un et le récupérer.
5. commerciale : préparer un courriel avec un devis en pièce jointe, jusqu'au bouton d'envoi (non cliqué) ; aperçu de l'édition du devis : mentions, totaux, coupures de page.

## S16 – Clôture du mois (4)

1. comptable : retrouver tout ce qui n'est pas facturé, pas réglé, pas ventilé ; ventiler cinq pièces ; contrôler la TVA.
2. comptable : préparer l'export comptable sans l'envoyer ; vérifier l'équilibre d'un journal à la main. Page Facturation électronique : dire quelles factures partiraient et pourquoi les autres non.
3. gérant : rentabilité de trois chantiers : expliquer chaque chiffre en ouvrant son détail ; comparer avec la fiche du chantier.
4. comptable : répondre au gérant sur l'écart qu'il a trouvé, en partant de son relais.

## S17 – Une journée d'entreprise (9, par vagues de 3 ENSEMBLE)

Chaque acteur a sa journée et réagit à ce que les autres ont fait. But : listes, notifications et verrous quand tout le monde travaille.

- Vague 1 : commerciale (deux devis et trois notes), magasinier (une réception, deux sorties), conducteur (planning du lendemain, un besoin urgent).
- Vague 2 : gérant (traite tout ce qui l'attend), acheteur (traite le besoin urgent), chef-equipe (pointe sa journée).
- Vague 3 : comptable (factures du jour), rh (heures de la veille), commerciale (réponses reçues, suite des devis).

À relever : ce que chacun apprend sans qu'on le lui dise, ce qui arrive trop tard, ce qui n'arrive jamais.
