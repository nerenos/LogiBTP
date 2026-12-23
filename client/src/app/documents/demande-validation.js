import { texte } from '@logibtp/socle/dictionnaire';
import { ACTION_DROIT } from '@logibtp/socle';
import { confirmer, formatNombre } from '@logibtp/socle/ui';
import { construire } from '@logibtp/navigation';
import { NATURE_NOTE, LONGUEUR_OBJET } from '@logibtp/crm';
import { ERREUR_RECEPTION, MODULE_FACULTATIF, TYPE_NOTE } from '../codes.js';
import { RESPONSABLE_DU_SERVICE } from '../crm/crm.js';

// « Demander la validation » (plan usage-t1222a, lot 12) : sans le droit VALIDER sur le type de la pièce, une tâche du
// CRM préremplie, à prendre par un service, remplace « Valider » (ou « Approuver », même route et même droit).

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
 * Adresse de la note préremplie, rattachée au groupe d'indices de la pièce ; rien n'est créé avant « Enregistrer ». Type
 * de note VALIDATION (terminée à la validation de la pièce) ; confiée au responsable du service de la pièce s'il en a
 * un, sinon à prendre par le service (campagne T1223a, lot 8). Pièce sans service : service et responsable du
 * demandeur, résolus à l'ouverture de la note (campagne T1223c, lot 10).
 */
export function urlDemandeValidation({ document: d, type, totalHt }, maintenant = new Date()) {
  const echeance = new Date(maintenant);
  echeance.setDate(echeance.getDate() + DELAI_VALIDATION);
  const objet = texte('document_btp.page.demande_validation.objet', {
    type: type?.tyd_libelle ?? texte('document_btp.page.document'), numero: d.ent_numero ?? d.ent_id,
    montant: formatNombre(totalHt ?? 0, d.ent_precision_montant ?? 2),
  });
  return construire('/crm/note/nouveau', {}, {
    nature: NATURE_NOTE.TACHE, type_element: 'document', id_element: d.ent_groupe_id ?? d.ent_id,
    objet: objet.slice(0, LONGUEUR_OBJET), srv: d.ent_srv_id, echeance: echeance.toISOString(), a_prendre: 1,
    type: TYPE_NOTE.VALIDATION, responsable: RESPONSABLE_DU_SERVICE,
  });
}
