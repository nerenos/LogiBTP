// Codes du module Document, répliqués dans LogiBTP.Documents/Domaine/Codes.cs (parité vérifiée par CodesTests.cs).

/** Familles de documents : ventes, achats, stock, exécution, sous-traitance (achats de sous-traitance). */
export const FAMILLE_DOCUMENT = Object.freeze({
  VENTE: 'V',
  ACHAT: 'A',
  STOCK: 'S',
  EXECUTION: 'E',
  SOUS_TRAITANCE: 'T',
});

/**
 * Avancement d'un type de document (tyd_avancement) : S situation de travaux (cumul facturable), F facture d'avancement
 * (période), R reprise d'avancement, D situation de production (avancement réel, cumul, ni facturé ni comptable).
 */
export const TYPE_AVANCEMENT = Object.freeze({
  SITUATION: 'S',
  FACTURE: 'F',
  REPRISE: 'R',
  PRODUCTION: 'D',
});

/**
 * Nature d'un avoir (ent_nature_avoir) : ANNULATION, annulation d'une pièce par un avoir qui la reprend entièrement
 * (avancement compris : il garde les précédents de la pièce annulée) ; AVANCEMENT, facture d'avancement de période négative.
 */
export const NATURE_AVOIR = Object.freeze({
  ANNULATION: 'ANNULATION',
  AVANCEMENT: 'AVANCEMENT',
});

/** Avertissements de gestion du serveur lus par l'interface (renvoyés aussi à l'enregistrement). */
export const AVERTISSEMENT_DOCUMENT = Object.freeze({
  QUANTITE_DEPASSEE: 'QUANTITE_DEPASSEE',
});

/** Modes de calcul d'un pied (lig_pied_mode) : M montant, P pourcentage de la base, C pourcentage du cumul. */
export const MODE_PIED = Object.freeze({
  MONTANT: 'M',
  POURCENTAGE: 'P',
  CUMUL: 'C',
});

/** Statuts de documents connus du code (les autres statuts d'un type sont du paramétrage). */
export const STATUT_DOCUMENT = Object.freeze({
  BROUILLON: 'BROUILLON',
  VALIDE: 'VALIDE',
  APPROUVE: 'APPROUVE',
  ENVOYE: 'ENVOYE',
  ACCEPTE: 'ACCEPTE',
  NON_RETENU: 'NON_RETENU',
  SOLDE: 'SOLDE',
  ANNULE: 'ANNULE',
  REMPLACE: 'REMPLACE',
});

/** Statuts d'une pièce qui n'est plus en vigueur (annulée ou remplacée par un indice). */
export const STATUTS_HORS_VIGUEUR = Object.freeze([STATUT_DOCUMENT.ANNULE, STATUT_DOCUMENT.REMPLACE]);

/** Nœud des droits d'un type de document (module Droits) : documents/{famille}/{code}. */
export const noeudDroitsDocument = (famille, code) => `documents/${famille}/${code}`;

/**
 * Classe de style d'une ligne (styles des lignes : table style_ligne, ent_styles_lignes) : tranche de niveau 1 à 5
 * (au-delà, TRANCHE_5), section, ouvrage, sous-ouvrage (ouvrage sous un ouvrage), élément, composante (élément sous un
 * ouvrage), texte, sous-total.
 */
export const CLASSE_STYLE_LIGNE = Object.freeze({
  TRANCHE_1: 'TRANCHE_1',
  TRANCHE_2: 'TRANCHE_2',
  TRANCHE_3: 'TRANCHE_3',
  TRANCHE_4: 'TRANCHE_4',
  TRANCHE_5: 'TRANCHE_5',
  SECTION: 'SECTION',
  OUVRAGE: 'OUVRAGE',
  SOUS_OUVRAGE: 'SOUS_OUVRAGE',
  ELEMENT: 'ELEMENT',
  COMPOSANTE: 'COMPOSANTE',
  TEXTE: 'TEXTE',
  SOUS_TOTAL: 'SOUS_TOTAL',
});

/** Taille du texte d'un style de ligne. */
export const TAILLE_STYLE_LIGNE = Object.freeze({
  PETITE: 'PETITE',
  NORMALE: 'NORMALE',
  GRANDE: 'GRANDE',
});

/** Types d'une zone supplémentaire d'entête, en colonne x_ de `document` (registre document_zone_entete). */
export const TYPE_ZONE_ENTETE = Object.freeze({
  TEXTE: 'texte',
  NOMBRE: 'nombre',
  MONTANT: 'montant',
  DATE: 'date',
  CASE_A_COCHER: 'booleen',
  LISTE: 'liste',
});

/** Portée d'une zone d'entête : tous les documents, une famille, un type de document. */
export const PORTEE_ZONE_ENTETE = Object.freeze({
  GLOBAL: 'GLOBAL',
  FAMILLE: 'FAMILLE',
  TYPE: 'TYPE',
});

/** Erreurs de l'administration des zones d'entête (code des erreurs de champ d'une réponse 422 VALIDATION). */
export const ERREUR_ZONE_ENTETE = Object.freeze({
  NOM_INVALIDE: 'ZONE_NOM_INVALIDE',
  TYPE_INVALIDE: 'ZONE_TYPE_INVALIDE',
  LIBELLE_OBLIGATOIRE: 'ZONE_LIBELLE_OBLIGATOIRE',
  VALEURS: 'ZONE_VALEURS',
  PORTEE_INVALIDE: 'ZONE_PORTEE_INVALIDE',
  EXISTE: 'ZONE_EXISTE',
  INCONNUE: 'ZONE_INCONNUE',
  TABLE_ABSENTE: 'ZONE_TABLE_ABSENTE',
  OBLIGATOIRE: 'ZONE_OBLIGATOIRE',
  VALEUR_INVALIDE: 'ZONE_VALEUR_INVALIDE',
});

/** Base d'une échéance de condition de paiement ↔ `BasesEcheance` (C#). */
export const BASE_ECHEANCE = Object.freeze({
  NET: 'NET',
  FIN_MOIS: 'FIN_MOIS',
  JOUR: 'JOUR',
  FIN_MOIS_JOUR: 'FIN_MOIS_JOUR',
  COMMANDE: 'COMMANDE',
  RECEPTION: 'RECEPTION',
});

/** Part de la condition que porte une pièce ↔ `PartsEcheancier` (C#) : l'acompte à la commande, ou le reste une fois l'acompte déduit. */
export const PART_ECHEANCIER = Object.freeze({
  COMMANDE: 'COMMANDE',
  SOLDE: 'SOLDE',
});

/** Traitements longs du module Document ↔ `TraitementsDocument` (C#). */
export const TRAITEMENT_DOCUMENT = Object.freeze({
  TRANSFORMATION_MULTIPLE: 'documents.plusieurs',
});
