import { texte, texteHtml, pluriel, icone, iconeHtml } from '@logibtp/socle/dictionnaire';
import { SUJET_FENETRE } from '../codes.js';
import { dateLocale } from '@logibtp/socle';
import { PageBase } from '@logibtp/navigation';
import { echapper, creerCombo, formatNombre, formatDate, activerOnglets } from '@logibtp/socle/ui';
import { ETATS_DEMANDE, ETATS_DEMANDE_CLOS, MOTIFS_SANS_SUITE } from '@logibtp/crm';
import { api } from '../api.js';
import { titreMenu } from '../navigation/menus.js';
import { lienElement, marqueRetard } from '../crm/crm.js';

const VUES = [
  { code: 'mes', libelle: texte('crm_btp.demandes.vues.mes.libelle'), aide: texte('crm_btp.demandes.vues.mes.aide') },
  { code: 'a_prendre', libelle: texte('crm_btp.demandes.vues.a_prendre.libelle'), aide: texte('crm_btp.demandes.vues.a_prendre.aide') },
  { code: 'creees', libelle: texte('crm_btp.demandes.vues.creees.libelle'), aide: texte('crm_btp.demandes.vues.creees.aide') },
  { code: 'toutes', libelle: texte('crm_btp.demandes.vues.toutes.libelle'), aide: texte('crm_btp.demandes.vues.toutes.aide') },
];

/** Titre d'une vue : le libellé de son entrée de menu, sinon celui de la page. */
const titreDemandes = (vue) => titreMenu(`/crm/demandes?vue=${vue}`) ?? texte('crm_btp.routes.demandes');

/** Pastille d'état d'une demande. */
export const pastilleDemande = (d) => `<span class="crm-etat crm-dem-${String(d.etat).toLowerCase()}">${echapper(ETATS_DEMANDE.find((e) => e.valeur === d.etat)?.libelle ?? d.etat)}${d.motif ? ` · ${echapper(MOTIFS_SANS_SUITE.find((m) => m.valeur === d.motif)?.libelle ?? d.motif)}` : ''}</span>`;

/**
 * Demandes (module CRM, veille commerciale) : `/crm/demandes?vue=&etat=&recherche=`. Pré-dossiers suivis avant la
 * création du projet, triés par réponse attendue ; prise en charge des demandes en attente dans mes services.
 */
export class PageDemandesCrm extends PageBase {
  icone = icone('crm_btp_demandes');

  async ouvrir() {
    const app = this.app;
    const r = this.requete;
    this.filtre = { vue: VUES.some((v) => v.code === r.vue) ? r.vue : 'toutes', etat: r.etat ?? 'ouvertes', recherche: r.recherche ?? '', page: 1 };
    this.titre = titreDemandes(this.filtre.vue);
    this.conteneur.innerHTML = `<div class="page-parametres page-crm"><div class="entete-page"><h1 class="page-titre">${iconeHtml('crm_btp_demandes')} <span data-titre>${echapper(this.titre)}</span></h1></div>
      <nav class="onglets crm-vues">${VUES.map((v) => `<button type="button" data-vue="${v.code}" title="${echapper(v.aide)}">${echapper(v.libelle)}</button>`).join('')}</nav>
      <div class="crm-filtres"><input type="search" data-recherche placeholder="${texteHtml('crm_btp.demandes.recherche')}" value="${echapper(this.filtre.recherche)}"><span data-etat></span>
        <button type="button" class="principal" data-nouvelle title="${texteHtml('crm_btp.demandes.nouvelle_titre')}">${iconeHtml('ajouter')} ${texteHtml('crm_btp.demandes.nouvelle')}</button></div>
      <div data-corps></div></div>`;
    activerOnglets(this.conteneur.querySelector('.crm-vues'), { selecteur: '[data-vue]', panneau: () => this.conteneur.querySelector('[data-corps]') });
    const $ = (s) => this.conteneur.querySelector(s);
    this.conteneur.querySelectorAll('[data-vue]').forEach((b) => b.addEventListener('click', () => { this.filtre.vue = b.dataset.vue; this.filtre.page = 1; this.charger(); }));
    const etat = creerCombo({ options: [{ valeur: 'ouvertes', libelle: texte('crm_btp.liste.ouvertes') }, ...ETATS_DEMANDE], valeur: this.filtre.etat });
    etat.addEventListener('change', () => { this.filtre.etat = etat.valeurCombo; this.filtre.page = 1; this.charger(); });
    $('[data-etat]').replaceWith(etat);
    let minuterie;
    $('[data-recherche]').addEventListener('input', (e) => { clearTimeout(minuterie); minuterie = setTimeout(() => { this.filtre.recherche = e.target.value; this.filtre.page = 1; this.charger(); }, 300); });
    $('[data-nouvelle]').addEventListener('click', (e) => app.naviguer('/crm/demande/nouveau', { nouvelleFenetre: e.ctrlKey || e.shiftKey }));
    this.desabonner = app.abonner(SUJET_FENETRE.CRM, () => this.charger());
    await this.charger();
  }

  urlCourante() {
    const f = this.filtre;
    if (!f) return null;
    return `/crm/demandes?${new URLSearchParams(Object.entries({ vue: f.vue, etat: f.etat === 'ouvertes' ? '' : f.etat, recherche: f.recherche }).filter(([, v]) => v))}`;
  }

  async reprendre() { await this.charger(); }

  fermer() { this.desabonner?.(); }

  async charger() {
    const corps = this.conteneur.querySelector('[data-corps]');
    if (!corps) return;
    this.conteneur.querySelectorAll('[data-vue]').forEach((b) => b.classList.toggle('actif', b.dataset.vue === this.filtre.vue));
    this.titre = titreDemandes(this.filtre.vue);
    this.conteneur.querySelector('[data-titre]').textContent = this.titre;
    this.app.routeur?.remplacerUrl(this.urlCourante());
    let page;
    try { page = await api.crm.demandes({ ...this.filtre, taille: 50 }); } catch (e) { corps.innerHTML = `<p class="erreur">${echapper(e.message)}</p>`; return; }
    if (!page.demandes.length) { corps.innerHTML = `<p class="aide">${texteHtml('crm_btp.demandes.aucune')}</p>`; return; }
    const pages = Math.ceil(page.total / page.taille);
    const aujourdhui = dateLocale();
    corps.innerHTML = `<table class="crm-table"><thead><tr><th>${texteHtml('crm_btp.demandes.numero')}</th><th>${texteHtml('crm_btp.liste.objet')}</th><th>${texteHtml('crm_btp.demandes.tiers')}</th><th>${texteHtml('crm_btp.liste.etat')}</th><th>${texteHtml('crm_btp.liste.responsable')}</th><th>${texteHtml('crm_btp.demandes.reponse')}</th><th class="nombre">${texteHtml('crm_btp.demandes.montant')}</th><th>${texteHtml('crm_btp.demandes.projet')}</th><th></th></tr></thead>
      <tbody>${page.demandes.map((d) => {
        const clos = ETATS_DEMANDE_CLOS.includes(d.etat);
        return `<tr class="${clos ? 'discret' : ''}"><td><a href="/crm/demande/${d.id}">${echapper(d.numero)}</a></td><td>${echapper(d.objet)}${d.nb_notes ? ` <span class="aide">${iconeHtml('crm_btp_note')} ${d.nb_notes}</span>` : ''}</td>
          <td>${lienElement(d.tiers)}</td><td>${pastilleDemande(d)}</td><td>${echapper(d.responsable ?? (d.service ? texte('crm_btp.liste.service_a_prendre', { service: d.service }) : ''))}</td>
          <td class="${!clos && d.echeance && d.echeance < aujourdhui ? 'crm-retard' : ''}">${!clos && d.echeance && d.echeance < aujourdhui ? marqueRetard() : ''}${d.echeance ? formatDate(d.echeance) : ''}</td>
          <td class="nombre">${formatNombre(d.montant_estime, 0)}</td><td>${lienElement(d.cible)}</td>
          <td>${d.a_prendre ? `<button type="button" data-prendre="${d.id}">${texteHtml('crm_btp.liste.prendre')}</button>` : ''}</td></tr>`;
      }).join('')}</tbody></table>
      <p class="aide">${echapper(pluriel('crm_btp.demandes.nb', page.total))}${pages > 1 ? ` · ${texteHtml('crm_btp.liste.page', { page: page.page, pages })} <button type="button" data-page="-1" ${page.page <= 1 ? 'disabled' : ''}>${iconeHtml('precedent')}</button> <button type="button" data-page="1" ${page.page >= pages ? 'disabled' : ''}>${iconeHtml('suivant')}</button>` : ''}</p>`;
    corps.querySelectorAll('[data-prendre]').forEach((b) => b.addEventListener('click', async () => {
      try { await api.crm.prendreDemande(Number(b.dataset.prendre)); this.app.message(texte('crm_btp.demandes.prise'), 'succes'); this.app.publier(SUJET_FENETRE.CRM, {}); } catch (e) { this.app.erreur(e); }
    }));
    corps.querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { this.filtre.page += Number(b.dataset.page); this.charger(); }));
  }
}
