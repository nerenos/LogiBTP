import { texte, texteHtml, icone, iconeHtml } from '@logibtp/socle/dictionnaire';
import { PageBase } from '@logibtp/navigation';
import { api } from '../api.js';

/** Administration des traitements longs : toutes les tâches de la base (administrateur), même composant que le panneau de la barre. */
export class PageTraitements extends PageBase {
  icone = icone('navigation_btp_parametres_traitements');

  async ouvrir() {
    // Chargés à l'ouverture : le panneau du module n'entre dans le client qu'avec cette page (comme l'icône de la barre).
    const { PanneauTraitements } = await import('@logibtp/traitement/ui');
    const { libelleTraitement, lienTraitement, suivre } = await import('../traitements.js');
    this.titre = texte('traitements_btp.routes.administration');
    this.conteneur.innerHTML = `<div class="page-parametres"><div class="entete-page"><h1 class="page-titre">${iconeHtml('navigation_btp_parametres_traitements')} ${texteHtml('traitements_btp.routes.administration')}</h1></div><div data-panneau></div></div>`;
    this.panneau = new PanneauTraitements(this.conteneur.querySelector('[data-panneau]'), {
      administration: true, api: api.traitements, libelle: libelleTraitement, lien: lienTraitement,
      suivre: (r) => suivre(r).catch(() => {}), erreur: (e) => this.app.erreur(e),
    });
    await this.panneau.charger();
  }

  fermer() {
    this.panneau?.detruire();
  }
}
