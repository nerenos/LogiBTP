import { texte, texteHtml, icone, iconeHtml } from '@logibtp/socle/dictionnaire';
import { PageBase } from '@logibtp/navigation';
import { aujourdhui } from '@logibtp/socle';
import { echapper, formatDate, formatHeure, formatJour, lirePreferences, ecrirePreferences } from '@logibtp/socle/ui';
import { VUE_AGENDA, joursAgenda, decalerAgenda, bornesAgenda, repartirAgenda } from '@logibtp/crm';
import { SUJET_FENETRE } from '../codes.js';
import { api } from '../api.js';
import { iconeNature, lienElement, marqueProtegee, marqueRetard, echeanceNote, estClose, pastilleEtat } from '../crm/crm.js';

/** Heure proposée pour un rendez-vous créé depuis un jour de l'agenda, et sa durée. */
const HEURE_RDV = 9;
const DUREE_RDV_HEURES = 1;

/** Adresse d'un nouveau rendez-vous le jour donné (9 h, une heure). */
export function urlRendezVous(jour) {
  const debut = new Date(`${jour}T00:00:00`);
  debut.setHours(HEURE_RDV);
  const fin = new Date(debut);
  fin.setHours(HEURE_RDV + DUREE_RDV_HEURES);
  return `/crm/note/nouveau?${new URLSearchParams({ echeance: debut.toISOString(), fin: fin.toISOString() })}`;
}

/**
 * Mon agenda (module CRM, B1227A M10) : `/crm/agenda?vue=jour|semaine&date=AAAA-MM-JJ`. Rendez-vous (début et fin) et
 * échéances des notes dont je suis responsable ou destinataire, une colonne par jour ; vue gardée dans le navigateur.
 */
export class PageAgendaCrm extends PageBase {
  icone = icone('crm_btp_agenda');

  async ouvrir() {
    const r = this.requete;
    this.titre = texte('crm_btp.routes.agenda');
    this.vue = [r.vue, lirePreferences().crmVueAgenda].find((v) => Object.values(VUE_AGENDA).includes(v)) ?? VUE_AGENDA.SEMAINE;
    this.date = this.#dateValable(r.date) ? r.date : aujourdhui();
    const vues = [VUE_AGENDA.JOUR, VUE_AGENDA.SEMAINE];
    this.conteneur.innerHTML = `<div class="page-parametres page-crm-agenda"><div class="entete-page"><h1 class="page-titre">${iconeHtml('crm_btp_agenda')} ${texteHtml('crm_btp.routes.agenda')}</h1></div>
      <div class="crm-agenda-barre">
        <button type="button" data-sens="-1" title="${texteHtml('crm_btp.agenda.precedent')}" aria-label="${texteHtml('crm_btp.agenda.precedent')}">${iconeHtml('precedent')}</button>
        <button type="button" data-aujourdhui>${texteHtml('crm_btp.agenda.aujourdhui')}</button>
        <button type="button" data-sens="1" title="${texteHtml('crm_btp.agenda.suivant')}" aria-label="${texteHtml('crm_btp.agenda.suivant')}">${iconeHtml('suivant')}</button>
        <input type="date" data-date value="${this.date}" aria-label="${texteHtml('crm_btp.agenda.date')}" title="${texteHtml('crm_btp.agenda.date')}">
        <span role="group" aria-label="${texteHtml('crm_btp.agenda.etendue')}">${vues.map((v) => `<button type="button" data-vue="${v}">${texteHtml(`crm_btp.agenda.${v}`)}</button>`).join('')}</span>
        <strong data-periode aria-live="polite"></strong>
      </div>
      <div data-corps></div></div>`;
    const $ = (s) => this.conteneur.querySelector(s);
    const aller = (date) => { this.date = date; $('[data-date]').value = date; this.charger(); };
    this.conteneur.querySelectorAll('[data-sens]').forEach((b) => b.addEventListener('click', () => aller(decalerAgenda(this.date, this.vue, Number(b.dataset.sens)))));
    $('[data-aujourdhui]').addEventListener('click', () => aller(aujourdhui()));
    $('[data-date]').addEventListener('change', (e) => { if (this.#dateValable(e.target.value) && e.target.value !== this.date) { this.date = e.target.value; this.charger(); } });
    this.conteneur.querySelectorAll('[data-vue]').forEach((b) => b.addEventListener('click', () => { this.vue = b.dataset.vue; ecrirePreferences({ crmVueAgenda: this.vue }); this.charger(); }));
    this.desabonner = this.app.abonner(SUJET_FENETRE.CRM, () => this.charger());
    await this.charger();
  }

  #dateValable(d) { return /^\d{4}-\d{2}-\d{2}$/.test(d ?? '') && !Number.isNaN(new Date(d).getTime()); }

  urlCourante() { return this.date ? `/crm/agenda?${new URLSearchParams({ vue: this.vue, date: this.date })}` : null; }

  async reprendre() { await this.charger(); }

  fermer() { this.desabonner?.(); }

  async charger() {
    const corps = this.conteneur.querySelector('[data-corps]');
    if (!corps) return;
    this.app.routeur?.remplacerUrl(this.urlCourante());
    this.conteneur.querySelectorAll('[data-vue]').forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.vue === this.vue)); b.classList.toggle('actif', b.dataset.vue === this.vue); });
    const jours = joursAgenda(this.date, this.vue);
    this.conteneur.querySelector('[data-periode]').textContent = jours.length > 1
      ? texte('crm_btp.liste.plage', { debut: formatDate(jours[0]), fin: formatDate(jours[jours.length - 1]) }) : formatJour(jours[0], { longueur: 'semaine' });
    // Réponse d'une période quittée entre-temps : ignorée.
    const demande = this.demande = Symbol('agenda');
    let notes;
    try { notes = await api.crm.agenda(bornesAgenda(jours)); } catch (e) { if (demande === this.demande) corps.innerHTML = `<p class="erreur">${echapper(e.message)}</p>`; return; }
    if (demande !== this.demande) return;
    corps.innerHTML = this.rendreJours(repartirAgenda(notes, jours));
  }

  rendreJours(jours) {
    const ici = aujourdhui();
    return `<div class="crm-agenda${jours.length === 1 ? ' crm-agenda-jour-seul' : ''}">${jours.map(({ jour, notes }) => {
      const libelle = formatJour(jour, { longueur: 'semaine' });
      const nouveau = texteHtml('crm_btp.agenda.nouveau', { jour: libelle });
      return `<section class="crm-agenda-jour${jour === ici ? ' crm-agenda-ici' : ''}" ${jour === ici ? 'aria-current="date"' : ''}>
        <h2>${echapper(libelle)} <a href="${echapper(urlRendezVous(jour))}" title="${nouveau}" aria-label="${nouveau}">${iconeHtml('ajouter')}</a></h2>
        ${notes.length ? `<ul>${notes.map((x) => this.rendreNote(x)).join('')}</ul>` : `<p class="aide">${texteHtml('crm_btp.agenda.rien')}</p>`}</section>`;
    }).join('')}</div>`;
  }

  rendreNote({ note: n, suite }) {
    const retard = echeanceNote(n).classe;
    const heure = suite ? `${texteHtml('crm_btp.agenda.suite')}, ${texteHtml('crm_btp.agenda.fin_a', { heure: formatHeure(n.fin) })}`
      : n.fin ? texteHtml('crm_btp.liste.plage', { debut: formatHeure(n.echeance), fin: formatHeure(n.fin) }) : echapper(formatHeure(n.echeance));
    return `<li class="crm-agenda-note${n.fin ? ' crm-agenda-rdv' : ''}${estClose(n) ? ' discret' : ''}">
      <span class="crm-agenda-heure ${retard}">${retard ? marqueRetard() : ''}${heure}</span>
      <a href="/crm/note/${n.id}">${n.icone ?? iconeNature(n.nature)} ${marqueProtegee(n)}${echapper(n.objet)}</a>
      ${n.element ? `<span class="aide">${lienElement(n.element)}</span>` : ''}${estClose(n) ? pastilleEtat(n) : ''}</li>`;
  }
}
