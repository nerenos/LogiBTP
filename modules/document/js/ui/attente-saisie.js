// Une zone de saisie ne se redessine pas sous la main de l'utilisateur. À la tabulation, `change` part quand le focus
// n'est encore nulle part (`document.activeElement` : <body>) : le champ quitté est noté jusqu'à son `focusout`, seul à
// dire si le focus reste dans la zone. Même attente pendant un clic (B1225B, M9).

const etats = new WeakMap();

/** Rendu en attente relancé une fois le focus posé ; il revérifie lui-même que la zone est libre. */
function relancer(etat) {
  setTimeout(() => {
    const rendre = etat.attente;
    etat.attente = null;
    rendre?.();
  });
}

/** Suit le focus et le pointeur d'une zone (une seule fois par zone). */
export function suivreSaisie(zone) {
  let etat = etats.get(zone);
  if (etat) return etat;
  etat = { champ: null, pointeur: false, attente: null };
  etats.set(zone, etat);
  zone.addEventListener('focusin', (e) => { etat.champ = e.target; });
  zone.addEventListener('focusout', (e) => {
    if (e.relatedTarget && zone.contains(e.relatedTarget)) return;
    etat.champ = null;
    if (etat.attente) relancer(etat);
  });
  zone.addEventListener('pointerdown', () => {
    etat.pointeur = true;
    const fin = () => {
      etat.pointeur = false;
      if (etat.attente) relancer(etat);
    };
    document.addEventListener('pointerup', fin, { capture: true, once: true });
    document.addEventListener('pointercancel', fin, { capture: true, once: true });
  });
  return etat;
}

/** Vrai entre la sortie d'un champ de la zone et la pose du focus. Un champ retiré de la zone ne compte plus. */
export function passageEnCours(zone) {
  const champ = etats.get(zone)?.champ;
  return Boolean(champ) && zone.contains(champ) && !zone.contains(document.activeElement);
}

/**
 * Vrai si le rendu d'une zone doit attendre (focus dans la zone ou en train d'y passer, clic en cours) : `rendre` est
 * alors rappelé quand le focus quitte la zone ou à la fin du clic. La dernière demande remplace la précédente.
 */
export function renduDiffere(zone, rendre) {
  const etat = suivreSaisie(zone);
  const attendre = etat.pointeur || zone.contains(document.activeElement) || passageEnCours(zone);
  etat.attente = attendre ? rendre : null;
  return attendre;
}
