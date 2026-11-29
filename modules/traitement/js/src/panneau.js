// Module Traitement, panneau : état et règles sans DOM (testés seuls). Le panneau (ui/panneau-traitements.js) ne fait que
// les afficher. Les tâches sont celles de `GET /api/traitements` (champs snake_case).
import { ETAT_TRAITEMENT } from '@logibtp/socle';

export const ETATS_ACTIFS = Object.freeze([ETAT_TRAITEMENT.EN_ATTENTE, ETAT_TRAITEMENT.EN_COURS]);
export const ETATS_FINAUX = Object.freeze([ETAT_TRAITEMENT.TERMINE, ETAT_TRAITEMENT.ERREUR, ETAT_TRAITEMENT.INTERROMPU, ETAT_TRAITEMENT.ARRETE]);

export const estActive = (t) => ETATS_ACTIFS.includes(t.etat);
export const estFinale = (t) => ETATS_FINAUX.includes(t.etat);

/** Compteur de l'icône : tâches en cours et en attente (`total` : actives, `en_cours`, `en_attente`). */
export function compter(taches) {
  const enCours = taches.filter((t) => t.etat === ETAT_TRAITEMENT.EN_COURS).length;
  const enAttente = taches.filter((t) => t.etat === ETAT_TRAITEMENT.EN_ATTENTE).length;
  return { total: enCours + enAttente, en_cours: enCours, en_attente: enAttente };
}

const instant = (v) => (v ? Date.parse(v) : 0);
const RANG = { [ETAT_TRAITEMENT.EN_COURS]: 0, [ETAT_TRAITEMENT.EN_ATTENTE]: 1 };

/**
 * Tri du panneau : en cours, puis en attente (plus ancienne demande d'abord, ordre de la file), puis les finies, la plus
 * récente d'abord. Rend une copie.
 */
export function trier(taches) {
  return [...taches].sort((a, b) => {
    const ra = RANG[a.etat] ?? 2;
    const rb = RANG[b.etat] ?? 2;
    if (ra !== rb) return ra - rb;
    if (ra < 2) return instant(a.demande_le) - instant(b.demande_le);
    return instant(b.fini_le ?? b.demande_le) - instant(a.fini_le ?? a.demande_le);
  });
}

/**
 * Actions permises sur une tâche selon son état et les droits calculés par le serveur (`peut_arreter`, `peut_relancer` :
 * demandeur ou administrateur). Arrêt : tâche en attente, ou en cours si arrêtable, arrêt pas déjà demandé.
 * Relance : tâche finie. Lien vers le résultat : tâche terminée.
 */
export function actionsPermises(t) {
  const arretPossible = t.etat === ETAT_TRAITEMENT.EN_ATTENTE || (t.etat === ETAT_TRAITEMENT.EN_COURS && !!t.arretable);
  return {
    arreter: !!t.peut_arreter && estActive(t) && arretPossible && !t.arret_demande,
    arret_demande: estActive(t) && !!t.arret_demande,
    relancer: !!t.peut_relancer && estFinale(t),
    resultat: t.etat === ETAT_TRAITEMENT.TERMINE,
  };
}

/** Filtres de la page d'administration : `etat` (code ou ''), `demandeur` (code ou ''). */
export function filtrer(taches, { etat = '', demandeur = '' } = {}) {
  return taches.filter((t) => (!etat || t.etat === etat) && (!demandeur || t.demandeur === demandeur));
}

/** Demandeurs distincts, triés (liste du filtre). */
export const demandeurs = (taches) => [...new Set(taches.map((t) => t.demandeur).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));

/** Remplace (ou ajoute) une tâche relue par son identifiant ; rend une nouvelle liste. */
export function remplacer(taches, tache) {
  return taches.some((t) => t.id === tache.id) ? taches.map((t) => (t.id === tache.id ? { ...t, ...tache } : t)) : [...taches, tache];
}
