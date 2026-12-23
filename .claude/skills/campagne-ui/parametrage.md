# Demandes de paramétrage

Chaque demande se joue en trois étapes, plus une remise en état commune :

1. **demandeur** (facultatif quand la demande est déjà écrite ci-dessous) : vit le problème dans l'application et complète la demande avec ses mots.
2. **integrateur**, seul : traduit, règle, vérifie, tient son journal.
3. **demandeur** : se reconnecte et refait son travail, sans savoir quel réglage a été fait. Dit si sa demande est satisfaite.

La demande est transmise mot pour mot à l'intégrateur. Ne la traduis pas en noms d'écrans.

**Fin de séance** : un dernier `testeur-integrateur`, mission « remise en état », reçoit tous les journaux de la séance. Garde un réglage seulement si l'utilisateur l'a demandé ; liste-le alors dans le rapport.

| N° | Demandeur | Demande du client |
| --- | --- | --- |
| P1 | magasinier, puis comptable | « Mon magasinier doit pouvoir valider ses réceptions et ses sorties tout seul, mais pas voir les prix de vente. Ma comptable doit valider les factures, mais jamais les devis. » |
| P2 | commerciale | « Les commerciaux peuvent valider leurs devis jusqu'à 5 000 €. Au-dessus, c'est moi, et je veux être prévenu. » |
| P3 | conducteur | « Sur mes chantiers je veux noter le code d'accès, si l'accès camion est difficile (oui ou non) et la zone (Nord, Sud, Est). Et pouvoir trier ma liste de chantiers par zone. » |
| P4 | commerciale | « Ma liste de devis : seulement ceux de l'année qui attendent une réponse, avec le client, le montant, l'âge du devis, et en rouge ceux de plus de trente jours. Que toute l'équipe l'ait. » |
| P5 | comptable | « Nos clients publics paient à 30 jours fin de mois, les particuliers 30 % à la commande et le solde à la fin. Je ne veux plus le taper. » |
| P6 | rh | « L'atelier fait 39 heures, 8 h le lundi au jeudi et 7 h le vendredi, et ferme entre Noël et le jour de l'an. Les conducteurs ne sont pas concernés. » |
| P7 | gérant | « Sur nos devis imprimés je veux une phrase sur la garantie décennale et je ne veux pas montrer le détail des ouvrages. Les factures ne changent pas. » |
| P8 | gérant | « On ne fait pas de SAV : je ne veux plus le voir. Et je veux un type de note "Visite sécurité" que seul le chantier utilise. » |

## Points à juger dans le rapport

- La demande était-elle réalisable sans développement ? Avec combien d'écrans, et lesquels étaient difficiles à trouver ?
- Qui d'autre a été touché ? Le logiciel l'avait-il annoncé ?
- L'effet est-il immédiat, après reconnexion, ou après un délai (cache) ?
- Les pièces et fiches déjà existantes ont-elles changé ?
- Le retour en arrière est-il complet ?
