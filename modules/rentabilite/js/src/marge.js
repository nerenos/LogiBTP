// Marge d'un chantier avec produit interne (lot 6, refacturation interne du matériel), répliquée dans
// dotnet/LogiBTP.Rentabilite/Marges.cs (jeu tests/cas/03_marge_produit_interne.json). Le produit interne (composante
// PRODUIT_INTERNE : heures du matériel valorisées sur d'autres chantiers) s'ajoute au HT des lignes du chantier de suivi ;
// sans pièce ni écriture comptable. Calculs en décimal, jamais en Number.
import { Dz } from '@logibtp/socle';

/** Taux d'une marge ; null si le produit est nul, ou le coût nul (100 % sans coût saisi ne dit rien, B1226B-M58). */
const pourcent = (marge, produit, cout) => (produit.isZero() || cout.isZero() ? null : marge.times(100).dividedBy(produit));

/**
 * Marge brute (HT des lignes avant les postes de pied − PA) et marge nette (HT net, après les postes HT − PR), en montant et
 * en % de leur produit (B1226B, Q2) ; le produit interne s'ajoute aux deux. produit : celui de la marge brute ; produit_net :
 * celui de la marge nette.
 */
export function margeChantier({ lignes, postes = 0, produitInterne = 0, pa, pr }) {
  const produit = Dz(lignes).plus(Dz(produitInterne));
  const produitNet = produit.plus(Dz(postes));
  const brute = produit.minus(Dz(pa));
  const nette = produitNet.minus(Dz(pr));
  return { produit, produit_net: produitNet, brute, taux_brute: pourcent(brute, produit, Dz(pa)), nette, taux_nette: pourcent(nette, produitNet, Dz(pr)) };
}
