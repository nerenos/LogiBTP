import { texte, iconeHtml } from '@logibtp/socle/dictionnaire';
import { echapper } from '@logibtp/socle/ui';

// En-tête commun des pages « maison » (campagne T1223d, Q2) : « ✕ Fermer » au bout de la ligne de titre, comme sur les
// fiches et les pièces. Posé par l'application, pas par chaque page : une page n'a qu'à rendre sa ligne `.entete-page`.
// Le téléphone (Mon terrain, borne, atelier) garde sa propre navigation.

const CLASSE = 'fermer-page';

/** Ligne de titre de la page : celle de son <h1>, ou la barre du planning (titre masqué) ; null : page sans en-tête commun. */
export function lignePourFermer(conteneur) {
  const titre = [...conteneur.querySelectorAll('h1.page-titre')].find((h) => !h.closest('dialog, [hidden]'));
  return titre ? titre.closest('.entete-page, .crm-filtres') : conteneur.querySelector('.barre-planning');
}

/** Pose le bouton s'il manque (la page vient d'être rendue de nouveau). */
export function poserFermer(conteneur, fermer) {
  const ligne = conteneur && lignePourFermer(conteneur);
  if (!ligne) return;
  const present = conteneur.querySelector(`.${CLASSE}`);
  if (present?.parentElement === ligne && !present.nextElementSibling) return;
  present?.remove();
  ligne.insertAdjacentHTML('beforeend', `<button type="button" class="bouton-icone sans-impression ${CLASSE}" title="${echapper(texte('navigation_btp.application.fermer_page'))}" aria-label="${echapper(texte('commun.fermer'))}">${iconeHtml('retirer')}</button>`);
  ligne.lastElementChild.addEventListener('click', fermer);
}

/** Suit les rendus de la page courante : le bouton revient avec sa ligne de titre. */
export function suivreFermer(racine, conteneur, fermer) {
  const poser = () => poserFermer(conteneur(), fermer);
  new MutationObserver(poser).observe(racine, { childList: true, subtree: true });
  poser();
}
