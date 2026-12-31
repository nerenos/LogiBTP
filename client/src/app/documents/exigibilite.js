import { Dz } from '@logibtp/socle';
import { texteHtml } from '@logibtp/socle/dictionnaire';
import { formatNombre } from '@logibtp/socle/ui';

/**
 * Exigibilité d'une échéance ouverte (module Règlements) : une retenue de garantie n'est due qu'à sa date de libération,
 * ou pour sa part cautionnée (exigible avec la pièce).
 */
const NATURE_RETENUE = 'RETENUE';

/** Échéance proposée à la répartition ({ id, date, reste }) ; null pour une retenue non exigible. */
export function aRepartir(e) {
  if (e.nature !== NATURE_RETENUE) return { id: e.id, date: e.date, reste: e.reste };
  if (!Dz(e.exigible_caution ?? 0).isZero()) return { id: e.id, date: e.date ?? e.date_piece, reste: e.exigible_caution };
  return e.date ? { id: e.id, date: e.date, reste: e.reste } : null;
}

/** Part du reste des retenues qui n'est pas exigible (retenue sans date de libération, hors part cautionnée). */
export const retenueNonExigible = (echeances) => echeances
  .filter((e) => e.nature === NATURE_RETENUE && !e.date)
  .reduce((t, e) => t.plus(Dz(e.reste ?? 0).minus(Dz(e.exigible_caution ?? 0))), Dz(0))
  .toString();

/** Mention « payé par le client » d'une échéance (paiement direct ou délégation acceptés, B1226B-N8), sinon ''. */
export const mentionPriseEnCharge = (e) => (!e || Dz(e.prise_en_charge ?? 0).isZero() ? ''
  : `<br><small class="aide">${texteHtml('reglements_btp.paye_par_client', { montant: formatNombre(e.prise_en_charge, 2) })}</small>`);

/** Pastille « En litige » d'une échéance (pièce contestée : paiement refusé), motif en infobulle. */
export const mentionLitige = (e) => (e.litige
  ? ` <strong class="mention-litige" data-litige title="${texteHtml('reglements_btp.en_litige_aide', { motif: e.litige })}">${texteHtml('reglements_btp.en_litige')}</strong>`
  : '');
