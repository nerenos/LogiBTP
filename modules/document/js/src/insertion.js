// Type et position d'une ligne insérée dans l'arbre, d'après la ligne de référence (fonction pure).
import { TL, estPied, accepteEnfants, estTranche } from './types.js';

/**
 * ref : ligne de référence (absente : insertion à la racine) ; position : 'avant' | 'apres' | 'enfant' ;
 * memeType : ligne suivante de la saisie (Tab en fin de dernière cellule) ; limitees : ajout limité par règle au texte et au pied.
 * Depuis un Titre, la ligne suivante est un Élément enfant.
 */
export function positionInsertion(ref, position, { memeType = false, limitees = false } = {}) {
  let pos = position;
  let type = TL.ELEMENT;
  if (ref && memeType && !limitees && ref.lig_tyl_id === TL.TITRE) return { type, position: 'enfant' };
  if (ref) {
    if (pos === 'enfant' && !accepteEnfants(ref)) pos = 'apres';
    if (memeType || pos !== 'enfant') type = ref.lig_tyl_id === TL.TVA ? TL.PIED_TTC : ref.lig_tyl_id;
    if (!memeType && pos !== 'enfant' && (type === TL.SOUS_TOTAL || type === TL.TEXTE)) type = TL.ELEMENT;
  }
  // Lignes limitées (règle) : une ligne de pied dans le pied, du texte ailleurs (jamais dans un ouvrage).
  if (limitees && !estPied({ lig_tyl_id: type })) {
    type = TL.TEXTE;
    if (pos === 'enfant' && ref && !estTranche(ref)) pos = 'apres';
  }
  return { type, position: pos };
}

/**
 * Ligne qui reçoit l'enfant demandé (Alt+Entrée) : la ligne courante, sauf si Entrée vient d'y descendre depuis un titre ou
 * un ouvrage (`venuDe`) et qu'elle ne peut pas porter d'enfant : c'est alors la ligne qu'on vient de valider (T1223d, RT-1).
 * Une ligne déjà placée sous elle reste la référence.
 */
export function parentEnfant(lignes, ligneId, venuDe = null) {
  if (venuDe === null) return ligneId;
  const courante = lignes.find((l) => l.lig_id === ligneId);
  const origine = lignes.find((l) => l.lig_id === venuDe);
  if (!origine || !accepteEnfants(origine) || (courante && (accepteEnfants(courante) || courante.lig_parent_id === venuDe))) return ligneId;
  return venuDe;
}

/**
 * Où ajouter un élément par le bouton « Ajouter une ligne » : dans la tranche courante, sinon après la ligne courante ; sans
 * ligne courante (ou dans le pied), à la suite de la dernière ligne de la racine. Renvoie les arguments de `inserer`.
 */
export function referenceAjout(lignes, courant) {
  const corps = lignes.filter((l) => !estPied(l));
  const ref = corps.find((l) => l.lig_id === courant)
    ?? corps.filter((l) => l.lig_parent_id === null).sort((a, b) => a.lig_ordre - b.lig_ordre).at(-1);
  if (!ref) return { ref: null, position: 'apres', memeType: false };
  return { ref: ref.lig_id, position: 'apres', memeType: ref.lig_tyl_id === TL.TITRE };
}
