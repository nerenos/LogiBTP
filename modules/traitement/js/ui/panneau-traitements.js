// Module Traitement, panneau : liste des traitements longs du compte (en cours, en attente, récents) ou de toute la base
// (page d'administration), état et avancement en temps réel par la diffusion, arrêt, relance, lien vers le résultat.
// Composants sans métier : l'application fournit le nom lisible de chaque traitement (`libelle`), le lien vers son
// résultat (`lien`) et les erreurs (`erreur`).
import { appelApi, SUJET_DIFFUSION, ETAT_TRAITEMENT } from '@logibtp/socle';
import { ecouter } from '@logibtp/socle/diffusion';
import { texte, texteHtml, iconeHtml } from '@logibtp/socle/dictionnaire';
import {
  echapper, formatDateHeure, creerCombo, confirmer, ouvrirModale, declarerRaccourcis, actionDe, etatTraitementHtml, libelleEtatTraitement,
} from '@logibtp/socle/ui';
import { ETATS_ACTIFS, ETATS_FINAUX, compter, trier, actionsPermises, filtrer, demandeurs, remplacer, estActive } from '../src/panneau.js';

export const GROUPE_RACCOURCIS_TRAITEMENTS = 'traitements';
declarerRaccourcis(GROUPE_RACCOURCIS_TRAITEMENTS, {
  libelle: texte('traitement.raccourcis.groupe'),
  actions: { actualiser: { libelle: texte('traitement.raccourcis.actualiser'), defaut: 'F5' } },
});

const apiParDefaut = {
  liste: () => appelApi('/api/traitements'),
  lire: (id) => appelApi(`/api/traitements/${encodeURIComponent(id)}`),
  arreter: (id) => appelApi(`/api/traitements/${encodeURIComponent(id)}/arreter`, { methode: 'POST' }),
  relancer: (id) => appelApi(`/api/traitements/${encodeURIComponent(id)}/relancer`, { methode: 'POST' }),
};

/**
 * Panneau des traitements. options : { administration (page d'administration : filtres par état et par demandeur),
 * api: { liste, lire(id), arreter(id), relancer(id) } (promesses ; par défaut les routes `/api/traitements`),
 * libelle(code) → nom lisible, lien(tache) → { texte?, aller } | null (lien vers le résultat), surChangement(taches),
 * suivre(instantane, tache) (suivi d'une tâche relancée, par exemple `suivreTraitement` du socle), erreur(e) }.
 * Écoute la diffusion tant qu'il n'est pas détruit (`detruire()`).
 */
export class PanneauTraitements {
  #zone;
  #o;
  #taches = [];
  #filtre = { etat: '', demandeur: '' };
  #arret = () => {};
  #occupe = new Set();

  constructor(zone, options = {}) {
    this.#zone = zone;
    this.#o = {
      administration: false, libelle: (code) => texte('traitement.code_inconnu', { code }), lien: () => null,
      surChangement: () => {}, suivre: () => {}, erreur: () => {}, ...options, api: { ...apiParDefaut, ...options.api },
    };
    this.#zone.addEventListener('click', (e) => this.#clic(e));
    this.#zone.addEventListener('keydown', (e) => {
      if (actionDe(e, GROUPE_RACCOURCIS_TRAITEMENTS) === 'actualiser') { e.preventDefault(); this.charger(); }
    });
    this.#arret = ecouter(SUJET_DIFFUSION.TRAITEMENTS, (m) => this.#evenement(m), { surReconnexion: () => this.charger() });
  }

  get taches() { return this.#taches; }

  /** Nombre de tâches en cours et en attente (icône de la barre). */
  get compteur() { return compter(this.#taches); }

  detruire() { this.#arret(); this.#arret = () => {}; }

  async charger() {
    try {
      this.#taches = (await this.#o.api.liste()) ?? [];
    } catch (e) {
      this.#o.erreur(e);
    }
    this.#changer();
  }

  // Les événements ne portent aucun contenu métier : seule la relecture de la tâche en a (Q5).
  async #evenement(m) {
    const id = m?.donnees?.id;
    if (!id) return;
    try {
      const tache = await this.#o.api.lire(id);
      if (tache) this.#taches = remplacer(this.#taches, tache);
    } catch {
      // Tâche d'un autre compte (404) ou coupure : on ne montre que ce que la liste du serveur donne.
      if (this.#taches.some((t) => t.id === id)) return this.charger();
      return;
    }
    this.#changer();
  }

  #changer() {
    this.#rendre();
    this.#o.surChangement(this.#taches, this.compteur);
  }

  #visibles() {
    return trier(this.#o.administration ? filtrer(this.#taches, this.#filtre) : this.#taches);
  }

  #ligne(t) {
    const a = actionsPermises(t);
    const lien = a.resultat ? this.#o.lien(t) : null;
    const barre = t.etat === ETAT_TRAITEMENT.EN_COURS && t.pourcentage != null
      ? `<span class="traitement-avancement"><span style="width:${Math.max(0, Math.min(100, Number(t.pourcentage)))}%"></span></span>` : '';
    const bouton = (action, cle, icone) => `<button type="button" data-${action}="${echapper(t.id)}" title="${echapper(texte(`traitement.${cle}_titre`))}"${this.#occupe.has(t.id) ? ' disabled' : ''}>${iconeHtml(icone)} ${texteHtml(`traitement.${cle}`)}</button>`;
    return `<tr class="${estActive(t) ? 'actif' : 'fini'}" data-id="${echapper(t.id)}">
      <td>${echapper(this.#o.libelle(t.code))}${t.rattachee ? ` <span title="${echapper(texte('traitement.rattachee'))}">${iconeHtml('traitement_liste')}</span>` : ''}${t.etape && estActive(t) ? `<small> ${echapper(t.etape)}</small>` : ''}</td>
      <td>${etatTraitementHtml(t)}${a.arret_demande ? ` <small>${texteHtml('traitement.arret_demande')}</small>` : ''}${barre}${t.erreur_message ? `<span class="traitement-erreur">${echapper(t.erreur_message)}</span>` : ''}</td>
      ${this.#o.administration ? `<td>${echapper(t.demandeur ?? '')}</td>` : ''}
      <td>${formatDateHeure(t.demande_le)}</td><td>${formatDateHeure(t.fini_le)}</td>
      <td class="actions">${a.arreter ? bouton('arreter', 'arreter', 'traitement_arreter') : ''}${a.relancer ? bouton('relancer', 'relancer', 'traitement_relancer') : ''}
        ${lien ? `<button type="button" data-resultat="${echapper(t.id)}">${iconeHtml('traitement_resultat')} ${echapper(lien.texte ?? texte('socle.traitement.voir_resultat'))}</button>` : ''}</td></tr>`;
  }

  #rendre() {
    const visibles = this.#visibles();
    const admin = this.#o.administration;
    const colonnes = ['traitement', 'etat', ...(admin ? ['demandeur'] : []), 'demande', 'fini'];
    this.#zone.innerHTML = `<div class="traitement-barre"><h2>${texteHtml(admin ? 'traitement.titre_admin' : 'traitement.titre')}</h2>
        <button type="button" data-actualiser>${iconeHtml('traitement_actualiser')} ${texteHtml('traitement.actualiser')}</button></div>
      ${admin ? '<div class="traitement-filtres" data-filtres></div>' : ''}
      ${visibles.length ? `<table class="traitement-table"><thead><tr>${colonnes.map((c) => `<th>${texteHtml(`traitement.colonnes.${c}`)}</th>`).join('')}<th></th></tr></thead>
        <tbody>${visibles.map((t) => this.#ligne(t)).join('')}</tbody></table>` : `<p class="aide">${texteHtml('traitement.aucun')}</p>`}`;
    if (admin) this.#filtres();
  }

  #filtres() {
    const zone = this.#zone.querySelector('[data-filtres]');
    const tous = { valeur: '', libelle: texte('traitement.filtres.tous') };
    const etat = creerCombo({
      options: [tous, ...[...ETATS_ACTIFS, ...ETATS_FINAUX].map((e) => ({ valeur: e, libelle: libelleEtatTraitement(e) }))], valeur: this.#filtre.etat, vide: false,
    });
    const demandeur = creerCombo({
      options: [tous, ...demandeurs(this.#taches).map((d) => ({ valeur: d, libelle: d }))], valeur: this.#filtre.demandeur, vide: false,
    });
    etat.addEventListener('change', () => { this.#filtre.etat = etat.valeurCombo; this.#rendre(); });
    demandeur.addEventListener('change', () => { this.#filtre.demandeur = demandeur.valeurCombo; this.#rendre(); });
    for (const [cle, champ] of [['etat', etat], ['demandeur', demandeur]]) {
      const label = document.createElement('label');
      label.append(`${texte(`traitement.filtres.${cle}`)} `, champ);
      zone.append(label);
    }
  }

  #clic(e) {
    const b = e.target.closest('button');
    if (!b) return;
    const tache = (id) => this.#taches.find((t) => t.id === id);
    if (b.matches('[data-actualiser]')) this.charger();
    else if (b.dataset.arreter) this.arreter(tache(b.dataset.arreter));
    else if (b.dataset.relancer) this.relancer(tache(b.dataset.relancer));
    else if (b.dataset.resultat) { const t = tache(b.dataset.resultat); this.#o.lien(t)?.aller(); }
  }

  /** Arrêt d'une tâche après confirmation ; l'état suit par la diffusion (relu aussitôt). */
  async arreter(tache) {
    if (!tache || !actionsPermises(tache).arreter || this.#occupe.has(tache.id)) return;
    const ok = await confirmer(texte('traitement.confirmer_arret', { libelle: this.#o.libelle(tache.code) }),
      { titre: texte('traitement.confirmer_arret_titre'), ok: texte('traitement.confirmer_arret_ok'), danger: true });
    if (!ok) return;
    await this.#agir(tache, () => this.#o.api.arreter(tache.id), (r) => { if (r) this.#taches = remplacer(this.#taches, r); });
  }

  /** Relance d'une tâche finie : la nouvelle tâche (202) est ajoutée à la liste et confiée à `suivre`. */
  async relancer(tache) {
    if (!tache || !actionsPermises(tache).relancer || this.#occupe.has(tache.id)) return;
    await this.#agir(tache, () => this.#o.api.relancer(tache.id), (r) => {
      if (!r?.id) return;
      this.#taches = remplacer(this.#taches, { demandeur: tache.demandeur, peut_arreter: true, peut_relancer: false, ...r });
      this.#o.suivre(r, tache);
    });
  }

  async #agir(tache, appel, apres) {
    this.#occupe.add(tache.id);
    this.#rendre();
    try {
      apres(await appel());
    } catch (e) {
      this.#o.erreur(e);
      await this.charger();
    } finally {
      this.#occupe.delete(tache.id);
      this.#changer();
    }
  }
}

/**
 * Icône de la barre : `bouton` reçoit l'icône et la pastille du nombre de tâches en cours ou en attente ; un clic ouvre le
 * panneau dans une fenêtre. options : celles de `PanneauTraitements` (sans `administration`) ; rend `{ panneau, ouvrir(), fermer(), detruire() }`.
 */
export class IconeTraitements {
  panneau;
  #bouton;
  #pastille;
  #dialogue = null;
  #vue = null;
  #o;

  constructor(bouton, options = {}) {
    this.#bouton = bouton;
    this.#o = options;
    bouton.classList.add('traitement-icone');
    bouton.innerHTML = `${iconeHtml('traitement_liste')}<span class="traitement-pastille" hidden></span>`;
    this.#pastille = bouton.querySelector('.traitement-pastille');
    bouton.addEventListener('click', () => this.ouvrir());
    this.panneau = new PanneauTraitements(document.createElement('div'), {
      ...options, administration: false,
      surChangement: (taches, compteur) => { this.#afficher(compteur.total); options.surChangement?.(taches, compteur); },
    });
    this.#afficher(0);
    this.panneau.charger();
  }

  #afficher(nombre) {
    this.#pastille.hidden = nombre === 0;
    this.#pastille.textContent = String(nombre);
    this.#bouton.title = nombre ? texte('traitement.icone_titre', { nombre }) : texte('traitement.icone_titre_repos');
  }

  ouvrir() {
    if (this.#dialogue) return;
    const d = document.createElement('dialog');
    d.className = 'traitement-panneau-dialogue';
    const zone = document.createElement('div');
    const pied = document.createElement('div');
    pied.className = 'dialogue-boutons';
    pied.innerHTML = `<button type="button" data-fermer>${iconeHtml('traitement_fermer')} ${texteHtml('traitement.fermer')}</button>`;
    pied.querySelector('[data-fermer]').addEventListener('click', () => this.fermer());
    d.append(zone, pied);
    this.#dialogue = d;
    ouvrirModale(d, () => this.fermer());
    this.#monter(zone);
  }

  #monter(zone) {
    // Panneau propre à la fenêtre (relit la liste à l'ouverture) ; il se détruit à la fermeture.
    const vue = new PanneauTraitements(zone, { ...this.#o, administration: false, surChangement: (t, c) => { this.#afficher(c.total); this.#o.surChangement?.(t, c); } });
    this.#vue = vue;
    vue.charger();
  }

  fermer() {
    this.#vue?.detruire();
    this.#vue = null;
    this.#dialogue?.remove();
    this.#dialogue = null;
  }

  detruire() { this.fermer(); this.panneau.detruire(); }
}
