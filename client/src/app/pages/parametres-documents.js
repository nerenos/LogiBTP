import { texte, texteHtml, icone, iconeHtml } from '@logibtp/socle/dictionnaire';
import { MODULE_FACULTATIF } from '../codes.js';
import { PageBase } from '@logibtp/navigation';
import { ParametrageAffichageDocument, ParametrageStylesLignes, ParametrageZonesEntete, variablesTexteDocument } from '@logibtp/document/ui';
import { echapper, lireNombre, formatLibre, creerCombo, editerLibelle, htmlSur } from '@logibtp/socle/ui';
import { FAMILLES_REGLE, BASE_ECHEANCE, acompteCondition } from '@logibtp/document';
import { api } from '../api.js';
import { SuiviModifications } from './suivi-modifications.js';

/**
 * Échéances d'une condition de paiement en texte : « 30% 0j; 70% 30j FM » (FM : fin de mois, « le 10 » : jour fixe,
 * « FM le 15 » : fin de mois puis le 15 du mois suivant ; « 30% commande; 70% réception 30j » : à la commande, à la réception,
 * code de mode de règlement facultatif en fin d'échéance, ex. « 100% 45j FM LCR »).
 */
export function formaterEcheances(lignes) {
  const evenement = { [BASE_ECHEANCE.COMMANDE]: 'commande', [BASE_ECHEANCE.RECEPTION]: 'réception' };
  return (lignes ?? []).map((l) => `${formatLibre(l.pct)}% ${evenement[l.base] ? `${evenement[l.base]}${l.delai ? ` ${l.delai}j` : ''}` : `${l.delai}j`}${l.base === 'FIN_MOIS' ? ' FM' : l.base === 'JOUR' ? ` le ${l.jour}` : l.base === 'FIN_MOIS_JOUR' ? ` FM le ${l.jour}` : ''}${l.mode ? ` ${l.mode}` : ''}`).join('; ');
}

/** Lecture du texte des échéances ; null si une échéance est mal écrite. */
export function lireEcheances(saisie) {
  const res = [];
  for (const partie of String(saisie ?? '').split(';').map((x) => x.trim()).filter(Boolean)) {
    const e = /^([\d.,]+)\s*%\s*(?:à\s+la\s+)?(commande|r[ée]ception)(?:\s+(\d+)\s*j)?(?:\s+([A-Za-z]+))?$/i.exec(partie);
    if (e) {
      const ligne = { pct: lireNombre(e[1]), delai: Number(e[3] ?? 0), base: /^c/i.test(e[2]) ? BASE_ECHEANCE.COMMANDE : BASE_ECHEANCE.RECEPTION };
      if (e[4]) ligne.mode = e[4].toUpperCase();
      res.push(ligne);
      continue;
    }
    const m = /^([\d.,]+)\s*%\s*(\d+)\s*j(?:\s+(FM(?:\s+le\s+(\d+))?|le\s+(\d+)))?(?:\s+([A-Za-z]+))?$/i.exec(partie);
    if (!m) return null;
    const base = !m[3] ? 'NET' : m[4] ? 'FIN_MOIS_JOUR' : m[5] ? 'JOUR' : 'FIN_MOIS';
    const ligne = { pct: lireNombre(m[1]), delai: Number(m[2]), base };
    if (m[4] || m[5]) ligne.jour = Number(m[4] ?? m[5]);
    if (m[6]) ligne.mode = m[6].toUpperCase();
    res.push(ligne);
  }
  return res;
}

/** Paramétrage des documents : étiquettes de lignes, couleurs des modes de vente, seuils de solde, conditions de paiement. */
export class PageParametresDocuments extends PageBase {
  icone = icone('parametres_btp_documents');
  #suivi = null;

  /** Une section modifiée et pas enregistrée : question du routeur avant de quitter la page. */
  get modifiee() { return this.#suivi?.modifiee ?? false; }

  /** Message de la page ; un succès (ou un message sans niveau) suit un enregistrement : sa section n'est plus modifiée. */
  message(t, niveau) {
    if (!niveau || niveau === 'succes') this.#suivi?.enregistree();
    this.app.message(t, niveau);
  }

  async ouvrir() {
    const app = this.app;
    this.titre = texte('parametres_btp.documents.titre');
    this.conteneur.innerHTML = `<div class="page-parametres"><div class="entete-page"><h1 class="page-titre">${iconeHtml('parametres_btp_documents')} ${texteHtml('parametres_btp.documents.titre')}</h1></div><div class="corps"></div>
      <h2>${texteHtml('document.styles.titre')}</h2><div class="styles-lignes"></div>
      <h2>${texteHtml('document.zones.titre')}</h2><div class="zones-entete"></div>
      <h2>${texteHtml('parametres_btp.documents.solde.titre')}</h2><div class="seuils-solde"></div>
      <h2>${texteHtml('parametres_btp.documents.conditions.titre')}</h2><div class="conditions-paiement"></div>
      <h2>${texteHtml('parametres_btp.documents.acomptes.titre')}</h2><div class="mode-acomptes"></div>
      <h2>${texteHtml('parametres_btp.documents.textes.titre')}</h2><div class="textes-types"></div>
      <h2>${texteHtml('parametres_btp.documents.regles.titre')}</h2><div class="regles-documents"></div>
      ${app.moduleActif(MODULE_FACULTATIF.EXECUTION) ? `<h2>${texteHtml('parametres_btp.documents.ordres.titre')}</h2><div class='types-ordres'></div>` : ''}</div>`;
    if (app.estAdmin()) this.#suivi = new SuiviModifications(this.conteneur.firstElementChild, '.page-parametres > div');
    const fournisseur = {
      etiquettes: () => api.etiquettesLigne(), enregistrerEtiquettes: (l) => api.enregistrerEtiquettesLigne(l),
      couleursTypePrix: () => api.couleursTypePrix(), enregistrerCouleurs: (l) => api.enregistrerCouleursTypePrix(l),
    };
    const p = new ParametrageAffichageDocument(this.conteneur.querySelector('.corps'), { fournisseur, admin: app.estAdmin(), message: (t, n) => this.message(t, n) });
    await p.ouvrir();
    await new ParametrageStylesLignes(this.conteneur.querySelector('.styles-lignes'), {
      fournisseur: { styles: () => api.stylesLignes(), enregistrer: (l) => api.enregistrerStylesLignes(l), types: async () => (await api.typesDocument()).filter((t) => t.tyd_actif !== false) },
      admin: app.estAdmin(), message: (t, n) => this.message(t, n),
    }).ouvrir();
    await new ParametrageZonesEntete(this.conteneur.querySelector('.zones-entete'), {
      fournisseur: {
        zones: () => api.zonesEntete(), creer: (d) => api.creerZoneEntete(d), modifier: (c, m) => api.modifierZoneEntete(c, m), supprimer: (c) => api.supprimerZoneEntete(c),
        types: async () => (await api.typesDocument()).filter((t) => t.tyd_actif !== false),
      },
      admin: app.estAdmin(), message: (t, n) => this.message(t, n),
    }).ouvrir();
    await this.ouvrirSeuils(this.conteneur.querySelector('.seuils-solde'));
    await this.ouvrirConditions(this.conteneur.querySelector('.conditions-paiement'));
    await this.ouvrirAcomptes(this.conteneur.querySelector('.mode-acomptes'));
    await this.ouvrirTextes(this.conteneur.querySelector('.textes-types'));
    await this.ouvrirRegles(this.conteneur.querySelector('.regles-documents'));
    const ordres = this.conteneur.querySelector('.types-ordres');
    if (ordres) await this.ouvrirTypesOrdres(ordres);
  }

  /**
   * Types d'ordres du module Exécution (E25, E39) : activation (un type ne se désactive que lorsque tous ses ordres sont
   * terminés) et service par défaut d'un nouvel ordre.
   */
  async ouvrirTypesOrdres(zone) {
    const app = this.app;
    const [types, services] = await Promise.all([api.execution.types(), api.services()]);
    const admin = app.estAdmin();
    const options = services.filter((x) => x.actif).map((x) => ({ valeur: x.id, libelle: x.libelle, detail: x.code }));
    zone.innerHTML = `<p class="aide">${texteHtml('parametres_btp.documents.ordres.aide')}</p>
      <table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('parametres_btp.documents.ordres.type')}</th><th>${texteHtml('commun.code')}</th><th>${texteHtml('parametres_btp.documents.actif')}</th><th>${texteHtml('parametres_btp.documents.ordres.service')}</th><th>${texteHtml('parametres_btp.documents.ordres.non_termines')}</th><th class="cellule-boutons"></th></tr></thead><tbody>
      ${types.map((t, i) => `<tr data-i="${i}"><td>${echapper(t.libelle)}</td><td>${echapper(t.code)}</td>
        <td><input type="checkbox" data-actif ${t.actif ? 'checked' : ''} ${admin ? '' : 'disabled'}></td><td data-service></td>
        <td class="nombre">${t.en_cours || ''}</td>
        <td class="cellule-boutons">${admin ? `<button type="button" data-enregistrer title="${texteHtml('commun.enregistrer')}">${iconeHtml('enregistrer')}</button>` : ''}</td></tr>`).join('')}</tbody></table>`;
    zone.querySelectorAll('tr[data-i]').forEach((tr) => {
      const t = types[Number(tr.dataset.i)];
      const combo = creerCombo({ options, valeur: t.srv_id ?? '', vide: true });
      combo.readOnly = !admin;
      tr.querySelector('[data-service]').append(combo);
      tr.querySelector('[data-enregistrer]')?.addEventListener('click', async () => {
        try {
          await api.execution.enregistrerType(t.code, { actif: tr.querySelector('[data-actif]').checked, srv_id: combo.valeurCombo === '' ? null : Number(combo.valeurCombo) });
          this.message(texte('parametres_btp.documents.ordres.enregistre', { type: t.libelle }), 'succes');
          await app.chargerModules();
          await this.ouvrirTypesOrdres(zone);
        } catch (e) { this.message(e.message, 'erreur'); }
      });
    });
  }

  /**
   * Règles des documents (CONCEPTION-REGLES-DOCUMENTS.md, § 6) : par règle du catalogue, valeur globale (ou défaut) et
   * surcharges par famille ou par type ; le plus précis l'emporte.
   */
  async ouvrirRegles(zone) {
    const app = this.app;
    let [p, types] = await Promise.all([api.reglesDocuments(), api.typesDocument()]);
    const admin = app.estAdmin();
    const niveaux = [{ valeur: '', libelle: texte('parametres_btp.documents.regles.global') }, ...FAMILLES_REGLE.map(([v, l]) => ({ valeur: `F:${v}`, libelle: l })),
      ...types.map((t) => ({ valeur: `T:${t.tyd_code}`, libelle: t.tyd_libelle, detail: t.tyd_code }))];
    const niveauDe = (r) => (r.type ? `T:${r.type}` : r.famille ? `F:${r.famille}` : '');
    const texteValeur = (d, v) => (d.genre === 'BOOLEEN' ? texte(v ? 'commun.oui' : 'commun.non') : v === null || v === undefined ? '—' : String(v));
    const EFFETS = { BLOQUANT: 'parametres_btp_bloquant', AVERTISSEMENT: 'avertissement' };
    const rendre = () => {
      zone.innerHTML = `<p class="aide">${texteHtml('parametres_btp.documents.regles.aide', { bloquant: icone('parametres_btp_bloquant'), avertissement: icone('avertissement') })}</p>
        <table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('parametres_btp.documents.regles.regle')}</th><th>${texteHtml('parametres_btp.documents.regles.defaut')}</th><th>${texteHtml('parametres_btp.documents.regles.valeurs')}</th><th></th></tr></thead><tbody>
        ${p.catalogue.map((d) => `<tr data-code="${d.code}"><td title="${echapper(d.description)}">${EFFETS[d.effet] ? iconeHtml(EFFETS[d.effet]) : ''} ${echapper(d.libelle)}
          <br><small class="aide">${echapper(d.description)}</small></td><td>${echapper(texteValeur(d, d.defaut))}</td>
          <td>${p.regles.map((r, i) => (r.code === d.code ? `<div class="regle-niveau" data-i="${i}"><span data-niveau></span> <span data-valeur></span>
            ${admin ? `<button type="button" data-retirer title="${texteHtml('parametres_btp.documents.regles.retirer')}">${iconeHtml('retirer')}</button>` : ''}</div>` : '')).join('')}</td>
          <td>${admin ? `<button type="button" data-ajouter title="${texteHtml('parametres_btp.documents.regles.ajouter')}">${iconeHtml('ajouter')}</button>` : ''}</td></tr>`).join('')}
        </tbody></table>
        ${admin ? `<div class="boutons"><button type="button" class="principal" data-enregistrer>${texteHtml('parametres_btp.documents.regles.enregistrer')}</button></div>` : ''}`;
      const catalogue = new Map(p.catalogue.map((d) => [d.code, d]));
      zone.querySelectorAll('.regle-niveau').forEach((div) => {
        const r = p.regles[Number(div.dataset.i)];
        const d = catalogue.get(r.code);
        const niveau = creerCombo({ options: niveaux, valeur: niveauDe(r), vide: false });
        niveau.readOnly = !admin;
        niveau.addEventListener('change', () => {
          const v = niveau.valeurCombo;
          r.famille = v.startsWith('F:') ? v.slice(2) : null;
          r.type = v.startsWith('T:') ? v.slice(2) : null;
        });
        div.querySelector('[data-niveau]').replaceWith(niveau);
        let champ;
        if (d.genre === 'BOOLEEN') {
          champ = document.createElement('input');
          champ.type = 'checkbox';
          champ.checked = r.valeur === true;
          champ.disabled = !admin;
          champ.addEventListener('change', () => { r.valeur = champ.checked; });
        } else if (d.genre === 'CHOIX') {
          champ = creerCombo({ options: (d.choix ?? []).map((c) => ({ valeur: c, libelle: c })), valeur: r.valeur ?? '', vide: false });
          champ.readOnly = !admin;
          champ.addEventListener('change', () => { r.valeur = champ.valeurCombo; });
        } else {
          champ = document.createElement('input');
          champ.size = 8;
          champ.value = r.valeur ?? '';
          champ.disabled = !admin;
          champ.addEventListener('change', () => { const n = lireNombre(champ.value); r.valeur = n === null || n === undefined ? null : Number(n); });
        }
        div.querySelector('[data-valeur]').replaceWith(champ);
      });
      zone.querySelectorAll('[data-retirer]').forEach((b) => b.addEventListener('click', () => { p.regles.splice(Number(b.closest('.regle-niveau').dataset.i), 1); rendre(); }));
      zone.querySelectorAll('[data-ajouter]').forEach((b) => b.addEventListener('click', () => {
        const d = catalogue.get(b.closest('tr').dataset.code);
        p.regles.push({ code: d.code, famille: null, type: null, valeur: d.defaut, actif: true });
        rendre();
      }));
      zone.querySelector('[data-enregistrer]')?.addEventListener('click', async () => {
        try {
          p = await api.enregistrerReglesDocuments(p.regles);
          this.message(texte('parametres_btp.documents.regles.enregistrees'), 'succes');
          rendre();
        } catch (e) { this.message(e.message, 'erreur'); }
      });
    };
    rendre();
  }

  /**
   * Mode d'acompte de la société (CONCEPTION-MARCHES-REGLEMENTS.md, 11.1) : avance de trésorerie (reçu sans TVA) ou
   * chiffre d'affaires (facture d'acompte avec TVA) ; il ne change plus une fois un acompte créé.
   */
  /**
   * Modèles des textes d'introduction et de conclusion par type de document : recopiés dans les documents créés ensuite
   * (puis modifiables dans chaque document) ; variables comme les libellés des lignes.
   */
  async ouvrirTextes(zone) {
    const app = this.app;
    const types = (await api.typesDocument()).filter((t) => t.tyd_actif !== false);
    zone.innerHTML = `<p class="aide">${texteHtml('parametres_btp.documents.textes.aide')}</p>
      <p data-hors-saisie>${texteHtml('parametres_btp.documents.textes.type')} <span data-type></span></p><div class="textes-modele"></div>`;
    const combo = creerCombo({ options: types.map((t) => ({ valeur: t.tyd_code, libelle: t.tyd_libelle })), valeur: types[0]?.tyd_code ?? null, vide: false });
    zone.querySelector('[data-type]').replaceWith(combo);
    const corps = zone.querySelector('.textes-modele');
    let textes = { intro_html: null, fin_html: null };
    const rendre = () => {
      const bloc = (cle, titre) => `<div class="texte-document"><div class="texte-document-titre"><strong>${echapper(titre)}</strong>
          ${app.estAdmin() ? `<button type="button" data-modifier="${cle}">${iconeHtml('parametres_btp_modifier')} ${texteHtml('commun.modifier')}</button>` : ''}</div>
        <div class="texte-document-apercu">${textes[`${cle}_html`] ? htmlSur(textes[`${cle}_html`]) : `<span class="aide">${texteHtml('parametres_btp.documents.textes.aucun')}</span>`}</div></div>`;
      corps.innerHTML = `${bloc('intro', texte('parametres_btp.documents.textes.intro'))}${bloc('fin', texte('parametres_btp.documents.textes.fin'))}
        ${app.estAdmin() ? `<p><button type="button" class="principal" data-enregistrer>${texteHtml('parametres_btp.documents.textes.enregistrer')}</button></p>` : ''}`;
      corps.querySelectorAll('[data-modifier]').forEach((b) => b.addEventListener('click', async () => {
        const cle = `${b.dataset.modifier}_html`;
        const v = await editerLibelle({ html: textes[cle] ?? '', titre: `${combo.value} · ${b.dataset.modifier === 'intro' ? 'introduction' : 'conclusion'}`, variables: variablesTexteDocument() });
        if (v !== undefined) { textes = { ...textes, [cle]: v || null }; rendre(); corps.dispatchEvent(new Event('input', { bubbles: true })); }
      }));
      corps.querySelector('[data-enregistrer]')?.addEventListener('click', async () => {
        try {
          textes = await api.enregistrerTextesType(combo.valeurCombo, textes);
          this.message(texte('parametres_btp.documents.textes.enregistres'), 'succes');
          rendre();
        } catch (e) { this.message(e.message, 'erreur'); }
      });
    };
    const charger = async () => { textes = await api.textesType(combo.valeurCombo); rendre(); };
    combo.addEventListener('change', () => charger().catch((e) => this.message(e.message, 'erreur')));
    await charger();
  }

  async ouvrirAcomptes(zone) {
    const app = this.app;
    const mode = await api.modeAcomptes();
    zone.innerHTML = `<p class="aide">${texteHtml('parametres_btp.documents.acomptes.aide')}</p>
      <p>${texteHtml('parametres_btp.documents.acomptes.mode')} <span data-mode></span> ${app.estAdmin() ? `<button type="button" class="principal" data-enregistrer>${texteHtml('parametres_btp.documents.acomptes.enregistrer')}</button>` : ''}</p>`;
    const combo = creerCombo({ options: [{ valeur: 'TRESORERIE', libelle: texte('parametres_btp.documents.acomptes.TRESORERIE') }, { valeur: 'CA', libelle: texte('parametres_btp.documents.acomptes.CA') }], valeur: mode.mode, vide: false });
    combo.readOnly = !app.estAdmin();
    zone.querySelector('[data-mode]').replaceWith(combo);
    zone.querySelector('[data-enregistrer]')?.addEventListener('click', async () => {
      try {
        await api.enregistrerModeAcomptes(combo.valeurCombo);
        this.message(texte('parametres_btp.documents.acomptes.enregistre'), 'succes');
      } catch (e) { this.message(e.message, 'erreur'); }
    });
  }

  /**
   * Conditions de paiement (échéancier des factures et avoirs à leur validation) et condition par défaut des ventes et
   * des achats, quand ni le document ni le tiers n'en donnent.
   */
  async ouvrirConditions(zone) {
    const app = this.app;
    let [conditions, defauts] = await Promise.all([api.conditionsPaiement(), api.conditionsDefaut()]);
    const admin = app.estAdmin();
    const ro = admin ? '' : 'disabled';
    const rendre = () => {
      zone.innerHTML = `<p class="aide">${texteHtml('parametres_btp.documents.conditions.aide')}</p>
        <table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('commun.code')}</th><th>${texteHtml('commun.libelle')}</th><th>${texteHtml('parametres_btp.documents.conditions.echeances')}</th><th title="${texteHtml('parametres_btp.documents.conditions.acompte_aide')}">${texteHtml('parametres_btp.documents.conditions.acompte')}</th><th>${texteHtml('parametres_btp.documents.actif')}</th><th></th></tr></thead>
        <tbody>${conditions.map((c, i) => `<tr data-i="${i}">
          <td><input data-c="code" size="10" maxlength="20" value="${echapper(c.code)}" ${ro}></td>
          <td><input data-c="libelle" size="30" maxlength="100" value="${echapper(c.libelle)}" ${ro}></td>
          <td><input data-c="lignes" size="44" value="${echapper(formaterEcheances(c.lignes))}" ${ro}></td>
          <td><input data-c="acompte" inputmode="decimal" size="5" placeholder="${echapper(formatLibre(acompteCondition({ lignes: c.lignes })))}" title="${texteHtml('parametres_btp.documents.conditions.acompte_aide')}" value="${echapper(formatLibre(c.acompte))}" ${ro}></td>
          <td><input type="checkbox" data-c="actif" ${c.actif ? 'checked' : ''} ${ro}></td>
          <td>${admin ? `<button type="button" data-retirer title="${texteHtml('parametres_btp.documents.conditions.retirer')}">${iconeHtml('retirer')}</button>` : ''}</td></tr>`).join('')}</tbody></table>
        ${admin ? `<div class="boutons"><button type="button" data-ajouter>${iconeHtml('ajouter')} ${texteHtml('parametres_btp.documents.conditions.ajouter')}</button></div>` : ''}
        <p>${texteHtml('parametres_btp.documents.conditions.defaut')} ${texteHtml('parametres_btp.documents.conditions.ventes')} <span data-defaut="vente"></span> ${texteHtml('parametres_btp.documents.conditions.achats')} <span data-defaut="achat"></span></p>
        ${admin ? `<div class="boutons"><button type="button" class="principal" data-enregistrer>${texteHtml('parametres_btp.documents.conditions.enregistrer')}</button></div>` : ''}`;
      const options = conditions.filter((c) => c.actif).map((c) => ({ valeur: c.code, libelle: c.libelle, detail: c.code }));
      for (const place of zone.querySelectorAll('[data-defaut]')) {
        const combo = creerCombo({ options, valeur: defauts[place.dataset.defaut] ?? '' });
        combo.readOnly = !admin;
        combo.addEventListener('change', () => { defauts[place.dataset.defaut] = combo.valeurCombo || null; });
        place.replaceWith(combo);
      }
      zone.querySelectorAll('[data-retirer]').forEach((b) => b.addEventListener('click', () => {
        lire();
        conditions.splice(Number(b.closest('tr').dataset.i), 1);
        rendre();
      }));
      zone.querySelector('[data-ajouter]')?.addEventListener('click', () => {
        lire();
        conditions.push({ code: '', libelle: '', lignes: [], ordre: conditions.length + 1, actif: true });
        rendre();
        zone.querySelector('tbody tr:last-child [data-c="code"]')?.focus();
      });
      zone.querySelector('[data-enregistrer]')?.addEventListener('click', async () => {
        const erreur = lire();
        if (erreur) { this.message(erreur, 'avertissement'); return; }
        try {
          conditions = await api.enregistrerConditionsPaiement(conditions.map((c, i) => ({ ...c, ordre: i + 1 })));
          defauts = await api.enregistrerConditionsDefaut(defauts);
          this.message(texte('parametres_btp.documents.conditions.enregistrees'), 'succes');
          rendre();
        } catch (e) { this.message(e.message, 'erreur'); }
      });
    };
    // Saisie relue dans la liste ; renvoie le premier message d'erreur.
    const lire = () => {
      let erreur = null;
      for (const tr of zone.querySelectorAll('tbody tr')) {
        const c = conditions[Number(tr.dataset.i)];
        c.code = tr.querySelector('[data-c="code"]').value.trim().toUpperCase();
        c.libelle = tr.querySelector('[data-c="libelle"]').value.trim();
        c.actif = tr.querySelector('[data-c="actif"]').checked;
        const lignes = lireEcheances(tr.querySelector('[data-c="lignes"]').value);
        if (lignes === null) erreur ??= texte('parametres_btp.documents.conditions.erreur', { condition: c.code || texte('parametres_btp.documents.conditions.ajouter') });
        else c.lignes = lignes;
        const acompte = tr.querySelector('[data-c="acompte"]').value.trim();
        const pct = acompte === '' ? null : lireNombre(acompte);
        if (acompte !== '' && !(Number(pct) > 0 && Number(pct) <= 100)) erreur ??= texte('parametres_btp.documents.conditions.acompte_erreur', { condition: c.code });
        else c.acompte = pct;
      }
      return erreur;
    };
    rendre();
  }

  /**
   * Seuils de solde automatique (achats, ventes) : à la validation d'un BL ou d'une facture, une ligne dont le reste
   * passe sous le seuil (en % de la quantité du parent, ou en quantité) solde la ligne du parent.
   */
  async ouvrirSeuils(zone) {
    const app = this.app;
    const seuils = await api.seuilsSolde();
    const admin = app.estAdmin();
    const ro = admin ? '' : 'disabled';
    const ligne = (cle, libelle) => `<tr><th>${echapper(libelle)}</th>
      <td><input data-famille="${cle}" data-c="pct" inputmode="decimal" size="6" value="${formatLibre(seuils[cle]?.pct ?? 0)}" ${ro}> %</td>
      <td><input data-famille="${cle}" data-c="qte" inputmode="decimal" size="8" value="${formatLibre(seuils[cle]?.qte ?? 0)}" ${ro}></td></tr>`;
    zone.innerHTML = `<p class="aide">${texteHtml('parametres_btp.documents.solde.aide')}</p>
      <table class="tableau-compact largeur-contenu"><thead><tr><th></th><th>${texteHtml('parametres_btp.documents.solde.pct')}</th><th>${texteHtml('parametres_btp.documents.solde.qte')}</th></tr></thead>
      <tbody>${ligne('achat', texte('parametres_btp.documents.solde.achats'))}${ligne('vente', texte('parametres_btp.documents.solde.ventes'))}</tbody></table>
      ${admin ? `<div class="boutons"><button type="button" class="principal" data-enregistrer>${texteHtml('parametres_btp.documents.solde.enregistrer')}</button></div>` : ''}`;
    zone.querySelector('[data-enregistrer]')?.addEventListener('click', async () => {
      const valeurs = { achat: {}, vente: {} };
      for (const el of zone.querySelectorAll('[data-famille]')) {
        const v = lireNombre(el.value);
        if (v === undefined || v === null || Number(v) < 0) { this.message(texte('parametres_btp.documents.solde.invalide'), 'avertissement'); el.focus(); return; }
        valeurs[el.dataset.famille][el.dataset.c] = v;
      }
      try {
        await api.enregistrerSeuilsSolde(valeurs);
        this.message(texte('parametres_btp.documents.solde.enregistres'), 'succes');
      } catch (e) { this.message(e.message, 'erreur'); }
    });
  }
}
