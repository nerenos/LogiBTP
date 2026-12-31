// Codes du cœur côté client, répliqués dans src/LogiBTP.Domaine/Codes.cs (parité vérifiée par CodesTests.cs).

import { STATUT_CDV } from '@logibtp/facture-electronique';

/** Types de fiches du cœur (clés de TYPES_FICHE, type d'élément de la GED, du CRM et du planning). */
export const TYPE_FICHE = Object.freeze({
  SALARIE: 'salarie',
  MATERIEL: 'materiel',
  ELEMENT: 'element',
  PERSONNE: 'personne',
  INDIVIDU: 'individu',
  PROJET: 'projet',
  AFFAIRE: 'affaire',
  CHANTIER: 'chantier',
  MARCHE: 'marche',
});

/** Types de documents connus du code (les autres types sont du paramétrage). */
export const TYPE_DOCUMENT = Object.freeze({
  V_DEVIS: 'V_DEVIS',
  V_COMMANDE: 'V_COMMANDE',
  V_RECEPTION: 'V_RECEPTION',
  V_RETOUR: 'V_RETOUR',
  V_SITUATION: 'V_SITUATION',
  V_PRODUCTION: 'V_PRODUCTION',
  V_FACTURE: 'V_FACTURE',
  V_FACTURE_AVT: 'V_FACTURE_AVT',
  V_REPRISE_AVT: 'V_REPRISE_AVT',
  V_AVOIR: 'V_AVOIR',
  V_DEMANDE_ACOMPTE: 'V_DEMANDE_ACOMPTE',
  V_RECU_ACOMPTE: 'V_RECU_ACOMPTE',
  V_FACTURE_ACOMPTE: 'V_FACTURE_ACOMPTE',
  A_DEVIS: 'A_DEVIS',
  A_COMMANDE: 'A_COMMANDE',
  A_RECEPTION: 'A_RECEPTION',
  A_RETOUR: 'A_RETOUR',
  A_FACTURE: 'A_FACTURE',
  A_FACTURE_AVT: 'A_FACTURE_AVT',
  A_AVOIR: 'A_AVOIR',
  T_AO: 'T_AO',
  T_COMMANDE: 'T_COMMANDE',
  T_FACTURE_AVT: 'T_FACTURE_AVT',
  T_AVOIR: 'T_AVOIR',
  E_OE: 'E_OE',
  E_BE: 'E_BE',
  E_BM: 'E_BM',
  E_OF: 'E_OF',
  E_PO: 'E_PO',
  E_DAP: 'E_DAP',
  E_SAV: 'E_SAV',
  E_OST: 'E_OST',
  E_DAC: 'E_DAC',
  E_ENT: 'E_ENT',
  S_ENTREE: 'S_ENTREE',
  S_SORTIE: 'S_SORTIE',
  S_TRANSFERT: 'S_TRANSFERT',
  S_RESERVATION: 'S_RESERVATION',
  S_DEMANDE: 'S_DEMANDE',
  S_INVENTAIRE: 'S_INVENTAIRE',
});

/** Demandes d'achat et d'approvisionnement : lignes d'article en unité de stock (T1231a, M2), comme les pièces de stock. */
export const TYPES_UNITE_STOCK = Object.freeze([TYPE_DOCUMENT.E_DAP, TYPE_DOCUMENT.E_DAC]);

/** Avoirs : montants affichés en négatif dans les listes, à imputer sur une facture (T1223d). */
export const TYPES_AVOIR = Object.freeze([TYPE_DOCUMENT.V_AVOIR, TYPE_DOCUMENT.A_AVOIR, TYPE_DOCUMENT.T_AVOIR]);

/** Documents d'une commande de marché créés depuis le marché, avec toutes ses commandes, jamais par transformation d'une seule. */
export const TYPES_DEPUIS_MARCHE = Object.freeze([TYPE_DOCUMENT.V_RECEPTION, TYPE_DOCUMENT.V_SITUATION, TYPE_DOCUMENT.V_FACTURE_AVT, TYPE_DOCUMENT.V_REPRISE_AVT]);

/** Pièces d'avancement : jamais créées vides, toujours depuis un marché choisi (T1223d, Q20). */
export const TYPES_AVANCEMENT_MARCHE = Object.freeze([TYPE_DOCUMENT.V_SITUATION, TYPE_DOCUMENT.V_PRODUCTION, TYPE_DOCUMENT.V_FACTURE_AVT, TYPE_DOCUMENT.V_REPRISE_AVT]);

/** Commandes qui reçoivent un accusé de réception (ARC). */
export const TYPES_ARC = Object.freeze([TYPE_DOCUMENT.A_COMMANDE, TYPE_DOCUMENT.T_COMMANDE]);
/** Factures reçues qui se contestent (TypesDocument.Litige). */
export const TYPES_LITIGE = Object.freeze([TYPE_DOCUMENT.A_FACTURE, TYPE_DOCUMENT.A_FACTURE_AVT, TYPE_DOCUMENT.T_FACTURE_AVT]);

/** Documents d'où l'on sous-traite (assistant « Sous-traiter »). */
export const TYPES_SOUS_TRAITABLES = Object.freeze([TYPE_DOCUMENT.V_COMMANDE, TYPE_DOCUMENT.V_DEVIS, TYPE_DOCUMENT.E_OST, TYPE_DOCUMENT.E_DAC]);

/** Types de postes de pied d'un marché (marche_poste). */
export const TYPE_POSTE_MARCHE = Object.freeze({
  PAIEMENT_DIRECT: 'PAIEMENT_DIRECT',
  PRORATA: 'PRORATA',
  REMISE: 'REMISE',
  AUTRE: 'AUTRE',
});

/** Types de prix d'un marché (révision et actualisation, CONCEPTION-REVISION-PRIX.md Q1). */
export const TYPE_PRIX = Object.freeze({
  FERME: 'FERME',
  ACTUALISABLE: 'ACTUALISABLE',
  REVISABLE: 'REVISABLE',
});

/** Arrondi du coefficient de révision. */
export const ARRONDI_REVISION = Object.freeze({
  PROCHE: 'PROCHE',
  SUPERIEUR: 'SUPERIEUR',
});

/** Types de ressources affectées (planning, affectations du matériel). */
export const TYPE_RESSOURCE = Object.freeze({
  SALARIE: 'SALARIE',
  INTERIM: 'INTERIM',
  SOUS_TRAITANT: 'SOUS_TRAITANT',
  MATERIEL: 'MATERIEL',
});

/** Modules facultatifs d'une société (module_societe) : app.moduleActif(code), propriété module des menus. */
export const MODULE_FACULTATIF = Object.freeze({
  CRM: 'crm',
  EXECUTION: 'execution',
  FACTURE_ELECTRONIQUE: 'facture_electronique',
  MCP: 'mcp',
  PLANNING: 'planning',
  POINTAGE: 'pointage',
  REGLEMENT: 'reglement',
  RELANCE: 'relance',
  RENTABILITE: 'rentabilite',
  SAV: 'sav',
  SOUS_TRAITANCE: 'sous_traitance',
  STOCK: 'stock',
});

/** Indicateurs de la synthèse d'une fiche lus par l'interface (SynthesesFiches.cs). */
export const INDICATEUR_FICHE = Object.freeze({
  POINTAGES_30J: 'pointages_30j',
});

/** Erreurs de l'avancement d'un marché (campagne T1223a, lot 6). */
export const ERREUR_AVANCEMENT = Object.freeze({
  NUMERO_SITUATION_PRIS: 'NUMERO_SITUATION_PRIS',
});

/** Étapes de transformation lues par le cœur (suivi des lignes d'une pièce, T1223a, lot 11). */
export const ETAPE_TRANSFORMATION = Object.freeze({
  RECEPTION: 'RECEPTION',
});

/** Types de notes du CRM utilisés par le cœur (campagne T1223a, lot 7, db/1.11). */
export const TYPE_NOTE = Object.freeze({
  VALIDATION: 'VALIDATION',
});

/** Lignes d'historique d'une note écrites par le cœur (campagne T1223c, lot 11). */
export const HISTORIQUE_NOTE = Object.freeze({
  SUPPRESSION: 'SUPPRESSION',
});

/** Refus de la validation au-delà de la limite de montant de l'utilisateur : la demande est déjà transmise (B1228A). */
export const ERREUR_VALIDATION = Object.freeze({
  MONTANT: 'MONTANT_VALIDATION',
});

/** Refus de la réception fournisseur (campagne T1223c, lot 6). */
export const ERREUR_RECEPTION = Object.freeze({
  DEPASSEE_MAGASINIER: 'RECEPTION_DEPASSEE_MAGASINIER',
});

/** Refus des pièces de stock du cœur à la validation (campagne T1223d, plan 4 lot 3). */
export const ERREUR_PIECE_STOCK = Object.freeze({
  NEGATIF: 'STK_NEGATIF',
  ARTICLE_NON_GERE: 'STK_ARTICLE_NON_GERE',
});

/** Avertissements de gestion du cœur à la validation d'une pièce (non bloquants). */
export const AVERTISSEMENT_GESTION = Object.freeze({
  TVA_NON_AUTOLIQUEE: 'TVA_NON_AUTOLIQUEE',
  CLIENT_CHANTIER: 'CLIENT_CHANTIER',
  RECEPTION_DEPASSEE: 'RECEPTION_DEPASSEE',
  COPIE_EN_BROUILLON: 'COPIE_EN_BROUILLON',
  SUITE_EN_BROUILLON: 'SUITE_EN_BROUILLON',
  SOUS_TRAITANT_NON_CONFORME: 'ST_NON_CONFORME',
  STOCK_DISPONIBLE: 'STK_DISPONIBLE',
  AVOIR_SANS_ORIGINE: 'AVOIR_SANS_ORIGINE',
  RETOUR_EN_COURS: 'RETOUR_EN_COURS',
  TIERS_SANS_COMPTE: 'TIERS_SANS_COMPTE',
  RECEPTION_NON_FACTUREE: 'RECEPTION_NON_FACTUREE',
});

/** Modèles d'édition connus du code (editions/modeles.js) ; FRAIS_ANNEXES (interne) n'est jamais le dernier imprimé du document. */
export const MODELE_EDITION = Object.freeze({
  FRAIS_ANNEXES: 'FRAIS_ANNEXES',
  FICHE_DOTATION: 'FICHE_DOTATION',
  // Lettres de relance (source « relance ») ; MISE_EN_DEMEURE : dernier niveau des factures.
  RELANCE_1: 'RELANCE_1',
  RELANCE_2: 'RELANCE_2',
  MISE_EN_DEMEURE: 'MISE_EN_DEMEURE',
});

/** Rôle d'un type de pièce dans le module Rentabilité (rentabilite_role_type, db/258). */
export const ROLE_RENTABILITE = Object.freeze({
  COMMANDE_VENTE: 'COMMANDE_VENTE',
  FACTURE_VENTE: 'FACTURE_VENTE',
  FACTURE_ACOMPTE: 'FACTURE_ACOMPTE',
  AVOIR_VENTE: 'AVOIR_VENTE',
  ORDRE_EXECUTION: 'ORDRE_EXECUTION',
  COMMANDE_ACHAT: 'COMMANDE_ACHAT',
  RECEPTION_ACHAT: 'RECEPTION_ACHAT',
  RETOUR_ACHAT: 'RETOUR_ACHAT',
  FACTURE_ACHAT: 'FACTURE_ACHAT',
  AVOIR_ACHAT: 'AVOIR_ACHAT',
  COMMANDE_ST: 'COMMANDE_ST',
  FACTURE_ST: 'FACTURE_ST',
  AVOIR_ST: 'AVOIR_ST',
  RESERVATION_STOCK: 'RESERVATION_STOCK',
  MOUVEMENT_STOCK: 'MOUVEMENT_STOCK',
  RECU_ACOMPTE: 'RECU_ACOMPTE',
  PRODUCTION: 'PRODUCTION',
});

/** Type d'élément du cœur rattaché à un flux de facturation électronique (fe_flux.ffl_type_element) : pièce (ent_id). */
export const TYPE_ELEMENT_FE = Object.freeze({
  DOCUMENT: 'DOCUMENT',
  /** Ligne de la liste « Factures reçues à traiter » sans pièce (db/296) : flux reçu, ouvert dans la page du module. */
  FLUX: 'fe_flux',
  /** Période d'e-reporting (ereporting_periode, db/304, lot 28) : chronologie des envois du flux 10. */
  PERIODE_EREPORTING: 'EREPORTING',
});

/** Avertissement d'émission lié à l'annuaire des plateformes (lot 20). */
export const AVERTISSEMENT_ANNUAIRE_FE = Object.freeze({
  HORS_ANNUAIRE: 'HORS_ANNUAIRE',
  NON_VERIFIE: 'NON_VERIFIE',
});

/** Plateforme de réception inscrite sur la fiche d'un tiers depuis l'annuaire (lot 20). */
export const PLATEFORME_ANNUAIRE_FE = Object.freeze({
  PA: 'PA',
  PPF: 'PPF',
});

/** Nature d'une pièce émise en facture électronique (lot 21, Q8) : lettre du cadre BT-23 (biens, services, mixte). */
export const NATURE_FE = Object.freeze({
  BIENS: 'B',
  SERVICES: 'S',
  MIXTE: 'M',
});

/**
 * Situation de la pièce émise qui fixe le chiffre du cadre BT-23 (lot 21) : dépôt simple (1), déjà payée (2), définitive
 * après acompte (4), émise comme sous-traitant (5) ou cotraitant (6).
 */
export const SITUATION_CADRE_FE = Object.freeze({
  DEPOT: 'DEPOT',
  DEJA_PAYEE: 'DEJA_PAYEE',
  DEFINITIVE_APRES_ACOMPTE: 'DEFINITIVE_APRES_ACOMPTE',
  SOUS_TRAITANT: 'SOUS_TRAITANT',
  COTRAITANT: 'COTRAITANT',
});

/**
 * Écarts de l'émission d'une pièce de vente en facture électronique (lot 22, Btp/EmissionFactureBtp.cs), en plus de la
 * complétude du module : données de LogiBTP manquantes ou provisoires (bandeau de la pièce dans l'éditeur).
 */
export const ECART_EMISSION_FE = Object.freeze({
  NUMERO_PROVISOIRE: 'NUMERO_PROVISOIRE',
  SOCIETE_ABSENTE: 'SOCIETE_ABSENTE',
  TIERS_ABSENT: 'TIERS_ABSENT',
  ADRESSE_ABSENTE: 'ADRESSE_ABSENTE',
  TVA_ABSENTE: 'TVA_ABSENTE',
  IBAN_ABSENT: 'IBAN_ABSENT',
  PAIEMENT_ABSENT: 'PAIEMENT_ABSENT',
  ACOMPTE_ABSENT: 'ACOMPTE_ABSENT',
  ORIGINE_ABSENTE: 'ORIGINE_ABSENTE',
  ENGAGEMENT_ABSENT: 'ENGAGEMENT_ABSENT',
  CODE_SERVICE_ABSENT: 'CODE_SERVICE_ABSENT',
  SIRET_ABSENT: 'SIRET_ABSENT',
  RECAPITULATIF_ABSENT: 'RECAPITULATIF_ABSENT',
  CONTROLE_IMPOSSIBLE: 'CONTROLE_IMPOSSIBLE',
});

/**
 * État de l'émission d'une pièce de vente en facture électronique (lot 24, document_fe_emission.dfe_etat, db/300) : à
 * émettre (tâche de fond), envoyer plus tard ou émission manuelle (bouton « Émettre »), émise (flux en file), échec de
 * la production, hors flux 2 (tiers particulier, international ou absent de l'annuaire : envoi habituel).
 */
export const ETAT_EMISSION_FE = Object.freeze({
  A_EMETTRE: 'A_EMETTRE',
  DIFFEREE: 'DIFFEREE',
  EMISE: 'EMISE',
  ECHEC: 'ECHEC',
  HORS_FLUX: 'HORS_FLUX',
});

/** Motif d'une pièce hors flux 2 ou d'un échec de l'émission (document_fe_emission.dfe_motif, lot 24). */
export const MOTIF_EMISSION_FE = Object.freeze({
  B2C: 'B2C',
  INTERNATIONAL: 'INTERNATIONAL',
  HORS_ANNUAIRE: 'HORS_ANNUAIRE',
  INCOMPLETE: 'INCOMPLETE',
  PRODUCTION: 'PRODUCTION',
  AVOIR_INTERNE: 'AVOIR_INTERNE',
  SANS_OBJET: 'SANS_OBJET',
});

/**
 * Transmission de l'avoir interne d'annulation d'une facture émise rejetée (213) ou refusée (210), choisie par
 * l'utilisateur (lot 25, Q14) : déposé pour archivage seul (note BAR ARCHIVEONLY), ou non déposé.
 */
export const TRANSMISSION_AVOIR_INTERNE_FE = Object.freeze({
  ARCHIVAGE_SEUL: 'ARCHIVAGE_SEUL',
  AUCUNE: 'AUCUNE',
});

/**
 * Pastille « Facture électronique » d'une pièce (colonne statut_fe de v_liste_documents, page document) hors statuts du
 * cycle de vie (STATUT_CDV du module) : flux en file ou déposé sans statut, flux en erreur ou échec de l'émission.
 */
export const PASTILLE_EMISSION_FE = Object.freeze({
  A_EMETTRE: 'A_EMETTRE',
  DIFFEREE: 'DIFFEREE',
  EN_FILE: 'EN_FILE',
  ERREUR: 'ERREUR',
  HORS_FLUX: 'HORS_FLUX',
});

/**
 * Pastilles de la colonne « Facture électronique » des listes de factures (vues-liste.js, db/121) : états de l'émission
 * puis statuts du cycle de vie (codes STATUT_CDV du module) ; libellés gardés en base avec la vue.
 */
export const PASTILLES_EMISSION_FE_LISTE = Object.freeze([
  { valeur: PASTILLE_EMISSION_FE.A_EMETTRE, libelle: 'À émettre', teinte: 'info' },
  { valeur: PASTILLE_EMISSION_FE.DIFFEREE, libelle: 'Envoi différé', teinte: 'neutre' },
  { valeur: PASTILLE_EMISSION_FE.EN_FILE, libelle: 'En cours d\'envoi', teinte: 'envoye' },
  { valeur: PASTILLE_EMISSION_FE.ERREUR, libelle: 'En erreur', teinte: 'erreur' },
  { valeur: PASTILLE_EMISSION_FE.HORS_FLUX, libelle: 'Envoi habituel', teinte: 'neutre' },
  { valeur: STATUT_CDV.DEPOSEE, libelle: 'Déposée', teinte: 'envoye' },
  { valeur: STATUT_CDV.EMISE, libelle: 'Émise', teinte: 'envoye' },
  { valeur: STATUT_CDV.RECUE, libelle: 'Reçue', teinte: 'envoye' },
  { valeur: STATUT_CDV.MISE_A_DISPOSITION, libelle: 'Mise à disposition', teinte: 'envoye' },
  { valeur: STATUT_CDV.PRISE_EN_CHARGE, libelle: 'Prise en charge', teinte: 'info' },
  { valeur: STATUT_CDV.APPROUVEE, libelle: 'Approuvée', teinte: 'succes' },
  { valeur: STATUT_CDV.APPROUVEE_PARTIELLEMENT, libelle: 'Approuvée partiellement', teinte: 'attention' },
  { valeur: STATUT_CDV.EN_LITIGE, libelle: 'En litige', teinte: 'attention' },
  { valeur: STATUT_CDV.SUSPENDUE, libelle: 'Suspendue', teinte: 'attention' },
  { valeur: STATUT_CDV.COMPLETEE, libelle: 'Complétée', teinte: 'info' },
  { valeur: STATUT_CDV.REFUSEE, libelle: 'Refusée', teinte: 'erreur' },
  { valeur: STATUT_CDV.PAIEMENT_TRANSMIS, libelle: 'Paiement transmis', teinte: 'succes' },
  { valeur: STATUT_CDV.ENCAISSEE, libelle: 'Encaissée', teinte: 'termine' },
  { valeur: STATUT_CDV.REJETEE, libelle: 'Rejetée', teinte: 'erreur' },
  { valeur: STATUT_CDV.VISEE, libelle: 'Visée', teinte: 'info' },
  { valeur: STATUT_CDV.ANNULEE, libelle: 'Annulée', teinte: 'barre' },
  { valeur: STATUT_CDV.ERREUR_ROUTAGE, libelle: 'Erreur de routage', teinte: 'erreur' },
  { valeur: STATUT_CDV.IRRECEVABLE, libelle: 'Irrecevable', teinte: 'erreur' },
]);

/** Erreurs de l'émission d'une pièce (validation refusée, bouton « Émettre »), lot 24. */
/**
 * Encaissement déclaré d'une facture émise (document_fe_encaissement, db/302, lot 26) : statut Encaissée (212) envoyé à
 * la plateforme, ou écarté par l'utilisateur depuis la liste à valider (rien d'envoyé).
 */
export const ETAT_ENCAISSEMENT_FE = Object.freeze({
  ENVOYE: 'ENVOYE',
  ECARTE: 'ECARTE',
});

/** Nature d'une période d'e-reporting (db/304, lot 28) : transactions (10.1, 10.3) ou paiements (10.2, 10.4). */
export const NATURE_PERIODE_EREPORTING = Object.freeze({
  TRANSACTIONS: 'TRANSACTIONS',
  PAIEMENTS: 'PAIEMENTS',
});

/** État affiché d'une période d'e-reporting (lot 28) : préparée, envoyée, acceptée (accusés Ok), rejetée (un envoi en erreur). */
export const ETAT_PERIODE_EREPORTING = Object.freeze({
  PREPAREE: 'PREPAREE',
  ENVOYEE: 'ENVOYEE',
  ACCEPTEE: 'ACCEPTEE',
  REJETEE: 'REJETEE',
});

/** Ventes retenues par l'e-reporting (lot 28) : particulier ou non-assujetti, international. */
export const CIBLE_EREPORTING = Object.freeze({
  B2C: 'B2C',
  INTERNATIONAL: 'INTERNATIONAL',
});

/** Types de cible d'une proposition d'agent (module MCP) ↔ CiblesProposition (C#) : pièce, ou fiche par le préfixe suivi de son type. */
export const CIBLE_PROPOSITION = Object.freeze({
  DOCUMENT: 'document',
  PREFIXE_FICHE: 'fiche/',
});

/** Erreurs des outils d'écriture des devis pour les agents IA (module MCP, lot 7 : Btp/McpDocumentsBtp.cs). */
export const ERREUR_MCP_BTP = Object.freeze({
  TYPE_NON_PERMIS: 'MCP_TYPE_NON_PERMIS',
  OPERATION: 'MCP_OPERATION_INVALIDE',
  LIGNE: 'MCP_LIGNE_INVALIDE',
  ELEMENT: 'MCP_ELEMENT_NON_PERMIS',
  VERROU: 'MCP_VERROU',
  VERSION: 'MCP_VERSION',
  ENTETE_MODIFIEE: 'MCP_ENTETE_MODIFIEE',
  MODELE: 'MCP_MODELE_DOCUMENT',
  SOURCE: 'MCP_SOURCE_OU_MODELE',
  FILTRE_VIDE: 'MCP_FILTRE_VIDE',
  CRITERE_INCONNU: 'MCP_CRITERE_INCONNU',
  AUCUNE_LIGNE: 'MCP_AUCUNE_LIGNE',
  DEJA_VALIDE: 'MCP_DEJA_VALIDE',
  DESTINATAIRE: 'MCP_DESTINATAIRE',
  VENTILATION_VIDE: 'MCP_VENTILATION_VIDE',
  TVA_INCONNUE: 'MCP_TVA_INCONNUE',
  TVA_AMBIGUE: 'MCP_TVA_AMBIGUE',
  UNITE_INCONNUE: 'MCP_UNITE_INCONNUE',
  NATURE_INCONNUE: 'MCP_NATURE_INCONNUE',
  PV_ABSENT: 'MCP_PV_ABSENT',
  FACTURATION_REFUSEE: 'MCP_FACTURATION_REFUSEE',
  COUTS_REFUSES: 'MCP_COUTS_REFUSES',
  SUPPRESSION_AGENT: 'MCP_SUPPRESSION_AGENT',
  ENTETE_INVALIDE: 'MCP_ENTETE_INVALIDE',
  ARTICLE_EXISTANT: 'MCP_ARTICLE_EXISTANT',
  ARTICLE_PROCHE: 'MCP_ARTICLE_PROCHE',
  OPTION_NON_TRAITEE: 'MCP_OPTION_NON_TRAITEE',
  METRE_INVALIDE: 'MCP_METRE_INVALIDE',
  METRE_ABSENT: 'MCP_METRE_ABSENT',
  SOURCE_NON_VALIDEE: 'MCP_SOURCE_NON_VALIDEE',
  AVANCEMENT_INVALIDE: 'MCP_AVANCEMENT_INVALIDE',
});

/** Motif d'une ligne retenue ou écartée par le filtre d'un ordre d'exécution (outil MCP preparer_ordre_execution, lot 9). */
export const MOTIF_LIGNE_ORDRE = Object.freeze({
  SERVICE: 'SERVICE',
  FAMILLE: 'FAMILLE',
  CHAPITRE: 'CHAPITRE',
  ETIQUETTE: 'ETIQUETTE',
  SANS_RESTE: 'SANS_RESTE',
  HORS_CHAPITRE: 'HORS_CHAPITRE',
  AUTRE_ETIQUETTE: 'AUTRE_ETIQUETTE',
  AUTRE_SERVICE: 'AUTRE_SERVICE',
  SANS_SERVICE: 'SANS_SERVICE',
  AUTRE_FAMILLE: 'AUTRE_FAMILLE',
});

/** Erreurs de l'e-reporting (lot 28). */
export const ERREUR_EREPORTING = Object.freeze({
  PARAMETRES: 'EREPORTING_PARAMETRES',
  PERIODE_EN_COURS: 'EREPORTING_PERIODE_EN_COURS',
  DEJA_ENVOYEE: 'EREPORTING_DEJA_ENVOYEE',
  ETAT: 'EREPORTING_ETAT',
  ECARTS: 'EREPORTING_ECARTS',
  VIDE: 'EREPORTING_VIDE',
});

export const ERREUR_EMISSION_FE = Object.freeze({
  INCOMPLETE: 'FE_INCOMPLETE',
  DEJA_EMISE: 'FE_DEJA_EMISE',
  NON_EMETTABLE: 'FE_NON_EMETTABLE',
  ANNULATION_IMPOSSIBLE: 'FE_ANNULATION_IMPOSSIBLE',
  ENGAGEMENT: 'FE_ENGAGEMENT',
});

/** Signaux de notification de la facturation électronique (db/295, types du module « facture_electronique »). */
export const SIGNAL_FE = Object.freeze({
  RECUE: 'RECUE',
  REJET: 'REJET',
  REFUS: 'REFUS',
  LITIGE: 'LITIGE',
  ERREUR_FILE: 'ERREUR_FILE',
  // Demande de paiement direct (statut 224) reçue d'un sous-traitant (lot 15, db/297).
  PAIEMENT_DIRECT: 'PAIEMENT_DIRECT',
});

/** Nœud de droits des prix de vente, coefficients et totaux de vente (MontantsVente.Noeud côté serveur). */
export const NOEUD_MONTANTS_VENTE = 'montants_vente';

/** Écrans faits de montants de vente : refusés sans ce droit, même au profil qui a leur propre droit. */
export const NOEUDS_MONTANTS_VENTE = Object.freeze(['relances', 'rentabilite']);

/** Sens d'un marché (marche.mar_sens) : vente au client ou sous-traitance. */
export const SENS_MARCHE = Object.freeze({
  VENTE: 'V',
  SOUS_TRAITANCE: 'ST',
});

/** Garantie de paiement d'un marché de sous-traitance (marche.mar_garantie) qui ouvre une demande de paiement (module Sous-traitance, 092b). */
export const GARANTIE_MARCHE = Object.freeze({
  PAIEMENT_DIRECT: 'PAIEMENT_DIRECT',
  DELEGATION: 'DELEGATION',
});

/** Rôle d'un type de pièce dans le module Relances (type_document.tyd_role_relance, db/283) ; sans rôle : jamais relancé. */
export const ROLE_RELANCE = Object.freeze({
  DEVIS: 'DEVIS',
  FACTURE: 'FACTURE',
});

/** Sujets publiés entre les fenêtres de l'application (app.publier / app.abonner). */
export const SUJET_FENETRE = Object.freeze({
  CRM: 'crm',
  ENREGISTRE: 'enregistre',
  SESSION: 'session',
  MAIL: 'mail',
  NOTIFICATIONS: 'notifications',
  COMPTEUR_NOTIFICATIONS: 'compteur-notifications',
  OAUTH: 'oauth',
  THEMES: 'themes',
  HORS_LIGNE_ENVOYE: 'hors-ligne-envoye',
  PLANNING_ALLER: 'planning-aller',
  PLANNING_PANNEAU: 'planning-panneau',
  PLANNING_SELECTION: 'planning-selection',
});

/** Erreurs de l'installation testées par l'interface (Codes.cs : ErreursInstallation). */
export const ERREUR_INSTALLATION = Object.freeze({
  BASE_A_METTRE_A_JOUR: 'BASE_A_METTRE_A_JOUR',
});

/** Adresse de la fiche d'un élément. */
export const urlFiche = (type, id) => `/fiche/${type}/${id}`;

/** Adresse d'un document. */
export const urlDocument = (id) => `/document/${id}`;

/** Adresse d'une proposition d'agent (module MCP, lot 10 ; AdressesApp.UrlProposition). */
export const urlProposition = (id) => `/agents/propositions/${id}`;

/** Page de consentement OAuth d'un client distant (module MCP, lot 12 ; AdressesApp.UrlAutorisationAgent). */
export const URL_AUTORISATION_AGENT = '/agents/autoriser';

/** Préférences de l'application dans le localStorage (recopiée dans public/demarrage-theme.js). */
export const CLE_PREFERENCES_NAVIGATION = 'logibtp.navigation';

/** États d'une réserve suivie d'une réception de pose (Codes.cs : EtatsReserve ; plan terrain-suites, lot 14, db/290). */
export const ETAT_RESERVE = Object.freeze({ OUVERTE: 'OUVERTE', LEVEE: 'LEVEE' });

/** Erreurs du terrain testées par l'interface (Codes.cs : ErreursTerrain) ; ORDRE_INCONNU : plan terrain-suites, lot 10. */
export const ERREUR_TERRAIN = Object.freeze({ ORDRE_INCONNU: 'ORDRE_INCONNU' });

/** États affichés d'un document dans les listes, calculés par v_liste_documents (db/253, Q3 : jamais de statut posé). */
export const ETAT_LISTE_DOCUMENT = Object.freeze({ EXPIRE: 'EXPIRE', REFUSE: 'REFUSE', AVOIR_ANNULATION: 'AVOIR_ANNULATION', PAYE_RETENUE: 'PAYE_RETENUE', LIVREE_PARTIEL: 'LIVREE_PARTIEL' });

/**
 * Erreurs de validation d'un document qui désignent un champ hors des lignes (I2) : émises par le module Document
 * (TIERS_OBLIGATOIRE, DATE_*, PROPRIETE_OBLIGATOIRE, CONDITION_PAIEMENT) et par le cœur (SpecialisationBtp).
 */
export const ERREUR_DOCUMENT = Object.freeze({
  TIERS_OBLIGATOIRE: 'TIERS_OBLIGATOIRE', ADRESSE_LIVRAISON: 'ADRESSE_LIVRAISON', MARCHE_OBLIGATOIRE: 'MARCHE_OBLIGATOIRE',
  EXE_CHANTIER: 'EXE_CHANTIER', EXE_CHANTIER_UNIQUE: 'EXE_CHANTIER_UNIQUE', DATE_FUTURE: 'DATE_FUTURE', DATE_ANTERIEURE: 'DATE_ANTERIEURE',
  PROPRIETE_OBLIGATOIRE: 'PROPRIETE_OBLIGATOIRE', CONDITION_PAIEMENT: 'CONDITION_PAIEMENT',
});

/**
 * Champ en cause de chaque erreur de ERREUR_DOCUMENT : onglet de la page document, élément (sélecteur dans la vue de
 * l'onglet) encadré et clé du libellé (`document_btp.page.champs_erreur.<cle>`).
 */
export const CHAMPS_ERREUR_DOCUMENT = Object.freeze({
  [ERREUR_DOCUMENT.TIERS_OBLIGATOIRE]: { onglet: 'entete', selecteur: '.annuaire-document', cle: 'tiers' },
  [ERREUR_DOCUMENT.ADRESSE_LIVRAISON]: { onglet: 'entete', selecteur: '[data-adresse]', cle: 'adresse' },
  [ERREUR_DOCUMENT.MARCHE_OBLIGATOIRE]: { onglet: 'entete', selecteur: '.rattachement-document', cle: 'rattachement' },
  [ERREUR_DOCUMENT.EXE_CHANTIER]: { onglet: 'entete', selecteur: '.rattachement-document', cle: 'rattachement' },
  [ERREUR_DOCUMENT.EXE_CHANTIER_UNIQUE]: { onglet: 'entete', selecteur: '.rattachement-document', cle: 'rattachement' },
  [ERREUR_DOCUMENT.DATE_FUTURE]: { onglet: 'entete', selecteur: '[data-champ="ent_date"]', cle: 'date' },
  [ERREUR_DOCUMENT.DATE_ANTERIEURE]: { onglet: 'entete', selecteur: '[data-champ="ent_date"]', cle: 'date' },
  [ERREUR_DOCUMENT.PROPRIETE_OBLIGATOIRE]: { onglet: 'entete', selecteur: '[data-prop]', cle: 'propriete' },
  [ERREUR_DOCUMENT.CONDITION_PAIEMENT]: { onglet: 'reglements', selecteur: '.reglement-document', cle: 'reglement' },
});

/** Statuts du cycle des documents propres au cœur (db/179) ↔ StatutsDocumentBtp ; ceux du module : STATUT_DOCUMENT. */
export const STATUT_DOCUMENT_BTP = Object.freeze({
  FACTURATION: 'FACTURATION',
  FACTURE: 'FACTURE',
});

/** Pastilles de la colonne État des documents (format `pastille` du module Liste) : code → libellé et teinte (L2). */
export const PASTILLES_ETAT_DOCUMENT = Object.freeze([
  { valeur: 'BROUILLON', libelle: 'Brouillon', teinte: 'neutre' },
  { valeur: 'APPROUVE', libelle: 'Approuvé', teinte: 'info' },
  { valeur: 'VALIDE', libelle: 'Validé', teinte: 'info' },
  { valeur: 'ENVOYE', libelle: 'Envoyé', teinte: 'envoye' },
  { valeur: 'ACCEPTE', libelle: 'Accepté', teinte: 'succes' },
  { valeur: STATUT_DOCUMENT_BTP.FACTURATION, libelle: 'En facturation', teinte: 'termine' },
  { valeur: STATUT_DOCUMENT_BTP.FACTURE, libelle: 'Facturé', teinte: 'termine' },
  { valeur: ETAT_LISTE_DOCUMENT.LIVREE_PARTIEL, libelle: 'Livrée en partie', teinte: 'attention' },
  { valeur: 'SOLDE', libelle: 'Soldé', teinte: 'termine' },
  { valeur: 'PAYE_PARTIEL', libelle: 'Payé partiellement', teinte: 'succes' },
  { valeur: 'PAYE', libelle: 'Payé', teinte: 'succes' },
  { valeur: ETAT_LISTE_DOCUMENT.PAYE_RETENUE, libelle: 'Payé, retenue due', teinte: 'succes' },
  { valeur: ETAT_LISTE_DOCUMENT.EXPIRE, libelle: 'Expiré', teinte: 'attention' },
  { valeur: ETAT_LISTE_DOCUMENT.REFUSE, libelle: 'Refusé', teinte: 'erreur' },
  { valeur: 'NON_RETENU', libelle: 'Non retenu', teinte: 'erreur' },
  { valeur: 'ANNULE', libelle: 'Annulé', teinte: 'barre' },
  { valeur: ETAT_LISTE_DOCUMENT.AVOIR_ANNULATION, libelle: "Avoir d'annulation", teinte: 'termine' },
  { valeur: 'REMPLACE', libelle: 'Remplacé', teinte: 'barre' },
].map(Object.freeze));

/** Statuts d'un marché (marche.mar_statut, db/160). */
export const STATUT_MARCHE = Object.freeze({ EN_COURS: 'EN_COURS', SOLDE: 'SOLDE', RESILIE: 'RESILIE' });

/** Pastilles des statuts de la structure (projet, affaire, chantier, marché ; contraintes de db/160). */
export const PASTILLES_STATUT_STRUCTURE = Object.freeze({
  projet: [
    { valeur: 'EN_COURS', libelle: 'En cours', teinte: 'info' }, { valeur: 'REMIS', libelle: 'Offre remise', teinte: 'envoye' },
    { valeur: 'OBTENU', libelle: 'Obtenu', teinte: 'succes' }, { valeur: 'PERDU', libelle: 'Perdu', teinte: 'erreur' },
    { valeur: 'ABANDONNE', libelle: 'Abandonné', teinte: 'barre' },
  ],
  affaire: [{ valeur: 'OUVERTE', libelle: 'Ouverte', teinte: 'info' }, { valeur: 'CLOSE', libelle: 'Close', teinte: 'termine' }],
  chantier: [
    { valeur: 'OUVERT', libelle: 'Ouvert', teinte: 'info' }, { valeur: 'TERMINE', libelle: 'Terminé', teinte: 'succes' },
    { valeur: 'CLOS', libelle: 'Clos', teinte: 'termine' },
  ],
  marche: [
    { valeur: 'EN_COURS', libelle: 'En cours', teinte: 'info' }, { valeur: 'SOLDE', libelle: 'Soldé', teinte: 'termine' },
    { valeur: 'RESILIE', libelle: 'Résilié', teinte: 'erreur' },
  ],
});

/** Étapes d'un ordre connues de l'application (catalogue des états, module Exécution). */
export const ETAPE_ORDRE = Object.freeze({
  POSE: 'POSE',
  RECEPTION: 'RECEPTION',
});
