// Synthèse des pointages : ce que la validation va réellement valider, dit avant de confirmer (règle sans interface,
// testée par test/validation-synthese.test.js). Serveur (ServiceSynthese.AgirAsync) : la validation couvre toute la
// période, jours sans heures et jours à venir compris, et chaque jour couvert est ensuite bloqué à la saisie.
import { texte } from '@logibtp/socle/dictionnaire';
import { formatJour } from '@logibtp/socle/ui';
import { joursSemaine, ecrireDuree } from '@logibtp/pointage';

/**
 * Résumé d'une validation : période effective (blocage à la journée : `du` / `au` saisis, sinon la semaine), jours
 * portant des heures et total, jours à venir, jours travaillés vides. `salaries` : identifiants envoyés au serveur ;
 * `lignes` : [{ salarie, jours (minutes du lundi au dimanche), jours_vides }] connues de l'écran ; les salariés sans
 * ligne sont comptés dans `inconnus` (leurs heures ne sont pas dans le total). Null : période hors de la semaine (le
 * serveur la refuse).
 */
export function resumeValidation({ salaries, lignes, lundi, du = null, au = null, aujourdhui }) {
  const semaine = joursSemaine(lundi);
  const debut = du || semaine[0];
  const fin = au || semaine[6];
  if (debut < semaine[0] || fin > semaine[6] || fin < debut) return null;
  const periode = semaine.filter((j) => j >= debut && j <= fin);
  const connues = lignes.filter((l) => salaries.includes(l.salarie.id));
  const jours = periode.map((date) => ({ date, minutes: connues.reduce((s, l) => s + (l.jours[semaine.indexOf(date)] ?? 0), 0) })).filter((j) => j.minutes > 0);
  return {
    du: debut,
    au: fin,
    nombre: salaries.length,
    seul: salaries.length === 1 ? connues[0]?.salarie ?? null : null,
    inconnus: salaries.length - connues.length,
    jours,
    total: jours.reduce((s, j) => s + j.minutes, 0),
    aVenir: periode.filter((j) => j > aujourdhui),
    vides: connues.map((l) => ({ salarie: l.salarie, jours: (l.jours_vides ?? []).filter((j) => periode.includes(j)) })).filter((x) => x.jours.length),
  };
}

/**
 * Lignes connues de l'écran, complétées par la semaine ouverte d'un salarié hors de la liste (adresse directe) : heures
 * lues dans son détail (couche validée sinon saisie), seulement si ce détail est celui de la semaine `lundi`.
 */
export function lignesAvecDetail(lignes, detail, lundi) {
  if (!detail || detail.lundi !== lundi || lignes.some((l) => l.salarie.id === detail.salarie.id)) return lignes;
  const pointages = detail.valide ?? detail.saisie;
  const jours = joursSemaine(lundi).map((j) => pointages.filter((p) => p.date === j).reduce((s, p) => s + p.minutes, 0));
  return [...lignes, { salarie: detail.salarie, jours }];
}

/** Texte de la confirmation ; `nom(salarie)` : nom affiché. */
export function messageValidation(r, nom) {
  const jour = (j) => formatJour(j, { longueur: 'semaine' });
  const cle = 'pointage.synthese.confirmation';
  return [
    texte(`${cle}.periode`, { du: jour(r.du), au: jour(r.au) }),
    r.seul ? texte(`${cle}.un_salarie`, { nom: nom(r.seul) }) : texte(`${cle}.salaries`, { nombre: r.nombre }),
    r.jours.length
      ? texte(`${cle}.heures`, { jours: r.jours.map((j) => `${jour(j.date)} ${ecrireDuree(j.minutes)}`).join(', '), total: ecrireDuree(r.total) })
      : texte(`${cle}.sans_heures`),
    r.inconnus ? texte(`${cle}.hors_liste`, { nombre: r.inconnus }) : null,
    texte(`${cle}.verrou`),
    r.aVenir.length ? texte(`${cle}.a_venir`, { jours: r.aVenir.map(jour).join(', ') }) : null,
    r.vides.length
      ? texte('pointage.synthese.confirmer_jours_vides', { liste: r.vides.map((x) => `${nom(x.salarie)} (${x.jours.map(jour).join(', ')})`).join(' ; ') })
      : null,
    texte(`${cle}.question`),
  ].filter(Boolean).join('\n');
}
