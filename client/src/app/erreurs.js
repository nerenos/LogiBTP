// Message affiché d'une erreur (T1223c, C-N6) : le texte d'une erreur technique du navigateur ou du code (DOMException,
// TypeError…) n'est jamais montré ; un message générique traduit le remplace, le détail restant dans la console.
import { texte, texteHtml } from '@logibtp/socle/dictionnaire';
import { echapper } from '@logibtp/socle/ui';

const TECHNIQUES = [TypeError, ReferenceError, RangeError, SyntaxError];

export function erreurTechnique(e) {
  return (typeof DOMException !== 'undefined' && e instanceof DOMException) || TECHNIQUES.some((T) => e instanceof T);
}

export function messageAffiche(e) {
  return erreurTechnique(e) ? texte('navigation_btp.application.erreur_technique') : e?.message ?? String(e);
}

/** Zone chargée à la demande : si `charger` échoue (débit limité, serveur absent), le motif et « Réessayer » au lieu d'une zone vide. */
export async function chargerOuReessayer(zone, charger) {
  try { await charger(); } catch (e) {
    zone.innerHTML = `<p class="aide" role="alert">${echapper(messageAffiche(e))} <button type="button" data-reessayer>${texteHtml('navigation_btp.application.reessayer')}</button></p>`;
    zone.querySelector('[data-reessayer]').addEventListener('click', () => chargerOuReessayer(zone, charger));
  }
}
