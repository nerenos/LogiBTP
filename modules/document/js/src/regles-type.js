// Règles des documents résolues pour un type (CONCEPTION-REGLES-DOCUMENTS.md, § 6.1) : la définition du type
// (GET /types-document/{code}/definition) porte `regles` : code → valeur (type, sinon famille, sinon global, sinon
// défaut du catalogue). Valeur absente : `defaut`.

import { texte, pairesParCode } from '@logibtp/socle/dictionnaire';
import { FAMILLE_DOCUMENT, STATUT_DOCUMENT } from './codes.js';

/** Valeur d'une règle pour le type d'une définition. */
export function regle(definition, code, defaut = null) {
  const v = definition?.regles?.[code];
  return v === undefined || v === null ? defaut : v;
}

/** Libellés des niveaux de règle (fr.json : document.familles.<FAMILLE>). */
export const FAMILLES_REGLE = pairesParCode('document.familles', ['V', 'A', 'S', 'E', 'T']);

/** Famille d'achat : achats et sous-traitance (tiers fournisseur, comptes d'achat, décaissement). */
export const estFamilleAchat = (famille) => famille === FAMILLE_DOCUMENT.ACHAT || famille === FAMILLE_DOCUMENT.SOUS_TRAITANCE;

/** Validation sans envoi (règle ENVOI_DISTINCT ; DocumentService.EnvoiDistinct) : « Envoyé » vient d'un envoi réel. */
export const envoiDistinct = (definition) => regle(definition, 'ENVOI_DISTINCT', false) === true && regle(definition, 'VALIDATION_TIERS', true) === true && regle(definition, 'APPROBATION', false) !== true;

/** Code de la pastille d'un statut : VALIDE avant l'envoi, ACCEPTE quand le tiers a accepté (comme `etat` des listes). */
export function etatAffiche(definition, code) {
  if (!envoiDistinct(definition)) return code;
  return code === STATUT_DOCUMENT.APPROUVE ? STATUT_DOCUMENT.VALIDE : code === STATUT_DOCUMENT.VALIDE ? STATUT_DOCUMENT.ACCEPTE : code;
}

/**
 * Libellé de la validation du tiers selon la famille du type (`action` : bouton ; `fait` : message) : client en vente,
 * fournisseur en achat et sous-traitance ; `repli` (libellé générique) pour les autres familles ou une famille inconnue.
 */
export function libelleValidationTiers(famille, cle, repli) {
  const tiers = estFamilleAchat(famille) ? 'fournisseur' : famille === FAMILLE_DOCUMENT.VENTE ? 'client' : null;
  return tiers ? texte(`document.validation_tiers.${tiers}.${cle}`) : repli;
}
