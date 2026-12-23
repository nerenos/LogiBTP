import { texte } from '@logibtp/socle/dictionnaire';
import { libelleRaccourci } from '@logibtp/socle/ui';
import { TL, estChiffree } from '../../calcul/index.js';

// Aides de l'onglet Lignes (campagne T1222a) : aide-mémoire, infobulle de la quantité d'un Titre, mention du PV recalculé.

/**
 * Note de l'aide-mémoire : comment créer une ligne de prix sous un Titre, en [touche, texte]. Liste vide quand l'ajout
 * de lignes est limité par règle (Tab recrée alors le type de la ligne, et une composante devient un texte).
 */
export function notesLignePrix(lignesLimitees) {
  if (lignesLimitees) return [];
  const touche = libelleRaccourci('insererEnfant');
  return [[texte('document_btp.page.raccourcis_notes.titre_touche'), touche
    ? texte('document_btp.page.raccourcis_notes.titre', { touche })
    : texte('document_btp.page.raccourcis_notes.titre_sans_raccourci')]];
}

/** Infobulle de la cellule Quantité : sur un Titre seulement (hors frais annexes, sans quantité) ; '' sinon. */
export function aideQuantiteTitre(editeur, rangee) {
  const l = rangee.virtuelle ? null : rangee.item;
  return l?.lig_tyl_id === TL.TITRE && !editeur.estTrancheFrais(l) ? texte('document_btp.editeur.qte_titre') : '';
}

/**
 * Vrai si le PV d'une ligne liée à un article de la bibliothèque suit les coefficients : ni PV fixe (saisi, ou posé par
 * le moteur en ventilant le PV fixe d'un ouvrage), ni PV affiché fixe, ni document figé (valeurs validées, sans recalcul).
 * Le PV d'un ouvrage vient de sa composition : sans objet.
 */
export function pvRecalcule(saisie, calculee, fige = false) {
  if (fige || !saisie?.lig_art_id || calculee.lig_tyl_id !== TL.ELEMENT || !estChiffree(calculee)) return false;
  return ![saisie, calculee].some((l) => l.lig_pv_fixe || l.lig_pv_affiche_fixe);
}
