import { D } from '@logibtp/socle';
import { lireNombre } from '@logibtp/socle/ui';

// Bon d'intervention SAV (T1223d, Q19) : temps passé et pièces prises au stock, saisis au compte rendu du terrain.

/** Temps passé saisi (« 1,5 », « 1h30 », « 45 min »), en heures à deux décimales ; null : vide ; undefined : illisible. */
export function heuresSaisies(saisie) {
  const t = String(saisie ?? '').trim().toLowerCase();
  if (!t) return null;
  const hm = /^(\d+)\s*h\s*(\d{1,2})?$/.exec(t);
  const minutes = /^(\d+)\s*min?$/.exec(t);
  const heures = hm ? D(hm[1]).plus(D(hm[2] ?? 0).div(60)) : minutes ? D(minutes[1]).div(60) : null;
  const n = heures ? heures.toDecimalPlaces(2).toString() : lireNombre(t);
  return n === null || n === undefined || !D(n).greaterThan(0) ? undefined : n;
}

/** Pièces du bon après l'ajout d'un article : même article du même dépôt, quantités réunies. */
export function ajouterPiece(pieces, piece) {
  const meme = (p) => p.article === piece.article && p.lieu === piece.lieu;
  if (!pieces.some(meme)) return [...pieces, piece];
  return pieces.map((p) => (meme(p) ? { ...p, quantite: D(p.quantite).plus(D(piece.quantite)).toString() } : p));
}

/** Pièces envoyées au serveur : article, quantité en unité de stock, dépôt. */
export const piecesEnvoyees = (pieces) => pieces.map(({ article, quantite, lieu }) => ({ article, quantite, lieu }));

const CLE_DEPOT = 'logibtp.terrainDepotSav';
/** Dernier dépôt choisi sur l'appareil (véhicule du technicien…). */
export function depotHabituel() {
  try { return Number(localStorage.getItem(CLE_DEPOT)) || null; } catch { return null; }
}
export function memoriserDepot(id) {
  try { localStorage.setItem(CLE_DEPOT, String(id)); } catch { /* stockage indisponible */ }
}
