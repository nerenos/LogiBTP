// Diffusion en temps réel du serveur (socle : GET /api/diffusion?sujets=, flux text/event-stream) : une connexion
// EventSource par sujet, rouverte automatiquement par le navigateur ; `ecouter` renvoie la fonction de désabonnement
// (la connexion se ferme avec son dernier abonné). Les événements perdus pendant une coupure ne sont pas rejoués :
// `surReconnexion` prévient l'abonné qu'il doit relire l'état (suivi des traitements, analyse § 3.2).

const connexions = new Map();

/**
 * Écoute un sujet (planning, crm, traitements…) : rappel({ sujet, donnees, le }) à chaque événement de la société ;
 * `surReconnexion()` est appelé à chaque réouverture de la connexion après une coupure (pas à la première ouverture).
 */
export function ecouter(sujet, rappel, { surReconnexion } = {}) {
  let c = connexions.get(sujet);
  if (!c) {
    c = { source: new EventSource(`/api/diffusion?sujets=${encodeURIComponent(sujet)}`), rappels: new Set(), reconnexions: new Set(), dejaOuvert: false };
    const conn = c;
    conn.source.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      for (const r of [...conn.rappels]) r(m);
    };
    conn.source.onopen = () => {
      if (conn.dejaOuvert) for (const r of [...conn.reconnexions]) r();
      conn.dejaOuvert = true;
    };
    connexions.set(sujet, conn);
  }
  c.rappels.add(rappel);
  if (surReconnexion) c.reconnexions.add(surReconnexion);
  const conn = c;
  return () => {
    conn.rappels.delete(rappel);
    if (surReconnexion) conn.reconnexions.delete(surReconnexion);
    if (!conn.rappels.size) { conn.source.close(); if (connexions.get(sujet) === conn) connexions.delete(sujet); }
  };
}
