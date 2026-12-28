# Versions publiées

Procédure : [PUBLICATION.md](PUBLICATION.md). Images : `ghcr.io/nerenos/logibtp-api:<version>` et Docker Hub `nerenos/logibtp:<version>`.

## 1.1.0 (décembre 2026)
Installation neuve à jour et corrections issues des campagnes d'usage. Aucune étape manuelle : installation neuve par
l'installeur, mise à jour depuis la 1.0.0 par `mettre-a-jour-logibtp.sh` / `MettreAJour-LogiBTP.ps1`.
- Schéma : cœur 1.30, document 1.5, crm 1.2, fiche 1.2, bibliotheque, comptabilite, import, metre, pointage, reglement,
  rentabilite, sav et traitement 1.1 ; 47 scripts appliqués par la mise à jour d'une base en 1.0.0.
- Reprise de données d'une base MDE ou OptimBTP dans une base neuve (tiers, bibliothèque, documents, métrés, stock, suivi
  des chantiers), en tâche de fond avec suivi de l'avancement.
- Vente : styles de lignes, métrés de tranche et de document, acompte prévu, situations et retenue de garantie depuis le
  marché, avenants, « Validé » et « Envoyé » distincts.
- Achats et sous-traitance : consultation de plusieurs fournisseurs, réceptions partielles, solde d'une ligne ou d'une
  commande, retours et avoirs, contrôle de conformité du sous-traitant.
- Rentabilité : listes et détail revus, coût d'achat compté à la livraison, marchés sans commande.
- Stock, SAV, pointage et terrain : bon d'intervention avec temps et pièces, contrôles des sorties, congés et semaines validées.
- Droits : profils de métier (comptable, RH, conducteur), droit « montants de vente », demandes de validation.
- Facturation électronique : suivi des flux, relecture d'un flux en erreur, paramétrage.
- Agents IA (module MCP) : chiffrage de devis et préparation de commandes.
- Interface : accessibilité (audit complet), thème sombre, clavier, champs supplémentaires dans les listes.

## 1.0.0 (novembre 2026)
Première version publiée.
- Schéma : socle 1.0 de tous les modules, mineure `fiche 1.1` (champs supplémentaires des fiches) ; installation neuve
  par le manifeste `db/installation/scripts.txt`, mises à jour suivantes par mineures (versionnement du schéma par module).
- Contenu : devis, factures et documents BTP (métrés, bibliothèque, éditions), achats, sous-traitance, stock, exécution
  et terrain, planning, pointage, CRM, GED, règlements et relances, facturation électronique (réception, émission,
  e-reporting), rentabilité des chantiers, SAV, comptabilité (export Sage 100), module MCP (agents IA), personnalisation,
  droits et authentification, installeurs Windows et Debian (Docker).
- Base de données : PostgreSQL 17 (image officielle, projet Compose séparé).
