// Traitements longs du serveur, côté cœur : nom lisible et lien vers le résultat de chaque traitement (déclarés par les
// écrans), suivi avec message de fin, abonnement global (message de fin même hors de la page de lancement, Q23 a :
// message et panneau seulement) et icône de la barre (module Traitement).
import { SUJET_DIFFUSION, ETAT_TRAITEMENT } from '@logibtp/socle';
import { ecouter } from '@logibtp/socle/diffusion';
import { texte } from '@logibtp/socle/dictionnaire';
import { suivreTraitement, marquerTraitementsActifs } from '@logibtp/socle/ui';
import { IconeTraitements } from '@logibtp/traitement/ui';
import { TRAITEMENT_DOCUMENT } from '@logibtp/document';
import { TRAITEMENT_REPRISE } from '@logibtp/import';
import { api } from './api.js';
import { urlDocument } from './codes.js';

const declares = new Map(); // code du traitement → { libelle?: clé de texte, lien?: (tache, app) => { texte?, aller } | null }
const suivisIci = new Set(); // identifiants des tâches suivies par un écran (celui-ci annonce lui-même la fin)
const annoncees = new Set();
const DELAI_ANNONCE_MS = 1500;
const ETATS_FINAUX = new Set([ETAT_TRAITEMENT.TERMINE, ETAT_TRAITEMENT.ERREUR, ETAT_TRAITEMENT.INTERROMPU, ETAT_TRAITEMENT.ARRETE]);
let appCourante = null;

/**
 * Déclare un traitement : `libelle` = clé de texte de son nom (`traitements_btp.libelles.<code>`), `lien(tache, app)` →
 * `{ texte?, aller }` ou null (lien vers le résultat dans le message de fin et le panneau).
 */
export function declarerTraitement(code, { libelle, lien } = {}) {
  declares.set(code, { libelle, lien });
}

// Transformation de plusieurs pièces (lot 17) : au-delà du seuil du serveur la route répond 202 ; à la fin, lien vers le document créé.
declarerTraitement(TRAITEMENT_DOCUMENT.TRANSFORMATION_MULTIPLE, {
  libelle: 'traitements_btp.libelles.documents_plusieurs',
  lien: (tache, app) => (tache?.resultat?.documentId ? { aller: () => app?.naviguer(urlDocument(tache.resultat.documentId)) } : null),
});

// Reprise de données (lot 24) : suivie par la page de reprise ; hors de cette page, message et panneau seulement.
declarerTraitement(TRAITEMENT_REPRISE.REPRISE, { libelle: 'traitements_btp.libelles.reprise' });

export function libelleTraitement(code) {
  const d = declares.get(code);
  return d?.libelle ? texte(d.libelle) : texte('traitement.code_inconnu', { code });
}

export function lienTraitement(tache) {
  return declares.get(tache?.code)?.lien?.(tache, appCourante) ?? null;
}

/** Suit une tâche acceptée (réponse 202) avec le nom et le lien du traitement ; à utiliser par les écrans à la place du composant du socle. */
export function suivre(instantane, options = {}) {
  suivisIci.add(instantane.id);
  return suivreTraitement(instantane, { libelle: libelleTraitement(instantane.code), lien: lienTraitement(instantane), ...options })
    .finally(() => suivisIci.delete(instantane.id));
}

// Événement de fin d'une tâche non suivie par l'écran courant (autre page, autre fenêtre, relance depuis le panneau) :
// le message de fin vient de ce suivi. Les événements ne portent aucun contenu métier : la tâche est relue.
async function evenement(m) {
  const id = m?.donnees?.id;
  if (!id || annoncees.has(id)) return;
  if (m.donnees.etat && !ETATS_FINAUX.has(m.donnees.etat)) return;
  await new Promise((r) => setTimeout(r, DELAI_ANNONCE_MS)); // laisse l'écran qui a lancé la tâche annoncer lui-même
  if (suivisIci.has(id) || annoncees.has(id)) return;
  let tache;
  try { tache = await api.traitements.lire(id); } catch { return; } // tâche d'un autre compte : 404
  if (!tache || !ETATS_FINAUX.has(tache.etat) || annoncees.has(id)) return;
  annoncees.add(id);
  await suivre(tache).catch(() => {});
}

/**
 * Démarrage de l'application (session ouverte) : tâches actives du compte déclarées pour griser les boutons,
 * abonnement global à la diffusion, icône de la barre. Rend `{ bouton, arreter() }`.
 */
export function demarrerTraitements(app) {
  appCourante = app;
  const bouton = document.createElement('button');
  bouton.type = 'button';
  bouton.className = 'bandeau-traitements';
  const options = {
    api: api.traitements, libelle: libelleTraitement, lien: lienTraitement, suivre: (r) => suivre(r).catch(() => {}), erreur: (e) => app.erreur(e),
    surChangement: (taches) => marquerTraitementsActifs(taches.map((t) => ({ id: t.id, code: t.code, cle: t.cle, etat: t.etat }))),
  };
  const icone = new IconeTraitements(bouton, options);
  const arretEcoute = ecouter(SUJET_DIFFUSION.TRAITEMENTS, (m) => evenement(m));
  return { bouton, arreter: () => { arretEcoute(); icone.detruire(); } };
}
