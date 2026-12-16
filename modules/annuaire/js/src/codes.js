// Codes du module Annuaire, répliqués dans LogiBTP.Annuaire/Codes.cs (parité vérifiée par CodesTests.cs).

/** Codes d'erreur testés par l'interface. */
export const ERREUR_ANNUAIRE = Object.freeze({
  DOUBLON_SIRET: 'DOUBLON_SIRET',
  DOUBLON_NOM: 'DOUBLON_NOM',
  DOUBLON_CONTACT: 'DOUBLON_CONTACT',
});

/** Usages des coordonnées saisies à la création rapide d'un contact (rattachement au tiers). */
export const USAGE_CONTACT = Object.freeze({
  EMAIL: 'PRO',
  TELEPHONE: 'PRO',
});
