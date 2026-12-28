import { D, S, arrondir } from '@logibtp/socle';
import { acompteCondition } from '@logibtp/document';
import { TYPE_DOCUMENT } from '../codes.js';

// Acompte prévu sur le devis et la commande client (B1226B, Q5) : pourcentage du total HT ou montant HT, repris du devis
// vers la commande puis proposé à la demande d'acompte du marché. Règle répliquée dans Acomptes.cs (MontantPrevu).

/** Pièces qui portent un acompte prévu (↔ Acomptes.TypesPrevu). */
export const TYPES_ACOMPTE_PREVU = Object.freeze([TYPE_DOCUMENT.V_DEVIS, TYPE_DOCUMENT.V_COMMANDE]);

/** Saisie d'un acompte : % du HT ou montant HT (↔ Acomptes.Pourcentage et Acomptes.EnMontant). */
export const SAISIE_ACOMPTE = Object.freeze({ POURCENTAGE: 'P', MONTANT: 'M' });

/** Saisie acceptée : { ent_acompte_saisie, ent_acompte_valeur }, vide sans valeur, null si le nombre ne convient pas. */
export function acomptePrevuSaisi(saisie, valeur) {
  if (valeur === null || valeur === '' || D(valeur).isZero()) return { ent_acompte_saisie: null, ent_acompte_valeur: null };
  if (D(valeur).lt(0) || (saisie === SAISIE_ACOMPTE.POURCENTAGE && D(valeur).gt(100))) return null;
  return { ent_acompte_saisie: saisie, ent_acompte_valeur: S(D(valeur)) };
}

/**
 * Acompte à reprendre d'une condition de règlement qui vient de changer (B1228A, M9) : sur un devis sans acompte, ou dont
 * l'acompte est encore celui de la condition précédente ; null quand il n'y a rien à poser.
 */
export function acompteAReprendre(document, condition, precedente = null) {
  const { ent_acompte_saisie: saisie, ent_acompte_valeur: valeur } = document;
  const pct = acompteCondition(condition);
  const avant = acompteCondition(precedente);
  const libre = !saisie || (saisie === SAISIE_ACOMPTE.POURCENTAGE && avant !== null && D(valeur).eq(D(avant)));
  if (!libre || (pct === null && !saisie) || (saisie && pct !== null && D(valeur).eq(D(pct)))) return null;
  return pct === null ? { ent_acompte_saisie: null, ent_acompte_valeur: null } : { ent_acompte_saisie: SAISIE_ACOMPTE.POURCENTAGE, ent_acompte_valeur: pct };
}

/** Montant HT de l'acompte prévu (chaîne, 2 décimales), null sans acompte prévu. */
export function montantAcomptePrevu(document) {
  const { ent_acompte_saisie: saisie, ent_acompte_valeur: valeur, ent_total_ht: total } = document ?? {};
  if (!saisie || valeur === null || valeur === undefined) return null;
  return S(arrondir(saisie === SAISIE_ACOMPTE.POURCENTAGE ? D(total ?? 0).times(D(valeur)).div(100) : D(valeur), 2));
}
