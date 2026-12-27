import { lireStockage, ecrireStockage } from '@logibtp/socle/ui';

// Brouillon d'une nouvelle note sur l'appareil (B1227A) : la saisie est gardée dans le stockage local à chaque
// modification et reprise à la prochaine ouverture de la même adresse, pour survivre à un rechargement ou à un onglet
// fermé ; effacé à l'enregistrement. Propre au compte connecté. Une note privée ou de données personnelles n'est
// jamais gardée hors du serveur.

const cle = (compte, adresse) => `logibtp.crm.brouillon-note:${compte}:${adresse}`;

const vide = (html) => !String(html ?? '').replace(/<[^>]*>|&nbsp;/g, '').trim();

/** Brouillon gardé ({ saisie, liens, le }) ou null. */
export function lireBrouillonNote(compte, adresse) {
  const b = lireStockage(cle(compte, adresse));
  return b && typeof b === 'object' && b.saisie ? b : null;
}

/** Garde la saisie ; sans objet ni message, ou protégée, elle efface le brouillon. */
export function ecrireBrouillonNote(compte, adresse, { saisie, liens = [] }) {
  const garder = !saisie.prive && !saisie.rgpd && (String(saisie.objet ?? '').trim() || !vide(saisie.message_html));
  ecrireStockage(cle(compte, adresse), garder ? { saisie, liens, le: new Date().toISOString() } : null);
}

export function effacerBrouillonNote(compte, adresse) { ecrireStockage(cle(compte, adresse), null); }
