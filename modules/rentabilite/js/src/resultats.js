// Bloc de résultats sur les PV du Détail (ANALYSE-MODULE-ANALYSE.md § 4.8, § 4.12, décisions Q15, Q16) : lignes Budget,
// Réalisé, Production (situations de production, lot 4 : la marge la plus juste en cours de chantier), Facturé, Reste à
// facturer, Prévisionnel ; colonnes HT des lignes, postes de pied par libellé, HT net, marge
// brute (HT des lignes − PA) et nette (HT net, postes de pied compris − PR, B1226B Q2) en montant et en %. Chaque ligne met en face de son PV le coût
// du § 4.8. En période, les flux (budget, facturé, déboursé) sont ceux de la période, les restes au cumul. Prévisionnel à
// terminaison (lot 6) : saisies prévisionnelles comprises.
import { Dz } from '@logibtp/socle';
import { INDICATEUR, COMPOSANTE } from './codes.js';
import { filtrerOrdre } from './indicateurs.js';
import { margeChantier } from './marge.js';

/** Lignes du bloc, dans l'ordre d'affichage. */
export const LIGNES_RESULTATS = Object.freeze(['budget', 'realise', 'production', 'facture', 'reste_facturer', 'previsionnel']);

const somme = (agregats, filtre, champ, periode) => agregats.filter(filtre)
  .reduce((s, a) => {
    const v = a[periode ? `${champ}_periode` : champ];
    return v === null || v === undefined ? s : s.plus(Dz(v));
  }, Dz(0));

/** Postes par libellé (Map libellé → Decimal) d'un indicateur. */
function postesDe(postes, indicateur, periode) {
  const m = new Map();
  for (const p of postes.filter((x) => x.indicateur === indicateur)) {
    m.set(p.libelle, (m.get(p.libelle) ?? Dz(0)).plus(Dz(periode ? p.pv_periode : p.pv)));
  }
  return m;
}

const totalPostes = (m) => [...m.values()].reduce((s, v) => s.plus(v), Dz(0));

/**
 * Bloc de résultats. agregats : ceux du Détail ; postes : [{ ordre_id, indicateur, libelle, pv, pv_periode }] ;
 * ordre : comme le Détail (undefined = tout, 0 = sans ordre) ; periode : flux de la période.
 * Rend { libelles (postes, dans l'ordre), lignes: [{ code, lignes, postes: Map, net, pa, pr, brute, taux_brute, nette,
 * taux_nette }] } ; une ligne sans poste a `postes` vide et `net` = `lignes` ; la ligne Production n'est rendue que si le
 * chantier a une situation de production (coût en face : le déboursé, comme le réalisé).
 */
export function blocResultats({ agregats, postes = [], ordre, periode = false }) {
  const a = filtrerOrdre(agregats, ordre);
  const p = filtrerOrdre(postes, ordre);
  const ind = (i, ...composantes) => (x) => x.indicateur === i && (!composantes.length || composantes.includes(x.composante));
  const sansPoste = (i) => (x) => x.indicateur === i && x.composante !== COMPOSANTE.POSTE;
  const flux = (filtre, champ) => somme(a, filtre, champ, periode);
  const cumul = (filtre, champ) => somme(a, filtre, champ, false);

  // Coûts (PA et PR) : budget, déboursé (flux) ; dépensé et reste à dépenser (cumul) ; à terminaison (saisies
  // prévisionnelles comprises) : dépensé et dépense prévue, plus le reste du budget d'exécution prévu s'il en reste
  // (dépassé : rien ne reste à dépenser).
  const cout = (champ) => {
    const depense = cumul(ind(INDICATEUR.ENGAGE), champ).plus(cumul(ind(INDICATEUR.DEBOURSE), champ));
    const reste = cumul(sansPoste(INDICATEUR.BUDGET_EXECUTION), champ).minus(depense);
    const prevu = (x) => x.indicateur === INDICATEUR.PREVU_ENGAGE || x.indicateur === INDICATEUR.PREVU_DEBOURSE;
    const depensePrevue = depense.plus(cumul(prevu, champ));
    const restePrevu = cumul(sansPoste(INDICATEUR.BUDGET_EXECUTION), champ).plus(cumul(ind(INDICATEUR.PREVU_EXECUTION), champ)).minus(depensePrevue);
    return {
      budget: flux(sansPoste(INDICATEUR.BUDGET), champ), debourse: flux(ind(INDICATEUR.DEBOURSE), champ), depense, reste,
      terminaison: depensePrevue.plus(restePrevu.isNegative() ? Dz(0) : restePrevu),
    };
  };
  const pa = cout('pa');
  const pr = cout('pr');

  const budgetLignes = flux(sansPoste(INDICATEUR.BUDGET), 'pv');
  const budgetPostes = postesDe(p, INDICATEUR.BUDGET, periode);
  // Réalisé (Q15) : lignes des factures après déduction du précédent, sans les factures d'acompte, avec leurs postes de pied
  // (remise… ; la déduction d'acompte n'est pas un poste, B1226B-N3).
  const realiseLignes = flux(ind(INDICATEUR.FACTURE, COMPOSANTE.VENTE), 'pv');
  const factureLignes = flux(sansPoste(INDICATEUR.FACTURE), 'pv');
  const facturePostes = postesDe(p, INDICATEUR.FACTURE, periode);
  // Reste à facturer : au cumul (budget − facturé), par libellé de poste.
  const resteLignes = cumul(sansPoste(INDICATEUR.BUDGET), 'pv').minus(cumul(sansPoste(INDICATEUR.FACTURE), 'pv'));
  const restePostes = new Map(postesDe(p, INDICATEUR.BUDGET, false));
  for (const [l, v] of postesDe(p, INDICATEUR.FACTURE, false)) restePostes.set(l, (restePostes.get(l) ?? Dz(0)).minus(v));

  // Produit interne (lot 6, refacturation interne du matériel) : crédité au chantier de suivi, compté avec le HT des lignes
  // dans les marges des lignes de réalisation (réalisé, production, facturé) ; flux de la période, cumul pour le prévisionnel.
  const produitInterne = (cumule = false) => (cumule ? cumul : flux)((x) => x.composante === COMPOSANTE.PRODUIT_INTERNE, 'pv');
  const ligne = (code, lignes, postesLigne, coutPa, coutPr, interne = Dz(0)) => {
    const m = margeChantier({ lignes, postes: totalPostes(postesLigne), produitInterne: interne, pa: coutPa, pr: coutPr });
    return {
      code, lignes, postes: postesLigne, net: lignes.plus(totalPostes(postesLigne)), pa: coutPa, pr: coutPr, produit_interne: interne,
      brute: m.brute, taux_brute: m.taux_brute, nette: m.nette, taux_nette: m.taux_nette,
    };
  };
  const lignes = [
    ligne('budget', budgetLignes, budgetPostes, pa.budget, pr.budget),
    ligne('realise', realiseLignes, facturePostes, pa.debourse, pr.debourse, produitInterne()),
    ...(a.some((x) => x.indicateur === INDICATEUR.PRODUCTION)
      ? [ligne('production', flux(ind(INDICATEUR.PRODUCTION), 'pv'), new Map(), pa.debourse, pr.debourse, produitInterne())] : []),
    ligne('facture', factureLignes, facturePostes, pa.debourse, pr.debourse, produitInterne()),
    ligne('reste_facturer', resteLignes, restePostes, pa.reste, pr.reste),
    // Prévisionnel à terminaison : budget PV et budget prévu (cumul) ; dépensé, dépense prévue et reste à dépenser.
    ligne('previsionnel', cumul(sansPoste(INDICATEUR.BUDGET), 'pv').plus(cumul(ind(INDICATEUR.PREVU_BUDGET), 'pv')), postesDe(p, INDICATEUR.BUDGET, false),
      pa.terminaison, pr.terminaison, produitInterne(true)),
  ];
  const libelles = [...new Set(lignes.flatMap((l) => [...l.postes.keys()]))].sort((x, y) => x.localeCompare(y, 'fr'));
  return { libelles, lignes };
}
