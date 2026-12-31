import { estChiffree, TL } from '@logibtp/document';
import { Dz, coef, ZERO } from '@logibtp/socle';

/**
 * Marge nette d'un document calculé, celle de l'onglet Analyse et de MARGE_MIN : PV remisé sans frais annexes ni
 * prorata − revient, sur les lignes de prix (hors composantes d'ouvrage) de type de prix effectif V (options, variantes,
 * pour mémoire et frais annexes exclus, y compris par leur tranche). Répliquée dans MargeNette.Calculer
 * (src/LogiBTP.Calcul/MargeNette.cs), jeu tests/controles/02_marge_nette.json.
 * Postes de pied HT (remises, majorations ; hors retenues et postes hors cumul) : entrent dans la vente au prorata du
 * montant HT des lignes vendues, vente × (1 + Σ pieds HT / Σ HT des lignes vendues) ; postes TTC ignorés (campagne
 * T1223a, lot 12, Q22).
 * lignes : toutes les lignes du résultat du moteur, tranches comprises.
 * Retour : { vente, revient, marge, taux, sansPa } en décimaux non arrondis ; taux = marge / vente (0,25 pour 25 %), null
 * si la vente n'est pas positive ; sansPa : nombre de lignes vendues facturées sans prix de revient (Q23).
 */
/**
 * Ligne vendue sans prix de revient (Q23) : revient nul pour un montant non nul, ou article à PV imposé sans PA (le
 * moteur pose alors PA = PR = PV, coefficients à 1 : marge nulle par construction, le « 0,00 (0 %) » de l'audit).
 */
const sansPrixRevient = (l) => (Dz(l.lig_montant_pr).isZero() && !Dz(l.lig_montant_ht).isZero())
  || (l.lig_tyl_id === TL.ELEMENT && !Dz(l.lig_montant_ht).isZero() && paPoseParMoteur(l));

/**
 * Ligne calculée à PV imposé dont le moteur a posé PA = PR = PV, coefficients à 1, faute de prix d'achat saisi (un PA
 * réellement égal au PV sans coefficients s'enregistre de la même façon : indiscernable).
 */
export const paPoseParMoteur = (l) => l.lig_pv_fixe === true && Dz(l.lig_pa).eq(Dz(l.lig_pv))
  && coef(l.lig_coef_fg).eq(1) && coef(l.lig_coef_benef).eq(1);

/** Déduction d'un acompte posée au pied par le serveur (« A<acompte> » de Acomptes.cs) : pas un poste de la vente (B1226B, Q2). */
const deductionAcompte = (l) => /^A\d+$/.test(l.lig_proprietes?.poste_marche ?? '');

/**
 * Facteur qui passe d'une vente avant les postes de pied à la vente nette : 1 + Σ postes HT / HT des lignes vendues (hors
 * retenues, postes hors cumul et déductions d'acompte) ; 1 sans HT vendu. Aussi utilisé par l'onglet Analyse.
 */
export function facteurPostes(lignes, htVendu) {
  const pieds = lignes.filter((l) => l.lig_tyl_id === TL.PIED_HT && !l.lig_pied_retenue && (l.lig_type_prix ?? 'V') === 'V' && !deductionAcompte(l))
    .reduce((s, l) => s.plus(Dz(l.lig_montant_ht)), ZERO);
  const ht = Dz(htVendu);
  return pieds.isZero() || ht.isZero() ? Dz(1) : ht.plus(pieds).div(ht);
}

/** Lignes vendues d'un résultat du moteur : lignes de prix de type de prix effectif V. */
export function lignesVendues(lignes) {
  const parId = new Map(lignes.map((l) => [l.lig_id, l]));
  const vendue = (l) => {
    if (!estChiffree(l)) return false;
    for (let x = l; x; x = parId.get(x.lig_parent_id)) {
      if ((x.lig_type_prix ?? 'V') !== 'V' || (x !== l && x.lig_tyl_id === TL.OUVRAGE)) return false;
    }
    return true;
  };
  return lignes.filter(vendue);
}

export function margeNette(lignes) {
  let vente = ZERO, revient = ZERO, ht = ZERO, sansPa = 0;
  for (const l of lignesVendues(lignes)) {
    const k = coef(l.lig_coef_fa).times(coef(l.lig_coef_prorata));
    if (!k.isZero()) vente = vente.plus(Dz(l.lig_montant_ht).div(k));
    revient = revient.plus(Dz(l.lig_montant_pr));
    ht = ht.plus(Dz(l.lig_montant_ht));
    if (sansPrixRevient(l)) sansPa += 1;
  }
  vente = vente.times(facteurPostes(lignes, ht));
  const marge = vente.minus(revient);
  return { vente, revient, marge, taux: vente.gt(0) ? marge.div(vente) : null, sansPa };
}
