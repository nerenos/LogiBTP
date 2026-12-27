import { texte, pluriel } from '@logibtp/socle/dictionnaire';
import { formatNombre } from '@logibtp/socle/ui';
import { D, Dz } from '@logibtp/socle';
import { etatSolde } from '@logibtp/document';
import { texteSolde } from './solde-commande.js';
import { ETAPE_TRANSFORMATION, TYPE_DOCUMENT, TYPES_ARC } from '../codes.js';

// Réception d'une commande fournisseur (campagne T1223c, lot 17) : résumé lisible du reçu sous les totaux de l'entête,
// et excédent d'une réception signalé dans la fenêtre Transformer, avant la création.

/** Nombre de lignes à recevoir affichées sous les totaux ; les autres restent dans l'infobulle. */
const LIGNES_VISIBLES = 3;

/**
 * Reçu validé et reste à recevoir d'une étape du suivi (B1226B-N7) : les pièces en brouillon (réception, ou retour qui
 * compte en moins) n'ont encore rien reçu ni rendu ; leur quantité est donnée à part. reliquat : reste, brouillons compris.
 */
export function recuValide(e) {
  const brouillon = Dz(e.brouillons);
  const reliquat = e.reliquat ?? e.reste;
  if (brouillon.isZero()) return { recu: e.transforme, reste: reliquat };
  return { recu: Dz(e.transforme).minus(brouillon).toString(), reste: Dz(reliquat).plus(brouillon).toString(), brouillon: brouillon.toString(), reliquat };
}

/**
 * Montant engagé d'une commande dont des lignes sont soldées (B1226B-M24) : la pièce garde son montant, ce qui ne viendra
 * pas n'est plus engagé. { solde, engage } HT (Decimal) ; null si rien n'est soldé.
 */
export function engagement(suivi, lignes = []) {
  const parId = new Map(lignes.map((l) => [l.lig_id, l]));
  let solde = D(0);
  let total = D(0);
  for (const s of suivi ?? []) {
    const montant = Dz(parId.get(s.lig_id)?.lig_montant_ht);
    total = total.plus(montant);
    const e = (s.etapes ?? []).find((x) => x.etape === ETAPE_TRANSFORMATION.RECEPTION);
    if (e && !Dz(e.solde).isZero() && !Dz(s.qte).isZero()) solde = solde.plus(montant.times(Dz(e.solde)).dividedBy(D(s.qte)));
  }
  solde = solde.toDecimalPlaces(2);
  return solde.isZero() ? null : { solde, engage: total.minus(solde) };
}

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
    const q = recuValide(e);
    const reste = Number(q.reste);
    const excedent = reste < 0;
    return [{
      aRecevoir: reste > 0,
      texte: texte(excedent ? 'document_btp.page.receptions.ligne_excedent' : 'document_btp.page.receptions.ligne', {
        ligne: s.numerotation ?? l?.lig_numerotation ?? '', recu: formatNombre(q.recu, precision), commande: formatNombre(s.qte, precision),
        unite: l?.lig_unt_code ?? '', reste: formatNombre(Math.abs(reste), precision),
      }).replace(/\s+/g, ' ').trim() + (q.brouillon ? ` · ${texte('document_btp.editeur.recu_brouillon', { quantite: formatNombre(q.brouillon, precision) })}` : '') + (s.solde_manuel ? ` · ${texteSolde(s.solde_manuel)}` : ''),
      soldee: Boolean(s.solde_manuel),
      // Soldée avant d'être toute reçue : « Tout est reçu » serait faux (B1226B-M24).
      manquante: Dz(q.recu).abs().lt(Dz(s.qte).abs()),
    }];
  });
  if (!suivies.length) return null;
  const attente = suivies.filter((x) => x.aRecevoir);
  const visibles = attente.slice(0, LIGNES_VISIBLES).map((x) => x.texte);
  if (attente.length > visibles.length) visibles.push(pluriel('document_btp.page.receptions.autres', attente.length - visibles.length));
  const soldees = suivies.filter((x) => x.soldee).length;
  if (soldees) visibles.push(pluriel('document_btp.page.receptions.soldees', soldees));
  const eng = engagement(suivi, lignes);
  if (eng) visibles.push(texte('document_btp.page.receptions.engage', { engage: formatNombre(eng.engage, 2), solde: formatNombre(eng.solde, 2) }));
  const manquantes = suivies.filter((x) => x.manquante).length;
  return {
    titre: attente.length ? pluriel('document_btp.page.receptions.a_recevoir', attente.length, { nombre: attente.length, total: suivies.length })
      : manquantes ? pluriel('document_btp.page.receptions.close_manquantes', manquantes, { nombre: manquantes, total: suivies.length })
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
