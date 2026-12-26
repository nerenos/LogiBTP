import { lireStockage, ecrireStockage } from '@logibtp/socle/ui';

// Brouillon du compte rendu SAV sur l'appareil (T1225a, N18) : la saisie en cours (constat, travaux, temps, pièces…)
// est gardée dans le stockage local à chaque frappe et reprise à l'ouverture, pour survivre à un rechargement ou à un
// onglet déchargé par le téléphone ; effacé une fois le compte rendu enregistré (ou gardé pour l'envoi hors ligne).
// La signature et les photos n'y sont pas : trop lourdes, elles se refont.

/** Champs texte et cases gardés (sélecteur data-<nom>). */
export const CHAMPS_BROUILLON_SAV = Object.freeze(['constat', 'travaux', 'heures', 'fournitures', 'nom', 'qualite', 'courriel']);
export const CASES_BROUILLON_SAV = Object.freeze(['terminee', 'absent']);

const cle = (url) => `logibtp.terrain.brouillon:${url}`;

/** Brouillon gardé pour l'adresse de la page ({ champs, cases, pieces, le }) ou null. */
export function lireBrouillonSav(url) {
  const b = lireStockage(cle(url));
  return b && typeof b === 'object' && b.champs ? b : null;
}

/** Champs propres à l'intervention : sans eux ni pièce, rien n'est gardé (nom, qualité et courriel sont préremplis). */
const SAISIS = ['constat', 'travaux', 'heures', 'fournitures'];

/** Garde la saisie ; une saisie vide (aucun constat, travaux, temps, fourniture ni pièce) efface le brouillon. */
export function ecrireBrouillonSav(url, { champs = {}, cases = {}, pieces = [] }) {
  const vide = !SAISIS.some((n) => String(champs[n] ?? '').trim()) && !pieces.length;
  ecrireStockage(cle(url), vide ? null : { champs, cases, pieces, le: new Date().toISOString() });
}

export function effacerBrouillonSav(url) { ecrireStockage(cle(url), null); }
