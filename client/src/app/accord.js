import { texte } from '@logibtp/socle/dictionnaire';

/**
 * Accord de « Nouveau » avec un libellé (T1223d, S12) : « Nouvelle réservation », « Nouvel avoir », « Nouveau devis ».
 * Genre lu dans le premier mot : la liste des mots féminins est un texte (module Personnalisation), le reste est masculin.
 */
export function accordNouveau(libelle, feminins) {
  const mot = String(libelle ?? '').trim().toLowerCase().split(/[\s']/)[0];
  if (feminins.includes(mot)) return 'feminin';
  return /^[aeiouyâàéèêîôûœæ]/.test(mot) ? 'voyelle' : 'masculin';
}

/** Objet proposé à la création d'une pièce. */
export function objetNouveau(libelleType) {
  const feminins = texte('document_btp.page.objet_nouveau.mots_feminins').split(',').map((m) => m.trim());
  // Sigles gardés (« intervention SAV ») : seule la première lettre passe en minuscule.
  const type = libelleType.charAt(0).toLowerCase() + libelleType.slice(1);
  return texte(`document_btp.page.objet_nouveau.${accordNouveau(libelleType, feminins)}`, { type });
}
