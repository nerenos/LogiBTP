import { texte, pluriel } from '@logibtp/socle/dictionnaire';
import { formatNombre } from '@logibtp/socle/ui';
import { D } from '@logibtp/socle';
import { etatSolde } from '@logibtp/document';
import { texteSolde } from './solde-commande.js';
import { ETAPE_TRANSFORMATION, TYPE_DOCUMENT, TYPES_ARC } from '../codes.js';

// Réception d'une commande fournisseur (campagne T1223c, lot 17) : résumé lisible du reçu sous les totaux de l'entête,
// et excédent d'une réception signalé dans la fenêtre Transformer, avant la création.

/** Nombre de lignes à recevoir affichées sous les totaux ; les autres restent dans l'infobulle. */
const LIGNES_VISIBLES = 3;

/**
 * Résumé du reçu d'après le suivi des transformations : { titre, visibles, detail } (textes), ou null sans ligne de
 * réception. lignes : lignes enregistrées de la commande (précision et unité des quantités).
 */
export function resumeReceptions(suivi, lignes = []) {
  const parId = new Map(lignes.map((l) => [l.lig_id, l]));
  const suivies = (suivi ?? []).flatMap((s) => {
    const e = (s.etapes ?? []).find((x) => x.etape === ETAPE_TRANSFORMATION.RECEPTION);
    if (!e) return [];
    const l = parId.get(s.lig_id);
    const precision = l?.lig_precision_qte ?? 2;
    const reste = Number(e.reliquat ?? e.reste);
    const excedent = reste < 0;
    return [{
      aRecevoir: reste > 0,
      texte: texte(excedent ? 'document_btp.page.receptions.ligne_excedent' : 'document_btp.page.receptions.ligne', {
        ligne: s.numerotation ?? l?.lig_numerotation ?? '', recu: formatNombre(e.transforme, precision), commande: formatNombre(s.qte, precision),
        unite: l?.lig_unt_code ?? '', reste: formatNombre(Math.abs(reste), precision),
      }).replace(/\s+/g, ' ').trim() + (s.solde_manuel ? ` · ${texteSolde(s.solde_manuel)}` : ''),
      soldee: Boolean(s.solde_manuel),
    }];
  });
  if (!suivies.length) return null;
  const attente = suivies.filter((x) => x.aRecevoir);
  const visibles = attente.slice(0, LIGNES_VISIBLES).map((x) => x.texte);
  if (attente.length > visibles.length) visibles.push(pluriel('document_btp.page.receptions.autres', attente.length - visibles.length));
  const soldees = suivies.filter((x) => x.soldee).length;
  if (soldees) visibles.push(pluriel('document_btp.page.receptions.soldees', soldees));
  return {
    titre: attente.length ? pluriel('document_btp.page.receptions.a_recevoir', attente.length, { nombre: attente.length, total: suivies.length })
      : texte('document_btp.page.receptions.tout_recu'),
    visibles,
    detail: suivies.map((x) => x.texte).join('\n'),
  };
}

/** La cible reçoit-elle la commande (bon de réception, facture reprise de la commande) ? Même périmètre que le serveur. */
export const receptionControlee = (typeSource, typeCible) => TYPES_ARC.includes(typeSource)
  && (typeCible === TYPE_DOCUMENT.A_RECEPTION || typeCible === TYPE_DOCUMENT.A_FACTURE);

/**
 * Excédent d'une quantité saisie, même calcul que RECEPTION_DEPASSEE (SpecialisationBtp.ReceptionDepassee) : reçu =
 * pièces validées + quantité saisie, excédent au-delà du seuil de solde. s : ligne du suivi ; renvoie
 * { recu, commande, excedent } (chaînes décimales) ou null.
 */
export function excedentReception(s, qte, { seuilPct = 0, seuilQte = 0 } = {}) {
  const e = (s.etapes ?? []).find((x) => x.etape === ETAPE_TRANSFORMATION.RECEPTION);
  if (!e) return null;
  const recu = D(e.transforme ?? 0).minus(D(e.brouillons ?? 0)).plus(D(qte));
  const etat = etatSolde({ qte_parent: s.qte, transforme: recu, solde: e.solde ?? 0, seuil_pct: seuilPct, seuil_qte: seuilQte, force: false });
  const parPct = D(s.qte).abs().times(D(seuilPct)).dividedBy(100);
  const tolerance = parPct.gt(D(seuilQte)) ? parPct : D(seuilQte);
  return D(etat.excedent).gt(tolerance) ? { recu: recu.toString(), commande: String(s.qte), excedent: etat.excedent } : null;
}
