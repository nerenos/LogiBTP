# Campagne d'usage B1227A, partie 1 (27/12/2026)

Audit : `documentation/audits/usage-2026-12-27-B1227A-partie1.md` (poste, non suivi par git), joué sur `main` (af1ef15), donc sans
les corrections de B1226B. Corrections ajoutées à la même PR que [B1226B](usage-b1226b.md).

| Constat | Cause | Correction |
| --- | --- | --- |
| B1 Commande de sous-traitance validée, engagé à 0 | `lig_solde` lu comme « ligne soldée » alors qu'il dit « cette ligne solde celle de son parent » (posé quand la commande solde l'appel d'offres) | `RentabiliteBtp.Engage` ne lit plus que `document_ligne_solde` (`VersionRegles` 14 : recalcul de tous les chantiers) ; même erreur retirée de la prévision de stock, du besoin MCP et des achats en cours d'un article |
| M1 Export comptable avec une date impossible | champ invalide lu comme vide, donc sans borne | aperçu et export refusés ; aperçu périmé dès que la période ou les types changent |
| M2 Page « Tiers » vide pour le comptable | la page lisait une route de paramétrage | `GET /api/comptabilite/reglages` (droit du module), boutons inactifs si le chargement échoue |
| M4 Total des situations | montants cumulés additionnés | plus de total sur cette liste |
| M5 Total des réceptions | retours comptés en plus | montants des retours négatifs dans `v_liste_documents` |
| M6 Pas de liste de l'échu | | colonnes « Échéance », « Retard » et indicateurs « Échu » (total, 1 à 30, 31 à 60, plus de 60 jours) des trois listes de factures (`f_document_echu`) |
| M7 Pas d'état de TVA | | « TVA de la période » par compte sous l'aperçu de l'export (écritures seules, sans les encaissements) |
| M8 « 15/01 » tapé le 27/12 donne janvier passé | année en cours prise d'office | `data-avenir` : échéances, rappels, délais de réserve et visas prennent la prochaine date à venir |
| M9 Recherche des notes sensible aux accents | | `unaccent` (notes, demandes, plans) |
| M11 Reste à facturer différent entre la fiche et la Rentabilité | un marché sans commande n'est compté que sur la fiche | signalé des deux côtés avec son montant ; les deux calculs restent distincts |
| M12 Heures sans coût invisibles près de la marge | | avertissement en haut du Détail, marque dans la Liste |
| M13 Reste à facturer après acompte encaissé | | déjà corrigé par le lot 2 de B1226B |

Gênes corrigées : note privée ou personnelle signalée dans les listes, règle de « Privée » écrite dans la case ; « HT net » du réalisé
et marge de 100 % sans coût, déjà corrigés par le lot 2 de B1226B.

## Restes de B1225B à B1227A (27/12/2026, même PR)

Décisions de l'utilisateur : un marché sans commande est suivi avec un budget à 0 ; Sage tient la banque ; « Validé » et « Envoyé »
séparés dans une PR à part.

| Thème | Réalisé |
| --- | --- |
| Rentabilité (`db/1.25`, `VersionRegles` 15) | marché sans commande compté dans le reste à facturer, budget à 0 ; marge après engagé à côté de la marge à ce jour (Liste, fiche chantier) |
| Règlements | argent reçu non pointé signalé, situations validées dans « Marchés à facturer », « Payé » recalculé avec l'échéancier, intervention facturée validée, colonnes de prix des achats |
| Comptabilité (`comptabilite 1.1`, `db/1.26`) | opérations diverses de l'acompte encaissé (client au débit, 4191 HT et TVA collectée au crédit) et de la TVA due à l'encaissement des règlements pointés (`ReglesEncaissement`) ; seuls les règlements à partir de `encaissements_depuis` ; la banque reste à Sage |
| Achats et chantier | statut « Livrée en partie », total hors quantités soldées, marché de la demande repris sur la commande, consommation du stock sur le chantier, retour validé par le magasinier |
| CRM (`crm 1.2`) | actions sans responsable dans « Mes tâches » de l'auteur, rappel reporté, brouillon local, flèches dans les résultats, heure de fin (`not_fin`), « Mon agenda » (`/crm/agenda`) |
| Acompte prévu (`db/1.27`) | % ou montant HT saisi sur le devis, repris sur la commande, proposé à la première demande d'acompte du marché, imprimé ; `Acomptes.PrevuMarche`, `documents/acompte-prevu.js` |
| Pointage | liste de la saisie limitée aux salariés que l'utilisateur peut saisir (chef d'équipe : ses équipiers) ; écart au calendrier du salarié, absences validées déduites, dans la synthèse |

À savoir : une facture déjà exportée qui déduit une avance apparaît « modifiée » à l'export (part HT au lieu du TTC) ; un ancien reçu
d'acompte sans TVA est refusé (`ACOMPTE_SANS_TVA`), à annuler et refaire.

SQL à appliquer : `db/1.23` à `db/1.27`, `modules/crm/db/1.1` et `1.2`, `modules/comptabilite/db/1.1` ; rejouer `db/255`, `176`, `191` ; `db/300` et `db/121` rejoués une seule fois.
Une vue de liste modifiée par un utilisateur garde ses colonnes et ses totaux : la rétablir pour voir ces changements.

## « Validé » et « Envoyé » distincts (Q3, PR à part)

| Étape | Statut affiché | Code |
| --- | --- | --- |
| validation de la pièce | Validé | `APPROUVE` (état des listes `VALIDE`) |
| courriel parti, facture transmise à la plateforme, ou « Marquer envoyé » | Envoyé | `ENVOYE` |
| accord du client ou du fournisseur, ou pièce transformée | Accepté | `VALIDE` (état des listes `ACCEPTE`) |

- Règle `ENVOI_DISTINCT` (familles V, A, T, `db/1.28`), sans effet pour les pièces reçues, le stock et les ordres.
- L'impression ne marque pas « Envoyé » : imprimer n'est pas envoyer. Les devis se relancent seulement une fois « Envoyé ».
- Les pièces déjà validées gardent leur statut ; celles que le tiers avait validées s'affichent « Accepté ».
- Corrigé au passage : une pièce copiée ou créée depuis une autre reprenait les dates d'envoi et d'acceptation de sa source.
- Vue de liste personnelle filtrée sur l'état « Validé » : la refaire sur « Accepté ».
