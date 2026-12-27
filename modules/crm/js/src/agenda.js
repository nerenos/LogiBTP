// Agenda du CRM (campagne B1227A, M10) : jours affichés d'une journée ou d'une semaine et notes datées réparties par
// jour. Une note a une échéance ; un rendez-vous a en plus une fin (l'échéance en est le début). Jours civils locaux
// « AAAA-MM-JJ ». Affichage seulement : la période lue est bornée par le serveur (`ServiceCrm.Agenda`).
import { ajouterJours, jourSemaine, dateLocale } from '@logibtp/socle';

/** Étendue affichée. */
export const VUE_AGENDA = Object.freeze({ JOUR: 'jour', SEMAINE: 'semaine' });

/** Jours affichés : le jour demandé, ou les sept jours de sa semaine (lundi d'abord). */
export function joursAgenda(date, vue = VUE_AGENDA.SEMAINE) {
  if (vue === VUE_AGENDA.JOUR) return [date];
  const lundi = ajouterJours(date, 1 - jourSemaine(date));
  return Array.from({ length: 7 }, (_, i) => ajouterJours(lundi, i));
}

/** Date de la journée ou de la semaine voisine (sens : 1 ou -1). */
export const decalerAgenda = (date, vue, sens) => ajouterJours(date, sens * (vue === VUE_AGENDA.JOUR ? 1 : 7));

/** Bornes de lecture [du, au[ des jours affichés, en instants ISO (minuit local). */
export function bornesAgenda(jours) {
  const minuit = (j) => new Date(`${j}T00:00:00`).toISOString();
  return { du: minuit(jours[0]), au: minuit(ajouterJours(jours[jours.length - 1], 1)) };
}

/**
 * Notes par jour, dans l'ordre de leur début : [{ jour, notes: [{ note, suite }] }]. Un rendez-vous de plusieurs jours
 * paraît chaque jour qu'il occupe (`suite` : commencé la veille ou avant) ; une fin à minuit pile n'occupe pas le jour
 * qui commence.
 */
export function repartirAgenda(notes, jours) {
  const triees = notes.filter((n) => n.echeance).sort((a, b) => new Date(a.echeance) - new Date(b.echeance) || a.id - b.id);
  return jours.map((jour) => ({
    jour,
    notes: triees.flatMap((note) => {
      const debut = dateLocale(new Date(note.echeance));
      const fin = note.fin ? dateLocale(new Date(new Date(note.fin).getTime() - 1)) : debut;
      return jour >= debut && jour <= fin ? [{ note, suite: jour > debut }] : [];
    }),
  }));
}
