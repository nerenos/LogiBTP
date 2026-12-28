// Indices d'un document (B1226B, M8, M9, M45) : version remplacée par un nouvel indice, et mention d'une pièce « Envoyé »
// que LogiBTP n'a pas envoyée (marquée à la main, ou validée quand la validation valait envoi).

import { STATUT_DOCUMENT } from '@logibtp/document';
import { ETAT_LISTE_DOCUMENT, PASTILLES_ETAT_DOCUMENT } from '../codes.js';
import { texte, texteHtml } from '@logibtp/socle/dictionnaire';

/**
 * Version remplacée par un nouvel indice : ancienne version d'une pièce dévalidée (REMPLACE), ou pièce validée qui n'est
 * plus l'indice de référence de son groupe (révision d'une situation). Même règle que v_document_valable.
 */
export function versionRemplacee(document, codeStatut) {
  if (codeStatut === STATUT_DOCUMENT.REMPLACE) return true;
  return Boolean(document?.ent_id > 0 && document.ent_verrouille && document.ent_is_reference === false && codeStatut !== STATUT_DOCUMENT.ANNULE);
}

/** États affichés par la liste sans être des statuts (v_liste_documents.etat). */
const ETATS_CALCULES = [ETAT_LISTE_DOCUMENT.LIVREE_PARTIEL, ETAT_LISTE_DOCUMENT.PAYE_RETENUE, ETAT_LISTE_DOCUMENT.EXPIRE, ETAT_LISTE_DOCUMENT.REFUSE];

/**
 * Statuts de la définition tels que l'entête les affiche pour cette pièce (B1226B-M45, M46) : « Remplacé » pour une version
 * remplacée restée « Validé », « Avoir d'annulation » pour l'avoir validé qui annule une facture (statut ANNULE : il se
 * compense avec elle, ce n'est pas lui qui est annulé). États que la liste calcule (B1227B-M1 : livrée en partie, retenue
 * due, expiré, refusé) : `etat`, lu avec la pièce. Le code du statut ne change pas.
 */
export function statutsAffiches(statuts, document, etat = null) {
  const calcule = ETATS_CALCULES.includes(etat) ? PASTILLES_ETAT_DOCUMENT.find((p) => p.valeur === etat) : null;
  return (statuts ?? []).map((s) => {
    if (!document || s.std_id !== document.ent_std_id) return s;
    if (s.std_code === STATUT_DOCUMENT.ANNULE && document.ent_nature_avoir === 'ANNULATION') return { ...s, std_libelle: texte('document_btp.page.indices.statut_avoir'), teinte: 'termine' };
    if (s.std_code !== STATUT_DOCUMENT.REMPLACE && versionRemplacee(document, s.std_code)) return { ...s, std_libelle: texte('document_btp.page.indices.statut_remplace'), teinte: 'barre' };
    if (calcule) return { ...s, std_libelle: calcule.libelle, teinte: calcule.teinte };
    return s;
  });
}

/** Avant d'imprimer ou d'envoyer une version remplacée : confirmation (vrai : continuer). */
export async function confirmerVersionRemplacee({ document, statut, action, confirmer }) {
  if (!versionRemplacee(document, statut)) return true;
  return confirmer(texte(`document_btp.page.indices.${action}`, { numero: document.ent_numero ?? '', indice: document.ent_indice ?? '' }));
}

/**
 * Pièce « Envoyé » sans courriel parti de LogiBTP ni facture électronique : mention sous l'entête (lue une fois par version
 * de la pièce). envois(id) : courriels envoyés de la pièce ; envoyeeFe : facture électronique partie.
 */
export async function rendreMentionEnvoi(page, { zone, statut, moduleActif, envois, envoyeeFe = async () => false }) {
  if (!zone) return;
  const d = page.editeur?.saisie.document;
  const cle = moduleActif && d?.ent_id > 0 && statut === STATUT_DOCUMENT.ENVOYE ? `${d.ent_id}-${d.ent_version}` : null;
  if (cle !== null && page.mentionEnvoiCle === cle) return;
  page.mentionEnvoiCle = cle;
  zone.hidden = true;
  if (cle === null) return;
  // Courriels illisibles (droit, hors ligne) : rien n'est affirmé.
  const [liste, fe] = await Promise.all([envois(d.ent_id).catch(() => null), envoyeeFe(d.ent_id).catch(() => true)]);
  if (page.mentionEnvoiCle !== cle || !liste || liste.length || fe) return;
  zone.innerHTML = `<span class="aide" data-jamais-envoyee>${texteHtml('document_btp.page.indices.jamais_envoyee')}</span>`;
  zone.hidden = false;
}
