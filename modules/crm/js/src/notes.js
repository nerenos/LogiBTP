// Notes du CRM (ANALYSE-MODULE-CRM.md, § 2.3, C2 à C17, C24, C28), contrôle répliqué dans ReglesNote.cs
// (jeu modules/crm/tests/cas/01_note.json).
//
// Une note est une action, un message ou une tâche. Une tâche a un responsable (individu) ou un service qui la prendra,
// et une échéance ; un message a au moins un destinataire, sauf une réponse dans un fil. Une note privée ou de données
// personnelles (RGPD) ne paraît jamais dans le fil d'actualité.
import { texte, icone, textesParCode } from '@logibtp/socle/dictionnaire';
import { NATURE_NOTE, ETAT_NOTE } from './codes.js';

export const NATURES_NOTE = [
  { valeur: NATURE_NOTE.ACTION, libelle: texte('crm.natures_note.ACTION'), icone: icone('crm_action') },
  { valeur: NATURE_NOTE.MESSAGE, libelle: texte('crm.natures_note.MESSAGE'), icone: icone('crm_message') },
  { valeur: NATURE_NOTE.TACHE, libelle: texte('crm.natures_note.TACHE'), icone: icone('crm_tache') },
];

export const ETATS_NOTE = [
  { valeur: ETAT_NOTE.A_FAIRE, libelle: texte('crm.etats_note.A_FAIRE') },
  { valeur: ETAT_NOTE.EN_COURS, libelle: texte('crm.etats_note.EN_COURS') },
  { valeur: ETAT_NOTE.TERMINE, libelle: texte('crm.etats_note.TERMINE') },
  { valeur: ETAT_NOTE.MEMO, libelle: texte('crm.etats_note.MEMO') },
  { valeur: ETAT_NOTE.ANNULEE, libelle: texte('crm.etats_note.ANNULEE') },
];

/** États qui sortent une note des listes de travail et des rappels. */
export const ETATS_CLOS = [ETAT_NOTE.TERMINE, ETAT_NOTE.MEMO, ETAT_NOTE.ANNULEE];

export const LONGUEUR_OBJET = 200;

const vide = (v) => v === null || v === undefined || String(v).trim() === '';

/**
 * Erreurs d'une note (codes, dans cet ordre) : NOTE_NATURE, NOTE_ETAT, NOTE_OBJET, NOTE_RESPONSABLE, NOTE_ECHEANCE,
 * NOTE_DESTINATAIRE, NOTE_PRIVEE_FIL, NOTE_RGPD_FIL, NOTE_FIN (la fin d'un rendez-vous suit son début, l'échéance).
 * note : { nature, etat, objet, responsable_id, srv_id, echeance, fin, destinataires: [ind_id], parent_id, prive, rgpd, dans_fil }.
 */
export function controlerNote(note) {
  const erreurs = [];
  if (!NATURES_NOTE.some((n) => n.valeur === note.nature)) erreurs.push('NOTE_NATURE');
  if (!ETATS_NOTE.some((e) => e.valeur === note.etat)) erreurs.push('NOTE_ETAT');
  if (vide(note.objet) || String(note.objet).trim().length > LONGUEUR_OBJET) erreurs.push('NOTE_OBJET');
  if (note.nature === NATURE_NOTE.TACHE) {
    if (vide(note.responsable_id) && vide(note.srv_id)) erreurs.push('NOTE_RESPONSABLE');
    if (vide(note.echeance)) erreurs.push('NOTE_ECHEANCE');
  }
  if (note.nature === NATURE_NOTE.MESSAGE && vide(note.parent_id) && !(note.destinataires ?? []).length) erreurs.push('NOTE_DESTINATAIRE');
  if (note.dans_fil && note.prive) erreurs.push('NOTE_PRIVEE_FIL');
  if (note.dans_fil && note.rgpd) erreurs.push('NOTE_RGPD_FIL');
  if (!vide(note.fin) && (vide(note.echeance) || new Date(note.fin) <= new Date(note.echeance))) erreurs.push('NOTE_FIN');
  return erreurs;
}

/** Libellés des erreurs de controlerNote. */
const messagesNote = textesParCode('crm.notes.erreurs', ['NOTE_NATURE', 'NOTE_ETAT', 'NOTE_RESPONSABLE', 'NOTE_ECHEANCE', 'NOTE_DESTINATAIRE', 'NOTE_PRIVEE_FIL', 'NOTE_RGPD_FIL', 'NOTE_FIN']);
export const MESSAGES_NOTE = Object.freeze(Object.defineProperties({}, {
  ...Object.getOwnPropertyDescriptors(messagesNote),
  NOTE_OBJET: { enumerable: true, get: () => texte('crm.notes.erreurs.NOTE_OBJET', { longueur: LONGUEUR_OBJET }) },
}));
