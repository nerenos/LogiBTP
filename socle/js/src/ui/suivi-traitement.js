import { ecouter } from '../diffusion.js';
import { appelApi } from '../api.js';
import { ETAT_TRAITEMENT, ERREUR_TRAITEMENT, SUJET_DIFFUSION } from '../codes.js';
import { texte, iconeHtml, icone } from '../dictionnaire/index.js';
import { echapper } from './format.js';
import { notifier } from './notification.js';

// Suivi d'un traitement long du serveur (plan « traitements longs », lot 4) : la route a répondu 202 avec l'instantané
// de la tâche ; `suivreTraitement` écoute le sujet `traitements`, relit `GET /api/traitements/{id}` à l'ouverture, à
// chaque événement de la tâche et à la reconnexion de la diffusion (les événements perdus ne sont pas rejoués), puis
// annonce la fin par `notifier`. Les événements ne portent aucun contenu métier (Q5) : seule la relecture en a.

const FINAUX = new Set([ETAT_TRAITEMENT.TERMINE, ETAT_TRAITEMENT.ERREUR, ETAT_TRAITEMENT.INTERROMPU, ETAT_TRAITEMENT.ARRETE]);
const NIVEAU_FIN = {
  [ETAT_TRAITEMENT.TERMINE]: 'succes',
  [ETAT_TRAITEMENT.ERREUR]: 'erreur',
  [ETAT_TRAITEMENT.INTERROMPU]: 'avertissement',
  [ETAT_TRAITEMENT.ARRETE]: 'avertissement',
};

/** Fin d'un traitement sans succès : `code` = code d'erreur de la tâche (ou son état si interrompue ou arrêtée). */
export class ErreurTraitement extends Error {
  constructor(tache) {
    const code = tache.erreur_code ?? tache.etat;
    super(tache.erreur_message ?? texte(`socle.traitement.messages.${tache.etat}`, { libelle: texte('socle.traitement.libelle_defaut') }));
    this.code = code;
    this.etat = tache.etat;
    this.tache = tache;
  }
}

// --- Tâches actives du poste (pour griser les boutons) ---------------------------------------------------------

const actifs = new Map();
const ecouteurs = new Set();
const cleDe = (code, cle = '') => `${code}|${cle}`;
const prevenir = () => { for (const r of [...ecouteurs]) r(); };

/** Vrai si une tâche identique (code, clé de périmètre facultative) est en attente ou en cours pour cet utilisateur. */
export function traitementActif(code, cle = '') {
  return (actifs.get(cleDe(code, cle))?.size ?? 0) > 0;
}

/** Abonne `rappel()` aux changements de l'ensemble des tâches actives ; rend le désabonnement. */
export function surChangementTraitements(rappel) {
  ecouteurs.add(rappel);
  return () => ecouteurs.delete(rappel);
}

/**
 * Déclare les tâches actives connues (liste lue par l'écran au démarrage, lot 9) : `[{ id, code, cle?, etat }]` ; les
 * tâches en état final sont retirées. Le suivi d'une tâche par `suivreTraitement` met à jour la même table.
 */
export function marquerTraitementsActifs(taches) {
  for (const t of taches ?? []) {
    if (FINAUX.has(t.etat)) retirer(t.code, t.cle, t.id, false); else ajouter(t.code, t.cle, t.id, false);
  }
  prevenir();
}

function ajouter(code, cle, id, signaler = true) {
  const k = cleDe(code, cle);
  if (!actifs.has(k)) actifs.set(k, new Set());
  actifs.get(k).add(id);
  if (signaler) prevenir();
}

function retirer(code, cle, id, signaler = true) {
  const k = cleDe(code, cle);
  const s = actifs.get(k);
  if (!s) return;
  s.delete(id);
  if (!s.size) actifs.delete(k);
  if (signaler) prevenir();
}

// --- Présentation d'un état ------------------------------------------------------------------------------------

export const libelleEtatTraitement = (etat) => texte(`socle.traitement.etats.${etat}`);
export const iconeEtatTraitement = (etat) => icone(`traitement_${String(etat).toLowerCase()}`);

/** Icône, libellé de l'état et avancement (pourcentage, sinon faits / total) d'une tâche, prêts pour innerHTML. */
export function etatTraitementHtml(tache) {
  let avancement = '';
  if (tache.etat === ETAT_TRAITEMENT.EN_COURS) {
    if (tache.pourcentage != null) avancement = ` ${echapper(texte('socle.traitement.pourcentage', { pourcentage: tache.pourcentage }))}`;
    else if (tache.total > 0) avancement = ` ${echapper(texte('socle.traitement.avancement', { faits: tache.faits, total: tache.total }))}`;
  }
  return `<span class="traitement-etat ${echapper(tache.etat)}">${iconeHtml(`traitement_${String(tache.etat).toLowerCase()}`)} ${echapper(libelleEtatTraitement(tache.etat))}${avancement}</span>`;
}

// --- Suivi -----------------------------------------------------------------------------------------------------

function lireResultat(brut) {
  if (typeof brut !== 'string') return brut ?? null;
  try { return JSON.parse(brut); } catch { return brut; }
}

/**
 * Suit une tâche acceptée (`instantané` : réponse 202, `{ id, code, … }`) jusqu'à son état final.
 * Options : `surAvancement(tache)` à chaque relecture ; `cle` (clé de périmètre, pour `boutonTraitement`) ;
 * `libelle` (nom du traitement dans le message de fin) ; `lien: { texte?, aller }` (lien vers le résultat dans le
 * message de fin) ; `message: false` (pas de message de fin) ; `lire(id)` (lecture de la tâche, par défaut
 * `GET /api/traitements/{id}`).
 * Rend une promesse résolue avec la tâche lue (`resultat` décodé) à `TERMINE`, rejetée par `ErreurTraitement` pour
 * `ERREUR`, `INTERROMPU` et `ARRETE`, ou par l'erreur de la lecture si la tâche n'existe plus.
 */
export function suivreTraitement(instantane, { surAvancement, cle, libelle, lien, message = true, lire } = {}) {
  const id = instantane.id;
  const code = instantane.code;
  const lireTache = lire ?? ((i) => appelApi(`/api/traitements/${encodeURIComponent(i)}`));
  ajouter(code, cle, id);
  return new Promise((resolve, reject) => {
    let termine = false;
    let enLecture = false;
    let aRelire = false;
    let arreter = () => {};

    const finir = (tache) => {
      termine = true;
      arreter();
      retirer(code, cle, id);
      const t = { ...tache, resultat: lireResultat(tache.resultat) };
      if (message) annoncer(t, libelle, lien);
      if (t.etat === ETAT_TRAITEMENT.TERMINE) resolve(t); else reject(new ErreurTraitement(t));
    };

    const relire = async () => {
      if (termine) return;
      if (enLecture) { aRelire = true; return; }
      enLecture = true;
      try {
        do {
          aRelire = false;
          let tache;
          try { tache = await lireTache(id); } catch (e) {
            if (e?.code === ERREUR_TRAITEMENT.TRAITEMENT_INTROUVABLE) { termine = true; arreter(); retirer(code, cle, id); reject(e); return; }
            continue; // coupure : la prochaine relecture (événement, reconnexion) reprendra
          }
          if (termine) return;
          surAvancement?.(tache);
          if (FINAUX.has(tache.etat)) { finir(tache); return; }
        } while (aRelire && !termine);
      } finally { enLecture = false; }
    };

    arreter = ecouter(SUJET_DIFFUSION.TRAITEMENTS, (m) => { if (m?.donnees?.id === id) relire(); }, { surReconnexion: relire });
    if (termine) arreter();
    relire();
  });
}

function annoncer(tache, libelle, lien) {
  const niveau = NIVEAU_FIN[tache.etat] ?? 'info';
  const nom = libelle ?? texte('socle.traitement.libelle_defaut');
  const detailErreur = tache.etat === ETAT_TRAITEMENT.ERREUR && tache.erreur_message ? ` ${tache.erreur_message}` : '';
  const details = tache.etat === ETAT_TRAITEMENT.TERMINE && typeof lien?.aller === 'function'
    ? [{ message: lien.texte ?? texte('socle.traitement.voir_resultat'), aller: lien.aller }] : [];
  notifier({
    titre: texte(`socle.traitement.titres.${tache.etat}`),
    message: texte(`socle.traitement.messages.${tache.etat}`, { libelle: nom }) + detailErreur,
    details,
    niveau,
    delai: details.length ? 0 : undefined,
  });
}

/**
 * Bouton qui lance un traitement : inactif tant qu'une tâche identique (même code, même `cle`) de l'utilisateur est
 * en attente ou en cours, réactivé à sa fin (Q22). Le rappel `lancer()` rend l'instantané du 202 ; son suivi est
 * confié à `suivreTraitement` (mêmes options). Rend `{ liberer, suivi }` : `liberer()` détache le bouton.
 */
export function boutonTraitement(bouton, { code, cle, lancer, ...options } = {}) {
  const sync = () => {
    const actif = traitementActif(code, cle);
    bouton.disabled = actif;
    bouton.classList.toggle('traitement-actif', actif);
    bouton.setAttribute('aria-busy', String(actif));
    if (actif) bouton.title = texte('socle.traitement.en_cours_titre'); else bouton.removeAttribute('title');
  };
  const liberer = surChangementTraitements(sync);
  sync();
  const clic = async () => {
    if (traitementActif(code, cle)) return;
    bouton.disabled = true;
    let instantane;
    try { instantane = await lancer(); } catch (e) { sync(); throw e; }
    if (!instantane || typeof instantane.id === 'undefined') { sync(); return instantane; }
    return suivreTraitement({ code, ...instantane }, { cle, ...options }).catch(() => {});
  };
  bouton.addEventListener('click', () => { clic().catch(() => {}); });
  return { liberer, clic };
}
