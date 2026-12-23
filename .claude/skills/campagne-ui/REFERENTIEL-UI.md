# Référentiel d'unité de l'interface

La règle est l'usage majoritaire des écrans, sauf quand le projet a tranché (colonne « Attendu »). Un écart justifié par le métier n'est pas un défaut : écris la raison.

| N° | Critère | Attendu | Exemples d'écarts |
| --- | --- | --- | --- |
| R1 | Titre | Un seul titre par écran, identique au menu et à l'onglet du navigateur | menu « Livraisons », page « Bons de réception » |
| R2 | Vocabulaire | Un mot par action et par notion, partout | Enregistrer / Sauver ; Bon de livraison / Réception / Livraison ; Tiers / Client |
| R3 | Boutons | Même ordre, même place, même style pour l'action principale ; groupes séparés | principal à gauche ici, à droite là |
| R4 | Icônes | Une icône par action, une action par icône ; infobulle présente | deux icônes pour Supprimer |
| R5 | Listes | Recherche, filtres, tri, colonnes, compteur, export et état vide au même endroit ; double clic ouvre | page à tableau maison sans tri ni filtre |
| R6 | Fiches et pièces | Consultation, modification et création signalées de la même façon ; mêmes onglets dans le même ordre | onglet Suivi absent d'un type |
| R7 | Listes de choix | Combo avec saisie et F4 ; pas de liste native | `<select>` simple, F4 qui fait autre chose |
| R8 | Dates et heures | JJ/MM/AAAA, saisie abrégée acceptée ; durées en h:mm | 2027-02-28 affiché, 7.5 h |
| R9 | Nombres | Espace pour les milliers, virgule, 2 décimales pour un montant, unité à côté de la quantité | 1234.5, quantité sans unité |
| R10 | Fenêtres | Fenêtres du logiciel, titre, bouton par défaut, Échap et Entrée ; conséquence annoncée avant une action irréversible | fenêtre du navigateur, suppression sans confirmation |
| R11 | Messages | Succès dans le bandeau, erreur dans la fenêtre prévue ; dit quoi faire ; pas de code technique | « Droit GERER_STOCK refusé » |
| R12 | Droits | Action interdite signalée avant la saisie, jamais par une page vide | menu proposé puis refus |
| R13 | Statuts | Même libellé et même couleur pour un même état, dans la liste et dans la pièce | « Envoyé » bleu ici, texte brut là |
| R14 | Clavier | Tab dans l'ordre visuel, Entrée et Échap prévisibles, mêmes raccourcis | Suppr efface une cellule ou une ligne |
| R15 | Présentation | Mêmes tailles, marges, couleurs ; clair et sombre lisibles ; pas de défilement horizontal | champ de 24 px à côté d'un champ de 32 px |
| R16 | Navigation | Retour à la liste au même endroit, modifications non enregistrées signalées | page fermée sans avertir |
| R17 | Textes | Français, accents, singulier et pluriel, pas de clé ni de code visible | « Nouveau facture », `pages_btp.titre` |
| R18 | Cohérence de fond | Une même donnée a la même valeur et le même nom partout | reste à payer différent entre la pièce et la liste |
