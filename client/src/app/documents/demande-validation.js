import { texte, icone } from '@logibtp/socle/dictionnaire';
import { ACTION_DROIT } from '@logibtp/socle';
import { alerter, confirmer, formatDateHeure, formatNombre } from '@logibtp/socle/ui';
import { construire } from '@logibtp/navigation';
import { NATURE_NOTE, LONGUEUR_OBJET } from '@logibtp/crm';
import { api } from '../api.js';
import { ERREUR_RECEPTION, ERREUR_VALIDATION, MODULE_FACULTATIF, TYPE_NOTE } from '../codes.js';

// « Demander la validation » (plan usage-t1222a, lot 12) : sans le droit VALIDER sur le type de la pièce, une tâche du
// CRM préremplie, à prendre par un service, remplace « Valider » (ou « Approuver », même route et même droit).

/** Bandeau « en attente de validation » d'un brouillon dont la demande est ouverte (B1228A). */
export function rendreValidationDemandee(page, zone) {
  if (!zone) return;
  const demande = page.editeur?.saisie.document.ent_verrouille ? null : page.validationDemandee;
  zone.hidden = !demande;
  if (!demande) return zone.replaceChildren();
  const date = formatDateHeure(demande.le);
  zone.textContent = demande.attend
    ? texte('document_btp.page.demande_validation.en_attente_de', { date, attend: demande.attend })
    : texte('document_btp.page.demande_validation.en_attente', { date });
  return undefined;
}

/** Délai proposé pour la validation, en jours. */
const DELAI_VALIDATION = 2;

/** Droit de valider le type ; définition sans droits (gardée hors ligne) : oui, le serveur contrôle. */
export const peutValider = (definition) => !definition?.droits || definition.droits.includes(ACTION_DROIT.VALIDER);

/** Une tâche de demande peut être créée : module CRM actif et droit d'y créer. */
const demandePossible = (app) => app.moduleActif(MODULE_FACULTATIF.CRM) && app.peut('crm', ACTION_DROIT.CREER);

/**
 * Refus de la validation qu'une demande peut lever (campagne T1223c, lot 6) : réception au-delà de la commande pour un
 * magasinier. Propose la tâche préremplie ; false si le refus n'est pas de ceux-là (l'appelant l'affiche).
 */
export async function proposerDemandeApresRefus(app, erreur, piece) {
  // Limite de montant dépassée : le serveur a déjà créé la demande, ce n'est pas une erreur de saisie (B1228A).
  if (erreur?.code === ERREUR_VALIDATION.MONTANT && app.moduleActif(MODULE_FACULTATIF.CRM)) {
    await alerter(erreur.message, { titre: texte('document_btp.page.demande_validation.transmise') });
    return true;
  }
  if (erreur?.code !== ERREUR_RECEPTION.DEPASSEE_MAGASINIER || !demandePossible(app)) return false;
  if (await confirmer(texte('document_btp.page.demande_validation.apres_refus', { refus: erreur.message }),
    { ok: texte('document_btp.page.demande_validation.demander') })) {
    app.naviguer(urlDemandeValidation(piece), { nouvelleFenetre: true });
  }
  return true;
}

/**
 * Boutons de la validation : { valider, demander, active }. La demande porte sur une pièce modifiable et enregistrée
 * sur le serveur ; elle est désactivée quand il est injoignable (une note n'a pas de file hors ligne).
 */
export function etatValidation(app, { definition, document, modifiable }) {
  const valider = peutValider(definition);
  const demander = !valider && modifiable && document.ent_id > 0 && demandePossible(app);
  return { valider, demander, active: demander && !app.apiPerdue };
}

/**
 * Transformation d'un brouillon (campagnes T1223a, lot 8, et T1223d, plan 3, lot 7) : seule une pièce validée se
 * transforme. Avec le droit, il faut valider d'abord ; sans lui, la demande de validation est proposée, ou ce qui manque
 * est nommé. demander : action de l'écran (la page document enregistre avant) ; par défaut, ouvre la tâche préremplie.
 */
export async function refuserBrouillon(app, { definition, document, totalHt, modifiable = !document.ent_verrouille, demander = null }) {
  const etat = etatValidation(app, { definition, document, modifiable });
  const type = definition?.type?.tyd_libelle ?? texte('document_btp.page.document');
  if (etat.valider) { app.message(texte('document_btp.page.transformer_brouillon.valider'), 'avertissement'); return; }
  if (!etat.demander) { app.message(texte('document_btp.page.transformer_brouillon.sans_droit', { type }), 'avertissement'); return; }
  if (!await confirmer(texte('document_btp.page.transformer_brouillon.demander', { type }),
    { titre: texte('document_btp.page.actions.transformer'), ok: texte('document_btp.page.actions.demander_validation', { icone: icone('document_btp_demander_validation') }) })) return;
  if (demander) { await demander(); return; }
  if (!etat.active) { app.message(texte('document_btp.page.demande_validation.hors_ligne'), 'avertissement'); return; }
  app.naviguer(urlDemandeValidation({ document, type: definition.type, totalHt: totalHt ?? document.ent_total_ht }), { nouvelleFenetre: true });
}

/**
 * Action « Nouvel indice » d'une pièce validée en vigueur (campagne T1223d, Q10) : { devalider } avec le droit, sinon
 * { demander } une tâche à ceux qui dévalident ce type. Pièce comptable : pas de demande, elle s'annule par avoir.
 */
export function etatNouvelIndice(app, { definition, document, enVigueur }) {
  const droits = definition?.droits ?? [];
  const validee = Boolean(document.ent_verrouille) && enVigueur;
  const devalider = validee && (droits.includes(ACTION_DROIT.DEVALIDER) || droits.includes(ACTION_DROIT.FORCER));
  const demander = validee && !devalider && document.ent_id > 0 && !definition?.type?.tyd_numerotation_continue && demandePossible(app);
  return { devalider, demander, active: demander && !app.apiPerdue };
}

/**
 * Adresse de la note préremplie, rattachée au groupe d'indices de la pièce ; rien n'est créé avant « Enregistrer ». Type
 * de note VALIDATION (terminée à la validation de la pièce) ; service, responsable et destinataires sont donnés par le serveur à
 * l'ouverture de la note (`demande_document` ; campagne T1223d, plan 1, lot 3). nouvelIndice : demande de dévalidation.
 */
export function urlDemandeValidation({ document: d, type, totalHt, nouvelIndice = false }, maintenant = new Date()) {
  const echeance = new Date(maintenant);
  echeance.setDate(echeance.getDate() + DELAI_VALIDATION);
  const objet = texte(`document_btp.page.demande_validation.${nouvelIndice ? 'objet_indice' : 'objet'}`, {
    type: type?.tyd_libelle ?? texte('document_btp.page.document'), numero: d.ent_numero ?? d.ent_id,
    montant: formatNombre(totalHt ?? 0, d.ent_precision_montant ?? 2),
  });
  return construire('/crm/note/nouveau', {}, {
    nature: NATURE_NOTE.TACHE, type_element: 'document', id_element: d.ent_groupe_id ?? d.ent_id,
    objet: objet.slice(0, LONGUEUR_OBJET), srv: d.ent_srv_id, echeance: echeance.toISOString(), a_prendre: 1,
    type: TYPE_NOTE.VALIDATION, demande_document: d.ent_id,
  });
}

/**
 * Demande d'un nouvel indice : qui la traitera et ce qui suivra sont dits avant d'ouvrir la note (B1226B-M7). Demande déjà
 * ouverte sur la pièce : dite aussi. Chaîne illisible : la note s'ouvre quand même, elle la relit.
 */
export async function demanderNouvelIndice(app, piece) {
  const cles = 'document_btp.page.demande_validation';
  const chaine = await api.demandeValidation(piece.document.ent_id).catch(() => null);
  const personnes = [chaine?.responsable, ...(chaine?.destinataires ?? [])].filter(Boolean).map((p) => p.libelle);
  const message = [
    texte(personnes.length ? `${cles}.indice_pour` : `${cles}.indice_personne`, { personnes: personnes.join(', ') }),
    texte(`${cles}.indice_suite`),
    chaine?.en_cours ? texte(`${cles}.indice_en_cours`, { objet: chaine.en_cours.objet }) : '',
  ].filter(Boolean).join('\n\n');
  if (!await confirmer(message, { titre: texte(`${cles}.indice_titre`), ok: texte(`${cles}.indice_ouvrir`) })) return false;
  app.naviguer(urlDemandeValidation({ ...piece, nouvelIndice: true }), { nouvelleFenetre: true });
  return true;
}
