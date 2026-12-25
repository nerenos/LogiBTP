import { texte, texteHtml, icone, iconeHtml } from '@logibtp/socle/dictionnaire';
import { PageBase } from '@logibtp/navigation';
import { echapper, lireStockage, ecrireStockage, confirmer } from '@logibtp/socle/ui';
import { ACTION_DROIT } from '@logibtp/socle';
import { ParametresFe, DetailFlux, PanneauDepotManuel } from '@logibtp/facture-electronique/ui';
import { TYPE_ELEMENT_FE, urlDocument } from '../codes.js';
import { apiFe } from '../facture-electronique/api-fe.js';
import { libelleElementFe, NOEUD_FE } from '../documents/chronologie-document.js';
import { ListeAEmettreFe } from '../facture-electronique/a-emettre-fe.js';
import { ListeEncaissementsFe } from '../facture-electronique/encaissements-fe.js';
import { ListeEreportingFe } from '../facture-electronique/ereporting-fe.js';
import { ParametrageFeBtp } from '../facture-electronique/parametrage-fe.js';
import { api } from '../api.js';

// Module Facturation électronique, lot 11 du cœur (plans/facturation-electronique.md) : page /facture-electronique qui
// monte les écrans du module (tableau des flux et détail avec sa chronologie, dépôt et import manuels, paramètres de la
// plateforme). Les droits viennent du nœud « facture_electronique » (Modifier : actions sur un flux) et du nœud
// « parametres » (paramètres de la plateforme) ; la page fournit le transport, les connexions OAuth, les libellés des
// éléments et l'ouverture d'une pièce. /facture-electronique?flux=<id> ouvre le détail d'un flux. Onglet retenu dans le
// navigateur. Lot 26 : onglet « Encaissements », liste à valider des statuts Encaissée (212). Lot 28 : onglet « E-reporting »
// (périodes du flux 10, préparation, envoi, correction, relance). 19/11/2026 : le suivi des flux passe par la liste
// « fe_flux » (vues Total, Émis, Reçus) ; /facture-electronique?flux=<id> est la fiche du flux (détail seul, sans onglets).
// 13/12/2026 : onglet Paramètres complété par les signaux, le code BT-3 par type de pièce et la nature par nature d'article
// (facture-electronique/parametrage-fe.js). 25/12/2026 : onglet « À émettre », factures validées pas encore parties et anomalies.

const CLE_ONGLET = 'factureElectroniqueOnglet';
const ONGLETS = Object.freeze(['a_emettre', 'encaissements', 'ereporting', 'depot', 'parametres']);

export class PageFactureElectronique extends PageBase {
  icone = icone('facture_electronique_btp_page');
  #connexions = [];

  #flux = null;

  urlCourante() { return this.#flux ? `/facture-electronique?flux=${this.#flux}` : '/facture-electronique'; }

  /** Connexions OAuth proposées dans les paramètres ; liste vide si la lecture est refusée. */
  async #chargerConnexions() {
    try {
      this.#connexions = ((await api.oauth.connexions()) ?? []).map((c) => ({ id: c.id, libelle: c.nom ?? c.code }));
    } catch { this.#connexions = []; }
  }

  /**
   * Options de l'application (lots 20 et 24) : vérification de nuit des tiers dans l'annuaire, émission automatique des
   * factures à la validation ; cases modifiables avec le droit de paramétrage.
   */
  async #afficherOptions(parametrer) {
    const zone = this.conteneur.querySelector('[data-zone-options-btp]');
    let annuaire;
    let emission;
    try {
      [annuaire, emission] = await Promise.all([api.annuaireFe.option(), api.optionEmissionFe()]);
    } catch (x) {
      this.app.erreur(x);
      return;
    }
    const coche = (cle, valeur) => `<label class="coche" title="${texteHtml(`facture_electronique_btp.options.${cle}_aide`)}">
      <input type="checkbox" data-option-fe="${cle}"${valeur ? ' checked' : ''}${parametrer ? '' : ' disabled'}> ${texteHtml(`facture_electronique_btp.options.${cle}`)}</label>`;
    zone.innerHTML = `<fieldset class="options-fe-btp"><legend>${iconeHtml('facture_electronique_btp_parametres')} ${texteHtml('facture_electronique_btp.options.titre')}</legend>
      ${coche('emission_automatique', emission?.automatique ?? true)}<br>${coche('annuaire_nuit', annuaire?.nuit ?? false)}</fieldset>`;
    const ecrire = {
      emission_automatique: (v) => api.definirOptionEmissionFe(v),
      annuaire_nuit: (v) => api.annuaireFe.definirOption(v),
    };
    zone.querySelectorAll('[data-option-fe]').forEach((el) => el.addEventListener('change', async () => {
      try {
        await ecrire[el.dataset.optionFe](el.checked);
        this.app.message(texte('facture_electronique_btp.options.enregistre'), 'succes');
      } catch (x) {
        el.checked = !el.checked;
        this.app.erreur(x);
      }
    }));
  }

  async ouvrir() {
    this.titre = texte('facture_electronique_btp.routes.page');
    const modifier = this.app.peut(NOEUD_FE, ACTION_DROIT.MODIFIER);
    const parametrer = this.app.estAdmin() || this.app.peut('parametres', ACTION_DROIT.MODIFIER);
    // Onglet Paramètres masqué sans le droit de le lire : chacun de ses chargeurs affichait son refus (T1225a, N10).
    const onglets = this.app.estAdmin() || this.app.peut('parametres', ACTION_DROIT.CONSULTER) ? ONGLETS : ONGLETS.filter((o) => o !== 'parametres');
    let onglet = lireStockage(CLE_ONGLET, onglets[0]);
    if (!onglets.includes(onglet)) onglet = onglets[0];
    this.conteneur.innerHTML = `<div class="page-parametres page-facture-electronique"><div class="entete-page"><h1 class="page-titre">${iconeHtml('facture_electronique_btp_page')} ${texteHtml('facture_electronique_btp.routes.page')}</h1>
        <div class="barre-outils"><div class="groupe-outils" role="tablist">${onglets.map((o) => `<button type="button" role="tab" data-onglet="${o}" title="${echapper(texte(`facture_electronique_btp.onglets.${o}_titre`))}">${iconeHtml(`facture_electronique_btp_${o}`)} ${texteHtml(`facture_electronique_btp.onglets.${o}`)}</button>`).join('')}</div></div></div>
      <p class="aide">${texteHtml('facture_electronique_btp.aide')}</p>
      <section data-zone="flux" hidden><div data-zone-detail></div></section>
      <section data-zone="a_emettre" hidden></section>
      <section data-zone="encaissements" hidden></section>
      <section data-zone="ereporting" hidden></section>
      <section data-zone="depot" hidden></section>
      <section data-zone="parametres" hidden><div data-zone-parametres-fe></div><div data-zone-options-btp></div><div data-zone-parametrage-btp></div></section></div>`;
    const zone = (o) => this.conteneur.querySelector(`[data-zone="${o}"]`);
    const zoneDetail = this.conteneur.querySelector('[data-zone-detail]');
    const erreur = (e) => this.app.erreur(e);
    const ouvrirElement = (type, id, nouvelleFenetre) => {
      if (type === TYPE_ELEMENT_FE.DOCUMENT) this.app.naviguer(urlDocument(id), { nouvelleFenetre });
      else if (type === TYPE_ELEMENT_FE.PERIODE_EREPORTING) afficher('ereporting').then(() => this.ereporting.detail(Number(id)));
    };
    // Fiche d'un flux : page à part (/facture-electronique?flux=<id>), comme une fiche ouverte depuis la liste.
    const ouvrirFlux = (id, nouvelleFenetre = false) => this.app.naviguer(`/facture-electronique?flux=${id}`, { nouvelleFenetre });
    const commun = { peut: { modifier }, api: apiFe, libelleElement: libelleElementFe, ouvrirElement, ouvrirFlux, erreur };

    this.detail = new DetailFlux(zoneDetail, { ...commun, apresEcriture: () => this.depot.charger() });
    this.depot = new PanneauDepotManuel(zone('depot'), { ...commun, apresEcriture: async () => {} });
    this.aEmettre = new ListeAEmettreFe(zone('a_emettre'), {
      api: { lire: () => api.facturesAEmettreFe(), emettre: (id) => api.emettreFeDocument(id) },
      peutModifier: modifier, confirmer, erreur, message: (m, niveau) => this.app.message(m, niveau),
      ouvrirPiece: (id, nouvelleFenetre) => this.app.naviguer(urlDocument(id), { nouvelleFenetre }),
    });
    this.encaissements = new ListeEncaissementsFe(zone('encaissements'), {
      api: { lire: () => api.encaissementsFe(), valider: (propositions, ecarter) => api.validerEncaissementsFe(propositions, ecarter) },
      peutModifier: modifier, confirmer, erreur, message: (m, niveau) => this.app.message(m, niveau),
      ouvrirPiece: (id, nouvelleFenetre) => this.app.naviguer(urlDocument(id), { nouvelleFenetre }),
    });
    this.ereporting = new ListeEreportingFe(zone('ereporting'), {
      api: api.ereportingFe, apiFe, peutModifier: modifier, parametrer, confirmer, erreur, message: (m, niveau) => this.app.message(m, niveau),
      ouvrirFlux, libelleElement: libelleElementFe,
    });
    this.parametrageBtp = new ParametrageFeBtp(this.conteneur.querySelector('[data-zone-parametrage-btp]'), {
      api: api.parametrageFe, peutModifier: parametrer, erreur, message: (m, niveau) => this.app.message(m, niveau),
    });
    this.parametres = new ParametresFe(this.conteneur.querySelector('[data-zone-parametres-fe]'), {
      peut: { modifier: parametrer }, api: apiFe, connexions: () => this.#connexions, erreur,
    });

    const charges = new Set();
    const afficher = async (o) => {
      ecrireStockage(CLE_ONGLET, o);
      this.conteneur.querySelectorAll('[data-onglet]').forEach((b) => {
        b.classList.toggle('actif', b.dataset.onglet === o);
        b.setAttribute('aria-selected', String(b.dataset.onglet === o));
      });
      ONGLETS.forEach((x) => { zone(x).hidden = x !== o; });
      if (charges.has(o)) return;
      charges.add(o);
      if (o === 'parametres') await Promise.all([this.#chargerConnexions(), this.#afficherOptions(parametrer), this.parametrageBtp.charger()]);
      await { a_emettre: this.aEmettre, encaissements: this.encaissements, ereporting: this.ereporting, depot: this.depot, parametres: this.parametres }[o].charger();
    };
    this.conteneur.querySelectorAll('[data-onglet]').forEach((b) => b.addEventListener('click', () => afficher(b.dataset.onglet)));
    const flux = Number(this.requete?.flux);
    if (Number.isInteger(flux) && flux > 0) {
      this.#flux = flux;
      this.conteneur.querySelector('.entete-page .barre-outils').hidden = true;
      this.conteneur.querySelector('.page-facture-electronique > .aide').hidden = true;
      zone('flux').hidden = false;
      await this.detail.ouvrir(flux);
      return;
    }
    await afficher(onglet);
  }
}
