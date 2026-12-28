import { texte, pluriel } from '@logibtp/socle/dictionnaire';
import { arrondir, ACTION_DROIT } from '@logibtp/socle';
import { echapper, formatNombre, formatLibre } from '@logibtp/socle/ui';
import { FAMILLE_DOCUMENT } from '@logibtp/document';
import { margeNette } from '../../calcul/index.js';

// Marge nette montrée à qui peut valider la pièce (plan usage-t1222a, lot 10) : totaux de l'entête et confirmation de
// la validation.

/**
 * Marge nette à montrer ({ marge, taux }, voir margeNette), null si elle ne l'est pas : droit VALIDER sur le type, et
 * portée de MARGE_MIN — vente non issue d'une transformation, hors documents d'avancement. La transformation se lit au
 * lien de la pièce (« transformee » du document complet), pas à l'origine de ses lignes : des lignes collées ou copiées
 * en gardent une et la pièce reste directe.
 */
export function margeAffichee(editeur) {
  if (editeur.montantsMasques) return null;
  const { type, droits } = editeur.definition;
  if (!(droits ?? []).includes(ACTION_DROIT.VALIDER) || type?.tyd_famille !== FAMILLE_DOCUMENT.VENTE) return null;
  if (editeur.estAvancement || editeur.saisie.transformee) return null;
  const { marge, taux, sansPa } = margeNette(editeur.resultat.lignes);
  return { marge, taux, sansPa };
}

/**
 * Montant et taux (« 270,00 (18,37 %) »), le montant seul sans taux ; marge négative en couleur d'erreur. Lignes
 * vendues sans prix de revient (T1223a, lot 12, Q23) : « Marge non calculable : n lignes sans prix d'achat ».
 */
export function margeHtml({ marge, taux, sansPa = 0 }, precision = 2) {
  if (sansPa > 0) return `<span class="marge-incalculable">${echapper(pluriel('document_btp.panneaux.marge_sans_pa', sansPa, { nombre: sansPa }))}</span>`;
  // « plus(0) » : pas de zéro négatif après l'arrondi.
  const montant = formatNombre(arrondir(marge, precision).plus(0), precision);
  const valeur = taux === null ? montant
    : texte('document_btp.panneaux.marge_valeur', { montant, taux: formatLibre(arrondir(taux.times(100), 2).plus(0), 2) });
  return `<span class="${marge.lt(0) ? 'marge-negative' : ''}">${echapper(valeur)}</span>`;
}
