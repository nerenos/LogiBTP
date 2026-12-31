// Codes du module Règlements, répliqués dans Codes.cs (parité vérifiée par CodesTests).

/** Modes de règlement posés par le module (hors liste paramétrable des modes de règlement). */
export const MODE_REGLEMENT_SYSTEME = Object.freeze({
  IMPUTATION: 'IMPUTATION',
});

/** Refus d'un pointage ou d'un règlement reconnus par l'interface. */
export const ERREUR_REGLEMENT = Object.freeze({
  RETENUE_NON_EXIGIBLE: 'RETENUE_NON_EXIGIBLE',
  PAIEMENT_BLOQUE: 'PAIEMENT_BLOQUE',
  FACTURE_EN_LITIGE: 'FACTURE_EN_LITIGE',
});

/** Origine d'un pointage d'échéance : règlement, caution, imputation d'un avoir sur une autre pièce. */
export const SOURCE_POINTAGE = Object.freeze({
  REGLEMENT: 'REGLEMENT',
  CAUTION: 'CAUTION',
  IMPUTATION: 'IMPUTATION',
});
