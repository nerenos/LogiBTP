import { texte, texteHtml, icone, langue } from '@logibtp/socle/dictionnaire';
import { PageBase } from '@logibtp/navigation';
import { AccueilBase } from '@logibtp/navigation/ui';
import { echapper, nomCompte } from '@logibtp/socle/ui';
import { catalogueRaccourcis, RACCOURCIS_DEFAUT } from '../navigation/menus.js';
import { catalogueWidgets, WIDGETS_DEFAUT } from '../navigation/widgets.js';
import { preferencesCompte } from '../preferences-compte.js';

/** Accueil : session précédente à restaurer, raccourcis personnalisables, tableau de bord. */
export class PageAccueil extends PageBase {
  icone = icone('pages_btp_accueil');

  async ouvrir() {
    const app = this.app;
    this.titre = texte('pages_btp.accueil.titre');
    const heure = new Date().getHours();
    const salut = texte(heure < 18 ? 'pages_btp.accueil.bonjour' : 'pages_btp.accueil.bonsoir');
    const session = new URLSearchParams(location.search).get('session') === 'fermee';
    // Raccourcis et widgets du compte, gardés en base (suivent l'utilisateur d'un poste à l'autre) ; ceux que ce
    // navigateur gardait avant sont repris une fois.
    const preferences = await preferencesCompte('accueil', { raccourcis: RACCOURCIS_DEFAUT, widgets: WIDGETS_DEFAUT }, {
      ancienneCle: 'logibtp.accueil',
      surErreur: (e) => app.message(texte('pages_btp.accueil.preferences_erreur', { message: e.message }), 'avertissement'),
    });
    this.accueil = new AccueilBase(this.conteneur, {
      catalogueRaccourcis: catalogueRaccourcis(this.app),
      catalogueWidgets: catalogueWidgets(app),
      preferences,
      session: {
        precedente: () => app.fenetres.sessionPrecedente(),
        restaurer: (s) => app.fenetres.restaurer(s),
        ouvrir: (f) => app.fenetres.ouvrir(f.url, { position: f.position }),
        oublier: () => app.fenetres.oublierSessionPrecedente(),
      },
      naviguer: (url, o) => app.naviguer(url, o),
      message: (t, n) => app.message(t, n),
      entete: `<h1>${echapper(salut)} ${echapper(nomCompte(app.utilisateur()))}</h1>
        <p>${echapper(app.societe?.libelle ?? '')} · ${new Date().toLocaleDateString(langue(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        ${session ? ` · ${texteHtml('pages_btp.accueil.session_fermee_html')}` : ''}</p>`,
    });
    this.accueil.ouvrir();
    if (this.requete.restaurer) this.restaurerSession();
  }

  restaurerSession() {
    this.accueil.racine.querySelector('[data-action="restaurer"]')?.click();
  }

  async reprendre() { this.accueil.rendreSession(); }
}
