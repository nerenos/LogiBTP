import { Dz, arrondir, S, ZERO } from '@logibtp/socle';
import { pairesParCode } from '@logibtp/socle/dictionnaire';
import { BASE_ECHEANCE, PART_ECHEANCIER } from './codes.js';

// Échéancier d'une pièce (CONCEPTION-MARCHES-REGLEMENTS.md, Q19 à Q21), répliqué dans Echeances.cs
// (jeu modules/document/tests/echeances/01_echeances.json).
//
// Condition de paiement : lignes { pct, delai (jours), base, jour, mode } ; base NET (date + délai), FIN_MOIS (date +
// délai, puis fin de ce mois), FIN_MOIS_JOUR (fin de ce mois, puis le jour « jour » du mois suivant), JOUR (date + délai,
// puis le prochain jour « jour » du mois, le dernier jour si le mois est
// plus court), COMMANDE (à la commande : date de la pièce + délai), RECEPTION (à la réception : date de réception + délai
// si elle est connue et postérieure à la pièce, sinon date de la pièce + délai). Montants : pourcentage du net à payer arrondi, la dernière échéance prend le reste. Sans ligne : une
// échéance au comptant. Retenue de garantie : échéance de nature RETENUE sans date (libération à la réception + 1 an).

/** Modes de règlement : [code, libellé] (fr.json : document.modes_reglement.<CODE>) (mêmes codes que le mode de règlement des tiers). */
export const MODES_REGLEMENT = pairesParCode('document.modes_reglement', ['VIREMENT', 'PRELEVEMENT', 'CHEQUE', 'LCR', 'CB', 'ESPECES']);

/** Montant retenu (positif) d'une pièce : postes de pied marqués retenue de garantie, dans le net à payer. */
export function montantRetenue(lignes) {
  return S((lignes ?? []).filter((l) => l.lig_pied_retenue && l.lig_type_prix !== 'M').reduce((t, l) => t.minus(Dz(l.lig_montant_ht)), ZERO));
}

const jourMs = 86400000;
const versDate = (iso) => { const [a, m, j] = iso.split('-').map(Number); return new Date(Date.UTC(a, m - 1, j)); };
const versIso = (d) => d.toISOString().slice(0, 10);
const finDeMois = (d) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));

/**
 * Échéances de la condition que porte la pièce : pièce d'acompte (`COMMANDE`), celles à la commande ; pièce qui déduit
 * un acompte (`SOLDE`), les autres ; toutes si le tri n'en laisse aucune.
 */
export function lignesCondition(lignes, part = null) {
  const l = lignes?.length ? lignes : [{ pct: 100, delai: 0, base: BASE_ECHEANCE.NET }];
  const retenues = part === PART_ECHEANCIER.COMMANDE ? l.filter((x) => x.base === BASE_ECHEANCE.COMMANDE)
    : part === PART_ECHEANCIER.SOLDE ? l.filter((x) => x.base !== BASE_ECHEANCE.COMMANDE) : l;
  return retenues.length ? retenues : l;
}

/** Acompte d'une condition, en % du HT : le sien, sinon le total de ses échéances à la commande ; null sans acompte. */
export function acompteCondition(condition) {
  if (!condition) return null;
  const pct = condition.acompte ?? (condition.lignes ?? []).filter((l) => l.base === BASE_ECHEANCE.COMMANDE).reduce((t, l) => t.plus(Dz(l.pct)), ZERO);
  return Dz(pct).gt(0) && Dz(pct).lte(100) ? S(Dz(pct)) : null;
}

/** Date d'échéance d'une ligne de condition à partir de la date de la pièce (ISO) ; `reception` : date de réception connue. */
export function dateEcheance(dateIso, ligne, reception = null) {
  const depart = ligne.base === BASE_ECHEANCE.RECEPTION && reception && reception > dateIso ? reception : dateIso;
  const d = new Date(versDate(depart).getTime() + (Number(ligne.delai) || 0) * jourMs);
  if (ligne.base === 'FIN_MOIS') return versIso(finDeMois(d));
  if (ligne.base === 'FIN_MOIS_JOUR') {
    // Fin de mois le N : fin du mois de (date + délai), puis le jour N du mois suivant (le dernier s'il est plus court).
    const fin = finDeMois(d);
    const annee = fin.getUTCFullYear();
    const mois = fin.getUTCMonth() + 1;
    const dernier = finDeMois(new Date(Date.UTC(annee, mois, 1))).getUTCDate();
    return versIso(new Date(Date.UTC(annee, mois, Math.min(Number(ligne.jour) || 1, dernier))));
  }
  if (ligne.base === 'JOUR') {
    const jour = Number(ligne.jour) || 1;
    const dans = (annee, mois) => new Date(Date.UTC(annee, mois, Math.min(jour, finDeMois(new Date(Date.UTC(annee, mois, 1))).getUTCDate())));
    let e = dans(d.getUTCFullYear(), d.getUTCMonth());
    if (e < d) e = dans(d.getUTCFullYear(), d.getUTCMonth() + 1);
    return versIso(e);
  }
  return versIso(d);
}

/**
 * Échéances : [{ rang, date, montant, mode, nature }] (montants en chaînes décimales).
 * e : { date (ISO), montant (net à payer), lignes, retenue (montant retenu, positif), mode (par défaut), precision,
 * reception (date de réception, ISO), part (part de la condition que porte la pièce, `lignesCondition`) }.
 */
export function calculerEcheances({ date, montant, lignes = [], retenue = null, mode = null, precision = 2, reception = null, part = null }) {
  const total = Dz(montant);
  const conditions = lignesCondition(lignes, part);
  // Part seule : ses pourcentages se rapportent à leur total (70 et 10 : 7/8 et 1/8).
  const base = conditions.length < lignes.length ? conditions.reduce((t, l) => t.plus(Dz(l.pct)), ZERO) : 100;
  let reste = total;
  const res = conditions.map((l, i) => {
    const m = i === conditions.length - 1 ? reste : arrondir(total.times(Dz(l.pct)).div(base), precision);
    reste = reste.minus(m);
    return { rang: i + 1, date: dateEcheance(date, l, reception), montant: S(m), mode: l.mode ?? mode ?? null, nature: 'NORMALE' };
  });
  const r = Dz(retenue);
  if (!r.equals(ZERO)) res.push({ rang: res.length + 1, date: null, montant: S(r), mode: mode ?? null, nature: 'RETENUE' });
  return res;
}
