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

Non corrigés (TODO § B1227A) : M3 (écriture de l'acompte encaissé, avec l'expert-comptable), M10 (heure de fin et agenda), autres gênes.

SQL à appliquer : ceux de B1226B, plus `modules/crm/db/1.1_recherche_sans_accent.sql` ; `db/300` et `db/121` rejoués une seule fois.
Une vue de liste modifiée par un utilisateur garde ses colonnes et ses totaux : la rétablir pour voir ces changements.
