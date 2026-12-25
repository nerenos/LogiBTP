// Appel de l'API du serveur (JSON ou formulaire multipart), commun aux fournisseurs des modules et au client.
// Réponse d'erreur du serveur (UseErreursMetier) : { status, code, title, details } → ErreurApi (ou la classe dérivée
// du module, pour qu'il garde son nom d'erreur). Le message affiché est « erreurs.<code> » du dictionnaire s'il existe
// (module Personnalisation, lot P2 ; détails objet en valeurs), sinon le title du serveur, gardé dans `titre`.
import { messageErreur, texte as libelleTexte } from './dictionnaire/index.js';

export class ErreurApi extends Error {
  constructor(statut, code, message, details = null) {
    super(messageErreur(code, message, details));
    this.titre = message;
    this.statut = statut;
    this.code = code;
    this.details = details;
  }
}

/**
 * Appel JSON (corps sérialisé, Content-Type posé) ou multipart (`FormData` : le navigateur pose le Content-Type avec sa
 * frontière, jamais celui des en-têtes fournis) ; renvoie la réponse lue (null si vide), lève `Erreur` sinon.
 */
export async function appelApi(url, { methode = 'GET', corps, entetes = {}, keepalive = false, Erreur = ErreurApi } = {}) {
  const formulaire = typeof FormData !== 'undefined' && corps instanceof FormData;
  const autres = Object.fromEntries(Object.entries(entetes).filter(([k]) => k.toLowerCase() !== 'content-type'));
  const r = await fetch(url, {
    method: methode,
    headers: formulaire ? autres : { 'Content-Type': 'application/json', ...autres },
    body: corps === undefined ? undefined : formulaire ? corps : JSON.stringify(corps),
    keepalive,
  });
  const texte = await r.text();
  let data = null;
  let illisible = false;
  if (texte) try { data = JSON.parse(texte); } catch (e) { if (r.ok) throw e; illisible = true; }
  if (!r.ok) {
    // Panne du serveur au corps illisible (exception, page HTML) : message qui donne la route et l'erreur, à transmettre
    // tel quel. Un 500 sans corps ou un 502 à 504 garde « HTTP » : serveur absent (mode hors ligne du client).
    if (illisible && r.status === 500) throw new Erreur(r.status, 'ERREUR_SERVEUR', libelleTexte('commun.erreur_serveur', { route: String(url).split('?')[0], statut: r.status }));
    throw new Erreur(r.status, data?.code ?? 'HTTP', data?.title ?? r.statusText, data?.details ?? null);
  }
  // 202 : traitement long accepté, le corps est l'instantané de la tâche (son identifiant suffit au suivi).
  if (r.status === 202 && data && typeof data === 'object') Object.defineProperty(data, TRAITEMENT_ACCEPTE, { value: true });
  return data;
}

/** Marqueur (non énumérable) posé sur l'instantané d'une réponse `202` : la route a mis un traitement long en file. */
export const TRAITEMENT_ACCEPTE = Symbol.for('logibtp.traitementAccepte');

/** Vrai si la réponse rendue par `appelApi` est l'instantané d'un traitement accepté (`202`) et non un résultat (`200`). */
export function estTraitementAccepte(reponse) {
  return !!reponse && typeof reponse === 'object' && reponse[TRAITEMENT_ACCEPTE] === true;
}

/**
 * Erreurs par champ d'un refus 422 VALIDATION (format commun à tous les types d'écriture, `Controles` côté serveur) :
 * `[{ champ, rang, code, message }]`, champ d'une ligne de table « rang.champ » séparé (rang numérique, sinon null),
 * message traduit par `erreurs.<code>` s'il existe. Toute autre erreur : liste vide.
 */
export function erreursParChamp(e) {
  if (!Array.isArray(e?.details)) return [];
  return e.details.filter((d) => d && typeof d === 'object' && typeof d.champ === 'string').map((d) => {
    const m = /^(\d+)\.(.+)$/.exec(d.champ);
    return { champ: m ? m[2] : d.champ, rang: m ? Number(m[1]) : null, code: d.code ?? null, message: messageErreur(d.code, d.message ?? '', d) };
  });
}
