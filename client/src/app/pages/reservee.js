import { texteHtml, icone, iconeHtml, motifRefus } from '@logibtp/socle/dictionnaire';
import { PageBase } from '@logibtp/navigation';
import { echapper } from '@logibtp/socle/ui';

/** Page ouverte sans le droit de sa route (`droit` de ROUTES) : le motif et à qui s'adresser, au lieu d'une page vide (T1223d, S16-3). */
export class PageReservee extends PageBase {
  icone = icone('verrou');

  async ouvrir() {
    this.conteneur.innerHTML = `<div class="page-simple"><h1>${iconeHtml('verrou')} ${echapper(this.route.titre)}</h1>
      <p>${echapper(motifRefus(this.route.droit) ?? '')}</p>
      <p><a href="/">${iconeHtml('pages_btp_accueil')} ${texteHtml('pages_btp.introuvable.retour')}</a></p></div>`;
  }
}
