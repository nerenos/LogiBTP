// Message affiché d'une erreur (T1223c, C-N6) : le texte d'une erreur technique du navigateur ou du code (DOMException,
// TypeError…) n'est jamais montré ; un message générique traduit le remplace, le détail restant dans la console.
import { texte } from '@logibtp/socle/dictionnaire';

const TECHNIQUES = [TypeError, ReferenceError, RangeError, SyntaxError];

export function erreurTechnique(e) {
  return (typeof DOMException !== 'undefined' && e instanceof DOMException) || TECHNIQUES.some((T) => e instanceof T);
}

export function messageAffiche(e) {
  return erreurTechnique(e) ? texte('navigation_btp.application.erreur_technique') : e?.message ?? String(e);
}
