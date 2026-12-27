import { texte } from '@logibtp/socle/dictionnaire';
import { saisir, formatDate } from '@logibtp/socle/ui';
import { ACTION_DROIT } from '@logibtp/socle';
import { STATUTS_HORS_VIGUEUR } from '@logibtp/document';
import { api } from '../api.js';
import { TYPE_DOCUMENT } from '../codes.js';

// Solde à la main d'une commande fournisseur validée (campagne T1223d, S8-2) : ce qui ne viendra pas sort du reste à
// recevoir et du reste à facturer, sans dévalidation ni nouvel indice. Motif obligatoire, gardé avec la ligne.

/** Commande fournisseur en vigueur dont l'utilisateur peut solder les lignes (droit MODIFIER ; contrôlé par le serveur). */
export const soldable = ({ definition, document, statut }) => definition.type?.tyd_code === TYPE_DOCUMENT.A_COMMANDE && Boolean(document.ent_verrouille)
  && !STATUTS_HORS_VIGUEUR.includes(statut) && (definition.droits ?? []).includes(ACTION_DROIT.MODIFIER);

/** Actions du menu d'une ligne : « Solder la ligne… » s'il reste à recevoir, « Annuler le solde » si elle est soldée à la main. */
export function actionsSolde(recu) {
  return { solder: Number(recu?.reliquat ?? recu?.reste ?? 0) > 0, annuler: Boolean(recu?.solde) };
}

/** « Soldée le 24/12/2026 par marie : article arrêté » (infobulle de la ligne et résumé du reçu). */
export const texteSolde = (s) => texte('document_btp.solde.soldee', { date: formatDate(s.date), par: s.utilisateur, motif: s.motif ?? '' });

/** Demande le motif puis solde la ligne (nulle : toutes les lignes ouvertes). Renvoie false si l'utilisateur renonce. */
export async function solderCommande(entId, ligne, { demander = saisir, solder = api.solder } = {}) {
  const cle = ligne === null ? 'clore' : 'solder';
  const motif = await demander(texte(`document_btp.solde.${cle}_motif`), '', { titre: texte(`document_btp.solde.${cle}`), ok: texte(`document_btp.solde.${cle}_ok`), obligatoire: true });
  if (!motif?.trim()) return false;
  await solder(entId, ligne, motif.trim());
  return true;
}
