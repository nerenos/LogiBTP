// Règles des documents résolues pour un type (CONCEPTION-REGLES-DOCUMENTS.md, § 6.1) : la définition du type
// (GET /types-document/{code}/definition) porte `regles` : code → valeur (type, sinon famille, sinon global, sinon
// défaut du catalogue). Valeur absente : `defaut`.

import { texte, pairesParCode } from '@logibtp/socle/dictionnaire';
import { FAMILLE_DOCUMENT } from './codes.js';

/** Valeur d'une règle pour le type d'une définition. */
export function regle(definition, code, defaut = null) {
  const v = definition?.regles?.[code];
  return v === undefined || v === null ? defaut : v;
}

/** Libellés des niveaux de règle (fr.json : document.familles.<FAMILLE>). */
export const FAMILLES_REGLE = pairesParCode('document.familles', ['V', 'A', 'S', 'E', 'T']);

/** Famille d'achat : achats et sous-traitance (tiers fournisseur, comptes d'achat, décaissement). */
export const estFamilleAchat = (famille) => famille === FAMILLE_DOCUMENT.ACHAT || famille === FAMILLE_DOCUMENT.SOUS_TRAITANCE;

/**
 * Libellé de la validation du tiers selon la famille du type (`action` : bouton ; `fait` : message) : client en vente,
 * fournisseur en achat et sous-traitance ; `repli` (libellé générique) pour les autres familles ou une famille inconnue.
 */
export function libelleValidationTiers(famille, cle, repli) {
  const tiers = estFamilleAchat(famille) ? 'fournisseur' : famille === FAMILLE_DOCUMENT.VENTE ? 'client' : null;
  return tiers ? texte(`document.validation_tiers.${tiers}.${cle}`) : repli;
}
