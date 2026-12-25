// Accord de « Nouveau » avec un libellé (T1223d, S12 et R17) : « Nouvelle réservation », « Nouvel avoir », « Nouveau devis ».
// Genre lu dans le premier mot : la liste des mots féminins est un texte (module Personnalisation), le reste est masculin.

/** Genre d'un libellé : `feminin`, `voyelle` (masculin devant une voyelle) ou `masculin`. */
export function accordNouveau(libelle, feminins) {
  const mot = String(libelle ?? '').trim().toLowerCase().split(/[\s']/)[0];
  if (feminins.includes(mot)) return 'feminin';
  return /^[aeiouyâàéèêîôûœæ]/.test(mot) ? 'voyelle' : 'masculin';
}

/** Initiale en minuscule ; sigles gardés (« intervention SAV », « OF interne »). */
export const initialeMinuscule = (libelle) => {
  const t = String(libelle ?? '');
  return /^\p{Lu}{2}/u.test(t) ? t : t.charAt(0).toLowerCase() + t.slice(1);
};
