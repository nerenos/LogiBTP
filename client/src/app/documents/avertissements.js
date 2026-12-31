import { texte, texteHtml, pluriel } from '@logibtp/socle/dictionnaire';
import { D, Dz } from '@logibtp/socle';
import { api } from '../api.js';
import { confirmer, echapper, formatDate, formatNombre } from '@logibtp/socle/ui';
import { AVERTISSEMENT_DOCUMENT, estFamilleAchat, TL } from '@logibtp/document';
import { TYPE_DOCUMENT } from '../codes.js';
import { margeHtml } from './marge-affichee.js';

/**
 * Avertissements du serveur gardés dans les notifications de la page (enregistrement et ouverture) : la quantité au-delà
 * du reste, que le moteur ne sait pas calculer.
 */
export const depassementsServeur = (liste) => (liste ?? []).filter((m) => m.code === AVERTISSEMENT_DOCUMENT.QUANTITE_DEPASSEE);

/**
 * Avertissements de gestion avant une action (CONCEPTION-REGLES-DOCUMENTS.md, lot 6) : VALIDER (total nul, référence
 * externe en double, quantité dépassée, remise, marge, encours, prix d'achat) ou TRANSFORMER (validité dépassée,
 * document rejeté). Rien à signaler, ou contrôle indisponible : on poursuit ; sinon l'utilisateur choisit.
 * marge : marge nette rappelée au-dessus des avertissements (margeAffichee) ; la fenêtre s'ouvre alors toujours.
 * resume : lignes de texte rappelées en tête (pièce d'achat : tiers, montant HT, effet de la validation, T1223a lot 11) ;
 * la fenêtre s'ouvre alors toujours. complement : { html, construire(fenetre) }, choix ajouté sous le rappel.
 */
export async function confirmerAvertissements(entId, action, verbe, { marge = null, precision = 2, resume = null, complement = null } = {}) {
  let liste = [];
  const toujours = Boolean(marge || resume?.length || complement);
  try {
    liste = await api.avertissements(entId, action);
  } catch {
    if (!toujours) return true;
  }
  if (margePerdue(marge) && !(liste ?? []).some((m) => m.code === 'MARGE_MIN')) {
    liste = [...(liste ?? []), { message: texte(marge.marge.lt(0) ? 'documents_btp.avertissements.marge_negative' : 'documents_btp.avertissements.marge_nulle') }];
  }
  const rappel = (resume?.length ? `<ul class="dialogue-message">${resume.map((t) => `<li>${echapper(t)}</li>`).join('')}</ul>` : '')
    + (marge ? `<p class="dialogue-message">${texteHtml('document_btp.panneaux.marge_nette')} : <strong>${margeHtml(marge, precision)}</strong></p>` : '')
    + (complement?.html ?? '');
  const construire = complement?.construire;
  if (!liste?.length) return toujours ? await confirmer('', { titre: texte('documents_btp.avertissements.confirmation', { verbe }), html: rappel, ok: verbe, construire }) : true;
  // Un élément par point (I5), titre « n points à vérifier ».
  return await confirmer('', {
    titre: pluriel('documents_btp.avertissements.points', liste.length, { nombre: liste.length }),
    html: `${rappel}<ul class="liste-avertissements">${liste.map((m) => `<li>${echapper(m.message)}</li>`).join('')}</ul>
      <p class="dialogue-message">${texteHtml('documents_btp.avertissements.question', { verbe })}</p>`,
    ok: verbe, construire,
  });
}

/** Case « Envoyer plus tard » de la fenêtre de validation d'une facture électronique ; surChoix(coché) à chaque clic. */
export function complementEnvoiDiffere(differee, surChoix) {
  return {
    html: `<p><label class="coche"><input type="checkbox" data-fe-differe${differee ? ' checked' : ''}> ${texteHtml('document_btp.panneaux.fe_differe')}</label></p>`,
    construire: (d) => d.querySelector('[data-fe-differe]').addEventListener('change', (e) => surChoix(e.target.checked)),
  };
}

/**
 * Vente sans marge nette (nulle ou négative) alors qu'elle a un prix (T1223d, Q17) : point à vérifier, pour qui voit la
 * marge (droit VALIDER : margeAffichee). Marge incalculable (lignes sans prix d'achat) ou sans total vendu : non signalée.
 */
const margePerdue = (marge) => Boolean(marge) && !marge.sansPa && marge.taux !== null && marge.marge.lte(0);

/** Fonctions d'intervenant qui portent le tiers d'une pièce d'achat ou de sous-traitance. */
const FONCTIONS_FOURNISSEUR = ['FOURNISSEUR', 'SOUS_TRAITANT'];

/**
 * Nom du tiers d'une pièce d'achat (T1223d, S8-1) : intervenant du tiers de l'entête (identifiants comparés en nombre :
 * l'un peut venir en texte), sinon intervenant fournisseur ou sous-traitant quand l'entête n'a pas de tiers. Une pièce
 * créée par une consultation a un tiers sans intervenant : `lire(id)` donne alors son nom (annuaire). '' si inconnu.
 */
export async function nomTiersAchat(document, lire = async () => null) {
  const id = Number(document.ent_tiers_id) || null;
  const l = document.ent_intervenants ?? [];
  const x = id ? l.find((i) => Number(i.per_id) === id && i.tiers) : l.find((i) => FONCTIONS_FOURNISSEUR.includes(i.fonction) && i.tiers);
  if (x) return x.tiers;
  // Annuaire hors d'atteinte : la fenêtre s'ouvre sans le nom.
  return (id ? await lire(id).catch(() => null) : null) ?? '';
}

/**
 * Rappel de la validation d'une pièce d'achat ou de sous-traitance (T1223a, lot 11, Q24) : fournisseur, chantier (s'il y
 * en a un), montants HT et TTC, et effet de la validation (commande : transmise au fournisseur) ; sans la marge. Autre
 * famille : null. consommeSurChantier : pièce rattachée à un chantier qui ne tient pas de stock.
 */
export function resumeValidationAchat({ famille, code, tiers, chantier = null, totalHt, totalTtc = null, netAPayer = null, sansPrix = 0, precision = 2, consommeSurChantier = false }) {
  if (!estFamilleAchat(famille)) return null;
  // Réception livrée sur un chantier qui ne tient pas de stock : consommée sur place (B1225B, M21).
  const effet = consommeSurChantier && code === TYPE_DOCUMENT.A_RECEPTION ? 'effet_A_RECEPTION_chantier'
    : EFFETS_VALIDATION_ACHAT.includes(code) ? `effet_${code}` : 'effet';
  return [
    texte('documents_btp.avertissements.achat.tiers', { tiers: tiers || texte('documents_btp.avertissements.achat.sans_tiers') }),
    ...(chantier ? [texte('documents_btp.avertissements.achat.chantier', { chantier })] : []),
    texte('documents_btp.avertissements.achat.montant', { montant: formatNombre(totalHt ?? 0, precision) }),
    ...(totalTtc === null || totalTtc === undefined ? [] : [texte('documents_btp.avertissements.achat.montant_ttc', { montant: formatNombre(totalTtc, precision) })]),
    // Retenue, acomptes… : net différent du TTC rappelé ; lignes sans prix signalées (B1226A-M12).
    ...(netAPayer === null || netAPayer === undefined || totalTtc === null || totalTtc === undefined || Dz(netAPayer).equals(Dz(totalTtc)) ? []
      : [texte('documents_btp.avertissements.achat.net', { montant: formatNombre(netAPayer, precision) })]),
    ...(sansPrix ? [pluriel('documents_btp.avertissements.achat.sans_prix', sansPrix, { nombre: sansPrix })] : []),
    texte(`documents_btp.avertissements.achat.${effet}`),
  ];
}

/** Lignes de prix de premier niveau (élément, ouvrage) à montant nul : rappelées à la validation d'un achat. */
export function lignesSansPrix(lignes = []) {
  return lignes.filter((l) => (l.lig_tyl_id === TL.ELEMENT || l.lig_tyl_id === TL.OUVRAGE) && !l.lig_parent_id && Dz(l.lig_montant_ht).isZero()).length;
}

/** Types d'ordre dont la validation a un effet propre décrit (demandes d'achat et d'approvisionnement). */
const EFFETS_VALIDATION_ORDRE = Object.freeze([TYPE_DOCUMENT.E_DAC, TYPE_DOCUMENT.E_DAP]);

/**
 * Rappel de la validation d'un ordre d'exécution ou d'une demande (T1223d, S11-5) : chantier, nombre de lignes (un
 * ouvrage compte pour une, ses composantes non), date de besoin, et ce que la validation change.
 */
export function resumeValidationOrdre({ code, chantier = null, lignes = [], besoin = null }) {
  const t = (cle, params) => texte(`documents_btp.avertissements.ordre.${cle}`, params);
  const ouvrages = new Set(lignes.filter((l) => l.lig_tyl_id === TL.OUVRAGE).map((l) => l.lig_id));
  const nombre = lignes.filter((l) => (l.lig_tyl_id === TL.OUVRAGE || l.lig_tyl_id === TL.ELEMENT) && !ouvrages.has(l.lig_parent_id)).length;
  return [
    chantier ? t('chantier', { chantier }) : t('sans_chantier'),
    nombre ? pluriel('documents_btp.avertissements.ordre.lignes', nombre, { nombre }) : t('aucune_ligne'),
    ...(besoin ? [t('besoin', { date: formatDate(besoin) })] : []),
    t(EFFETS_VALIDATION_ORDRE.includes(code) ? `effet_${code}` : 'effet'),
    t('figee'),
  ];
}

/**
 * Rappel de la validation d'une situation ou d'une facture d'avancement (T1223c, lot 8, Q7) : marché, numéro et montants
 * du résultat du moteur (situation : cumul, déjà facturé, reste ; facture : période, TVA, TTC, retenue, acompte déduit, net à payer) ;
 * sans la marge. Autre type : null.
 * document : entête calculée ; situation : bloc du moteur (precedent, periode) ; retenue : montant retenu
 * (positif) ; acompte : déductions d'acompte du pied (positif).
 */
export function resumeValidationAvancement({ code, document: d, situation = null, client = null, marche = null, rang = null, retenuePct = null, retenue = null, acompte = null, acompteHt = null, precision = 2 }) {
  const estSituation = code === TYPE_DOCUMENT.V_SITUATION;
  if (!estSituation && code !== TYPE_DOCUMENT.V_FACTURE_AVT) return null;
  const t = (cle, params) => texte(`documents_btp.avertissements.avancement.${cle}`, params);
  const montant = (cle, v) => t(cle, { montant: formatNombre(v ?? 0, precision) });
  const taux = Number(retenuePct) > 0 ? formatNombre(retenuePct, 2) : null;
  const lignes = [];
  if (client) lignes.push(t('client', { client }));
  if (marche) lignes.push(t('marche', { marche }));
  if (estSituation) {
    lignes.push(rang ? t('numero', { rang }) : t('numero_provisoire'), montant('cumul', d.ent_total_ht));
    if (situation) lignes.push(montant('deja_facture', situation.precedent), montant('reste', situation.periode));
    if (taux) lignes.push(t('retenue_situation', { taux }));
  } else {
    // Acompte déduit en HT : la période, l'acompte, puis le HT de la pièce (B1226B-M12 : la période s'affichait acompte déduit).
    const deduit = !D(acompteHt ?? 0).isZero();
    if (deduit) lignes.push(montant('periode', D(d.ent_total_ht ?? 0).plus(D(acompteHt)).toString()), montant('acompte', acompteHt), montant('ht_net', d.ent_total_ht));
    else lignes.push(montant('periode', d.ent_total_ht));
    lignes.push(montant('tva', d.ent_total_tva), montant('ttc', d.ent_total_ttc));
    if (!D(retenue ?? 0).isZero()) lignes.push(taux ? t('retenue_taux', { taux, montant: formatNombre(retenue, precision) }) : montant('retenue', retenue));
    if (!deduit && !D(acompte ?? 0).isZero()) lignes.push(montant('acompte', acompte));
    lignes.push(montant('net', d.ent_net_a_payer));
  }
  return lignes;
}

/** Déductions d'acompte posées par le serveur au pied d'une facture d'avancement (lignes système « A… » de Acomptes.cs) : montant positif. */
export const acompteDeduit = (lignes, { horsTaxe = false } = {}) => (lignes ?? [])
  .filter((l) => String(l.lig_proprietes?.poste_marche ?? '').startsWith('A') && !(horsTaxe && l.lig_tyl_id === TL.PIED_TTC))
  .reduce((t, l) => t.minus(D(l.lig_montant_ht ?? 0)), D(0)).toString();

/** Types d'achat dont la validation a un effet propre décrit (sinon l'effet générique). */
const EFFETS_VALIDATION_ACHAT = Object.freeze([TYPE_DOCUMENT.A_COMMANDE, TYPE_DOCUMENT.T_COMMANDE, TYPE_DOCUMENT.A_RECEPTION, TYPE_DOCUMENT.A_FACTURE]);
