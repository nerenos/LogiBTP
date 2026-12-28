import { texteHtml, iconeHtml } from '@logibtp/socle/dictionnaire';

/**
 * Élément refusé par les droits (403) : page durable avec retour, au lieu d'une page vide ou d'un écran à moitié monté
 * (B1225B, M26 ; fiches : B1228A-M4). `cle` : clé du titre au dictionnaire.
 */
export function afficherAccesRefuse(conteneur, app, cle) {
  conteneur.innerHTML = `<div class="page-parametres"><div class="entete-page"><h1 class="page-titre">${iconeHtml('verrou')} ${texteHtml(cle)}</h1></div>
    <p class="aide" role="alert">${texteHtml('pages_btp.liste.acces_refuse')}</p>
    <div class="boutons"><button type="button" class="principal" data-retour>${texteHtml('document_btp.page.acces_refuse_retour')}</button></div></div>`;
  conteneur.querySelector('[data-retour]').addEventListener('click', () => app.routeur.retour('/'));
}
