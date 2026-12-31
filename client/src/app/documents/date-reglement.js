import { texte } from '@logibtp/socle/dictionnaire';
import { aujourdhui } from '@logibtp/socle';
import { confirmer, formatDate } from '@logibtp/socle/ui';

/**
 * Règlement daté après aujourd'hui (date du poste) : permis (chèque ou virement saisi d'avance), après confirmation qui
 * cite la date (T1231a, M5, Q5 = a). Vrai : continuer.
 */
export async function confirmerDateReglement(date, { jour = aujourdhui(), demander = confirmer } = {}) {
  if (!date || date <= jour) return true;
  return demander(texte('reglements_btp.messages.date_future', { date: formatDate(date) }));
}
