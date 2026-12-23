import { estChiffree, TL } from '@logibtp/document';
import { Dz, coef, ZERO } from '@logibtp/socle';

/**
 * Marge nette d'un document calculé, celle de l'onglet Analyse et de MARGE_MIN : PV remisé sans frais annexes ni
 * prorata − revient, sur les lignes de prix (hors composantes d'ouvrage) de type de prix effectif V (options, variantes,
 * pour mémoire et frais annexes exclus, y compris par leur tranche). Répliquée dans MargeNette.Calculer
 * (src/LogiBTP.Calcul/MargeNette.cs), jeu tests/controles/02_marge_nette.json.
 * lignes : toutes les lignes du résultat du moteur, tranches comprises.
 * Retour : { vente, revient, marge, taux } en décimaux non arrondis ; taux = marge / vente (0,25 pour 25 %), null si la
 * vente n'est pas positive.
 */
export function margeNette(lignes) {
  const parId = new Map(lignes.map((l) => [l.lig_id, l]));
  const vendue = (l) => {
    if (!estChiffree(l)) return false;
    for (let x = l; x; x = parId.get(x.lig_parent_id)) {
      if ((x.lig_type_prix ?? 'V') !== 'V' || (x !== l && x.lig_tyl_id === TL.OUVRAGE)) return false;
    }
    return true;
  };
  let vente = ZERO, revient = ZERO;
  for (const l of lignes.filter(vendue)) {
    const k = coef(l.lig_coef_fa).times(coef(l.lig_coef_prorata));
    if (!k.isZero()) vente = vente.plus(Dz(l.lig_montant_ht).div(k));
    revient = revient.plus(Dz(l.lig_montant_pr));
  }
  const marge = vente.minus(revient);
  return { vente, revient, marge, taux: vente.gt(0) ? marge.div(vente) : null };
}
