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
