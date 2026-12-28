/**
 * Droit « montants de vente » (B1228A-M3) : prix de vente, coefficients et totaux des pièces de vente et des ordres. Le
 * serveur les retire des pièces de vente (`montants_masques`, src/LogiBTP.Api/Btp/MontantsVente.cs) ; l'écran retire ce qui
 * les montre, y compris sur les pièces que l'utilisateur peut écrire (retour client, ordres).
 */
import { FAMILLE_DOCUMENT } from '@logibtp/document';
import { NOEUD_MONTANTS_VENTE } from '../codes.js';

const FAMILLES = [FAMILLE_DOCUMENT.VENTE, FAMILLE_DOCUMENT.EXECUTION];

/** Vrai si l'utilisateur ne voit pas les montants d'une pièce de ce type. */
export const montantsVenteMasques = (app, type) => FAMILLES.includes(type?.tyd_famille) && app.acces?.(NOEUD_MONTANTS_VENTE) === false;
