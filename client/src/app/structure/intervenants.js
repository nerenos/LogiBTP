import { texte, texteHtml, pluriel, iconeHtml } from '@logibtp/socle/dictionnaire';
import { urlFiche, TYPE_FICHE } from '../codes.js';
import { echapper, alerter, actionDe, creerCombo } from '@logibtp/socle/ui';
import { suivreSaisie, passageEnCours } from '@logibtp/document/ui';
import { creerTiersProvisoire, creerContactRapide } from '@logibtp/annuaire/ui';
import { intervenantPropre } from './structure.js';
import { choisirTiers, choisirContactTiers, relationsFonction } from '../annuaire/choix.js';

// Intervenants (petit annuaire) d'un projet, d'une affaire, d'un chantier, d'un marché ou d'un document : fonction,
// tiers de l'annuaire (recherche), contact choisi parmi les rattachements du tiers, coordonnées du contact (courriel,
// téléphone), principal, paiement direct des sous-traitants (information : montants et agréments relèveront de la
// gestion de la sous-traitance), commentaire. Le composant
// tient sa liste et son DOM : chaque modification est signalée par surChange(liste) sans redessiner la page.

const nature = (coordonnees, n) => (coordonnees ?? []).filter((c) => c.nature === n && c.valeur).sort((a, b) => Number(b.principal) - Number(a.principal))[0]?.valeur ?? null;

/**
 * Champ Tiers d'un intervenant `x` : combo à recherche dans l'annuaire. F4 (ou le raccourci « ouvrir la liste »), le
 * double-clic et la loupe (`champ.ouvrirListe()`) ouvrent la liste complète, filtrée sur le texte tapé dès qu'il diffère
 * du nom du tiers posé. `champ.texteSaisi` : dernier texte tapé, que le combo efface du champ s'il ne désigne personne.
 * `champ.reposer()` : le nom du tiers posé revient. prendre(tiers) : tiers choisi ; retirer() : champ vidé ; listeComplete(recherche) : promesse du tiers choisi, ou null.
 */
export function champTiersIntervenant(x, { annuaire, fige = false, prendre, retirer, listeComplete }) {
  const trouves = new Map(); // per_id → résumé de la recherche
  const reposer = () => { champ.texteSaisi = null; champ.definirValeur(x.per_id, x.tiers ?? ''); };
  const champ = creerCombo({
    options: x.per_id ? [{ valeur: x.per_id, libelle: x.tiers ?? '' }] : [], valeur: x.per_id, vide: Boolean(x.per_id),
    titre: fige ? texte('structure_btp.intervenants.tiers_fige') : '',
    rechercher: async (recherche) => {
      const resultats = await annuaire.rechercherPersonnes({ recherche, limite: 20 });
      resultats.forEach((p) => trouves.set(String(p.id), p));
      return resultats.map((p) => ({ valeur: p.id, libelle: `${p.code} – ${p.raison_sociale}`, detail: p.ville ?? '' }));
    },
    listeComplete: async (saisi) => {
      const recherche = saisi.trim();
      const choisi = await listeComplete(recherche === (x.tiers ?? '').trim() ? '' : recherche);
      if (choisi) prendre(choisi); else reposer();
    },
  });
  champ.dataset.tiers = '';
  champ.placeholder = texte('structure_btp.intervenants.rechercher');
  champ.setAttribute('aria-label', champ.placeholder);
  champ.disabled = fige;
  champ.texteSaisi = null;
  champ.reposer = reposer;
  // Par le F4 du combo : la sortie du champ qui suit ne retient alors pas le texte tapé.
  champ.ouvrirListe = () => {
    if (champ.texteSaisi !== null) champ.value = champ.texteSaisi;
    champ.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'F4' }));
  };
  champ.addEventListener('keydown', (e) => {
    if (e.key === 'F4' || actionDe(e, 'champ') !== 'ouvrirListe') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    champ.ouvrirListe();
  }, true);
  champ.addEventListener('dblclick', () => champ.ouvrirListe());
  champ.addEventListener('input', () => { champ.texteSaisi = champ.value; });
  champ.addEventListener('change', () => {
    champ.texteSaisi = null;
    const choisi = trouves.get(String(champ.valeurCombo));
    if (champ.valeurCombo === '') retirer(); else if (choisi) prendre(choisi);
  });
  return champ;
}

const CHAMPS_CELLULE = 'input, button, a';

export class TableIntervenants {
  /**
   * annuaire : fournisseur de l'annuaire (rechercherPersonnes, pageRattachements) ; fonctions : référentiel ;
   * portee : 'S' (structure) ou 'D' (document) ; lecture : consultation ; actions : boutons supplémentaires
   * [{ libelle, titre, action }] ; fixe : fonction de la ligne imposée (tiers du document), non supprimable ;
   * relationsFixe : relations de l'annuaire proposées pour cette ligne (sinon celles de sa fonction).
   */
  constructor({ annuaire, fonctions = [], portee = 'S', lecture = false, surChange = () => {}, actions = [], fixe = null, relationsFixe = null, tiersFige = false }) {
    this.annuaire = annuaire;
    this.fonctions = fonctions.filter((f) => f.actif !== false);
    this.portee = portee;
    this.lecture = lecture;
    this.surChange = surChange;
    this.actions = actions;
    this.fixe = fixe;
    this.relationsFixe = relationsFixe;
    // Document issu d'une transformation : le tiers de la ligne imposée ne change plus (P12).
    this.tiersFige = tiersFige;
    this.contacts = new Map(); // per_id → Promise<rattachements>
    this.choix = new Map(); // intervenant → dernier choix de tiers dont le contact principal est attendu { signale }
    this.redessin = false;
    this.el = document.createElement('div');
    this.el.className = 'intervenants';
    suivreSaisie(this.el);
  }

  fonction(code) { return this.fonctions.find((f) => f.code === code); }

  /** Fonctions proposées : celles de la portée (et la fonction déjà choisie, même hors portée). */
  fonctionsProposees(code) { return this.fonctions.filter((f) => f.portee === 'T' || f.portee === this.portee || f.code === code); }

  rendre(liste) {
    this.liste = (liste ?? []).map((x) => ({ ...x }));
    this.#dessiner();
    return this.el;
  }

  #changer() {
    this.choix.forEach((c) => { c.signale = true; });
    this.surChange(this.liste.map(intervenantPropre));
  }

  #contactsDe(perId) {
    if (!perId) return Promise.resolve([]);
    if (!this.contacts.has(perId)) {
      this.contacts.set(perId, this.annuaire.pageRattachements(TYPE_FICHE.PERSONNE, perId, { taille: 100 }).then((p) => p.lignes ?? []).catch(() => []));
    }
    return this.contacts.get(perId);
  }

  #dessiner() {
    // Tabulation en cours (`change` du champ quitté) : redessin une fois le focus posé, rendu ensuite au champ visé.
    if (passageEnCours(this.el)) { setTimeout(() => this.#dessiner()); return; }
    const repere = this.#repererFocus();
    // Champ Tiers en saisie : quitté avant d'être remplacé (sa liste, posée dans <body>, est refermée), sans rien retenir.
    if (this.el.contains(document.activeElement)) {
      this.redessin = true;
      try { document.activeElement.blur(); } finally { this.redessin = false; }
    }
    const l = this.liste;
    const pd = l.filter((x) => x.paiement_direct);
    this.el.innerHTML = `
      <table class="table-intervenants ${this.lecture ? 'lecture' : ''}"><thead><tr>
        <th>${texteHtml('structure_btp.intervenants.colonnes.fonction')}</th><th>${texteHtml('structure_btp.intervenants.colonnes.tiers')}</th><th>${texteHtml('structure_btp.intervenants.colonnes.contact')}</th><th>${texteHtml('structure_btp.intervenants.colonnes.coordonnees')}</th><th title="${texteHtml('structure_btp.intervenants.colonnes.principal_aide')}">${texteHtml('structure_btp.intervenants.colonnes.principal')}</th>
        <th>${texteHtml('structure_btp.intervenants.colonnes.paiement_direct')}</th><th>${texteHtml('structure_btp.intervenants.colonnes.commentaire')}</th>${this.lecture ? '' : '<th></th>'}</tr></thead>
      <tbody>${l.length ? l.map((x, i) => this.#ligne(x, i)).join('') : `<tr><td colspan="8" class="aide">${texteHtml('structure_btp.intervenants.aucun')}</td></tr>`}</tbody></table>
      <div class="intervenants-pied">
        ${this.lecture ? '' : `<button type="button" data-ajouter>${iconeHtml('ajouter')} ${texteHtml('structure_btp.intervenants.ajouter')}</button>`}
        ${this.actions.map((a, i) => `<button type="button" data-action-sup="${i}" title="${echapper(a.titre ?? '')}">${echapper(a.libelle)}</button>`).join('')}
        ${pd.length ? `<span class="intervenants-pd">${pluriel('structure_btp.intervenants.paiement_direct', pd.length)}</span>` : ''}
      </div>`;
    this.#lier();
    l.forEach((x, i) => this.#coordonnees(x, i));
    this.#reprendreFocus(repere);
  }

  /** Champ du tableau qui a le focus : ligne, cellule, rang dans la cellule et sélection ; null sinon. */
  #repererFocus() {
    const champ = document.activeElement;
    if (!this.el.contains(champ)) return null;
    const cellule = champ.closest?.('td');
    if (!cellule) return null;
    const ligne = cellule.closest('tr').dataset.i;
    return { ligne, cellule: cellule.cellIndex, rang: [...cellule.querySelectorAll(CHAMPS_CELLULE)].indexOf(champ), debut: champ.selectionStart, fin: champ.selectionEnd };
  }

  /** Focus et sélection rendus au champ de même place après un redessin. */
  #reprendreFocus(repere, dernierEssai = false) {
    if (!repere) return;
    const cellule = this.el.querySelector(`tr[data-i="${repere.ligne}"]`)?.children[repere.cellule];
    const champ = cellule?.querySelectorAll(CHAMPS_CELLULE)[repere.rang];
    if (!champ) {
      // Liste déroulante posée juste après le dessin (activerCombos) : second essai.
      if (!dernierEssai) queueMicrotask(() => this.#reprendreFocus(repere, true));
      return;
    }
    champ.focus();
    if (typeof repere.debut === 'number') champ.setSelectionRange?.(repere.debut, repere.fin);
  }

  #ligne(x, i) {
    const f = this.fonction(x.fonction);
    const fixe = this.fixe && i === 0 && x.fonction === this.fixe;
    const lienTiers = x.per_id ? `<a href="${urlFiche(TYPE_FICHE.PERSONNE, Number(x.per_id))}" title="${texteHtml('structure_btp.intervenants.ouvrir_tiers')}">${echapper(x.tiers ?? texte('structure_btp.intervenants.tiers', { id: x.per_id }))}</a>` : '—';
    const lienContact = x.ind_id ? `<a href="${urlFiche(TYPE_FICHE.INDIVIDU, Number(x.ind_id))}" title="${texteHtml('structure_btp.intervenants.ouvrir_contact')}">${echapper(x.contact ?? texte('structure_btp.intervenants.contact', { id: x.ind_id }))}</a>` : '—';
    const paiement = f?.paiement_direct
      ? (this.lecture
        ? echapper(texte(x.paiement_direct ? 'commun.oui' : 'commun.non'))
        : `<label class="pd"><input type="checkbox" data-champ="paiement_direct" ${x.paiement_direct ? 'checked' : ''}> ${texteHtml('commun.oui')}</label>`)
      : '';
    if (this.lecture) {
      return `<tr data-i="${i}"><td>${echapper(f?.libelle ?? x.fonction ?? '')}</td><td>${lienTiers}</td><td>${lienContact}</td><td class="coordonnees"></td>
        <td>${x.principal ? iconeHtml('structure_btp_principal') : ''}</td><td>${paiement}</td><td>${echapper(x.commentaire ?? '')}</td></tr>`;
    }
    return `<tr data-i="${i}">
      <td><select data-champ="fonction" ${fixe ? 'disabled' : ''}>${this.fonctionsProposees(x.fonction).map((y) => `<option value="${y.code}" ${y.code === x.fonction ? 'selected' : ''}>${echapper(y.libelle)}</option>`).join('')}</select></td>
      <td class="tiers"><span data-place-tiers></span>
        ${fixe && this.tiersFige && x.per_id ? '' : `<button type="button" class="bouton-icone" data-liste-tiers title="${texteHtml('structure_btp.intervenants.choisir_tiers')}">${iconeHtml('rechercher')}</button>`}
        ${x.per_id ? `<a href="${urlFiche(TYPE_FICHE.PERSONNE, Number(x.per_id))}" title="${texteHtml('structure_btp.intervenants.ouvrir_tiers')}">${iconeHtml('structure_btp_ouvrir')}</a>` : ''}
        ${fixe && this.tiersFige && x.per_id ? '' : `<button type="button" data-nouveau-tiers title="${texteHtml('structure_btp.intervenants.nouveau_tiers')}">${iconeHtml('ajouter')}</button>`}</td>
      <td class="contact"><input data-contact-nom readonly value="${echapper(x.ind_id ? (x.contact ?? '') : '')}" placeholder="—">
        <button type="button" class="bouton-icone" data-liste-contact title="${texteHtml('structure_btp.intervenants.choisir_contact')}">${iconeHtml('rechercher')}</button>
        <button type="button" class="bouton-icone" data-nouveau-contact title="${texteHtml('structure_btp.intervenants.nouveau_contact')}">${iconeHtml('ajouter')}</button>
        ${x.ind_id ? `<button type="button" class="bouton-icone" data-retirer-contact title="${texteHtml('structure_btp.intervenants.retirer_contact')}">${iconeHtml('retirer')}</button>` : ''}</td>
      <td class="coordonnees"></td>
      <td><input type="checkbox" data-champ="principal" ${x.principal ? 'checked' : ''}></td>
      <td>${paiement}</td>
      <td><input data-champ="commentaire" value="${echapper(x.commentaire ?? '')}"></td>
      <td>${fixe ? '' : `<button type="button" data-supprimer title="${texteHtml('commun.retirer')}">${iconeHtml('retirer')}</button>`}</td></tr>`;
  }

  /** Coordonnées du contact (rattachement au tiers) et liste des contacts du tiers. */
  async #coordonnees(x, i) {
    const tr = this.el.querySelector(`tr[data-i="${i}"]`);
    if (!tr || !x.per_id) return;
    // Nom du tiers inconnu (tiers du document saisi par son identifiant) : lu dans l'annuaire.
    if (!x.tiers) {
      const p = await this.annuaire.personne(Number(x.per_id)).catch(() => null);
      if (p) {
        x.tiers = p.raison_sociale;
        const champ = tr.querySelector('[data-tiers]');
        if (champ && (document.activeElement !== champ || champ.value === '')) champ.definirValeur(x.per_id, p.raison_sociale);
        const lien = tr.querySelector('td:nth-child(2) a');
        if (lien && this.lecture) lien.textContent = p.raison_sociale;
      }
    }
    const contacts = await this.#contactsDe(Number(x.per_id));
    const r = contacts.find((c) => c.ind_id === Number(x.ind_id));
    const email = nature(r?.coordonnees, 'EMAIL');
    const tel = nature(r?.coordonnees, 'TELEPHONE');
    tr.querySelector('.coordonnees').innerHTML = [email ? `<a href="mailto:${echapper(email)}" title="${texteHtml('structure_btp.intervenants.ecrire')}">${iconeHtml('courriel')} ${echapper(email)}</a>` : '',
      tel ? `<a href="tel:${echapper(tel.replace(/\s/g, ''))}" title="${texteHtml('structure_btp.intervenants.appeler')}">${iconeHtml('telephone')} ${echapper(tel)}</a>` : ''].filter(Boolean).join('<br>');
  }

  #lier() {
    if (this.lecture) {
      this.el.querySelectorAll('[data-action-sup]').forEach((b) => b.addEventListener('click', () => this.actions[Number(b.dataset.actionSup)].action()));
      return;
    }
    const ligne = (el) => this.liste[Number(el.closest('tr').dataset.i)];
    this.el.querySelector('[data-ajouter]').addEventListener('click', () => {
      const deja = new Set(this.liste.map((x) => x.fonction));
      // Ligne imposée (tiers du document : fournisseur d'un achat, client d'une vente) d'abord, tant qu'elle manque.
      const f = (this.fixe && !deja.has(this.fixe) ? this.fonction(this.fixe) : null)
        ?? this.fonctionsProposees(null).find((y) => !(y.unique && deja.has(y.code))) ?? this.fonctions[0];
      this.liste.push({ fonction: f?.code ?? 'AUTRE', per_id: null, tiers: null, ind_id: null, contact: null, principal: false, paiement_direct: false });
      this.#dessiner();
      this.el.querySelector(`tr[data-i="${this.liste.length - 1}"] [data-tiers]`)?.focus();
    });
    this.el.querySelectorAll('[data-action-sup]').forEach((b) => b.addEventListener('click', () => this.actions[Number(b.dataset.actionSup)].action()));
    this.el.querySelectorAll('[data-supprimer]').forEach((b) => b.addEventListener('click', () => {
      this.liste.splice(Number(b.closest('tr').dataset.i), 1);
      this.#dessiner();
      this.#changer();
    }));
    this.el.querySelectorAll('[data-champ]').forEach((el) => el.addEventListener('change', () => {
      const x = ligne(el);
      const champ = el.dataset.champ;
      x[champ] = el.type === 'checkbox' ? el.checked : el.value || null;
      if (champ === 'fonction' && !this.fonction(x.fonction)?.paiement_direct) x.paiement_direct = false;
      if (champ === 'fonction' || champ === 'paiement_direct') this.#dessiner();
      this.#changer();
    }));
    // Contact choisi dans la liste des contacts, limité à ceux du tiers de l'intervenant (I1) ; sans tiers : refus.
    this.el.querySelectorAll('[data-liste-contact]').forEach((bouton) => bouton.addEventListener('click', async () => {
      const x = ligne(bouton);
      if (!x.per_id) { await alerter(texte('structure_btp.intervenants.contact_sans_tiers')); return; }
      const contacts = await this.#contactsDe(Number(x.per_id));
      const choisi = await choisirContactTiers({
        tiers: x.tiers ?? '', idsContacts: contacts.filter((c) => c.actif !== false || c.ind_id === Number(x.ind_id)).map((c) => c.ind_id),
      });
      if (!choisi) return;
      Object.assign(x, { ind_id: choisi.id, contact: choisi.nom_complet ?? contacts.find((c) => c.ind_id === choisi.id)?.individu ?? null });
      this.#dessiner();
      this.#changer();
    }));
    // Contact absent des contacts du tiers : créé à la volée et rattaché au tiers (individus de même nom proposés d'abord).
    this.el.querySelectorAll('[data-nouveau-contact]').forEach((bouton) => bouton.addEventListener('click', async () => {
      const x = ligne(bouton);
      if (!x.per_id) { await alerter(texte('structure_btp.intervenants.contact_sans_tiers')); return; }
      const r = await creerContactRapide({ annuaire: this.annuaire, perId: Number(x.per_id), tiers: x.tiers ?? '' }).catch(() => null);
      if (!r) return;
      Object.assign(x, { ind_id: r.ind_id, contact: r.individu });
      this.contacts.delete(Number(x.per_id));
      this.#dessiner();
      this.#changer();
    }));
    this.el.querySelectorAll('[data-retirer-contact]').forEach((bouton) => bouton.addEventListener('click', () => {
      Object.assign(ligne(bouton), { ind_id: null, contact: null });
      this.#dessiner();
      this.#changer();
    }));
    // Tiers absent de l'annuaire : créé provisoire (doublons proposés d'abord), validé ou fusionné plus tard.
    this.el.querySelectorAll('[data-nouveau-tiers]').forEach((b) => b.addEventListener('click', async () => {
      const x = ligne(b);
      const champ = b.closest('td').querySelector('[data-tiers]');
      const nom = (champ.texteSaisi ?? champ.value).trim();
      // Texte repris par la fenêtre : la sortie du champ ne doit pas retenir un tiers qui y ressemble.
      champ.reposer();
      const p = await creerTiersProvisoire({ annuaire: this.annuaire, raison_sociale: nom, casquettes: [x.fonction].filter(Boolean) })
        .catch(() => null);
      if (!p) return;
      this.choix.delete(x);
      Object.assign(x, { per_id: p.id, tiers: p.raison_sociale, ind_id: null, contact: null });
      this.contacts.delete(p.id);
      this.#dessiner();
      this.#changer();
    }));
    // Tiers choisi (liste proposée en saisie ou liste complète) : contact principal du tiers proposé d'office.
    const prendreTiers = (x, choisi) => {
      const choix = { signale: false };
      this.choix.set(x, choix);
      Object.assign(x, { per_id: choisi.id, tiers: choisi.raison_sociale, ind_id: null, contact: null });
      this.#contactsDe(choisi.id).then((contacts) => {
        // Réponse dépassée : tiers changé ou retiré depuis, ou choix déjà signalé par un tableau remplacé entre-temps.
        if (this.choix.get(x) !== choix || !this.liste.includes(x)) return;
        this.choix.delete(x);
        if (choix.signale && !this.el.isConnected) return;
        const p = contacts.find((c) => c.principal && c.actif !== false);
        if (p) Object.assign(x, { ind_id: p.ind_id, contact: p.individu });
        this.#dessiner();
        this.#changer();
      });
    };
    this.el.querySelectorAll('[data-place-tiers]').forEach((place) => {
      const x = ligne(place);
      const cellule = place.closest('td');
      const champ = champTiersIntervenant(x, {
        annuaire: this.annuaire,
        fige: Boolean(this.fixe && place.closest('tr').dataset.i === '0' && x.fonction === this.fixe && this.tiersFige && x.per_id),
        prendre: (choisi) => {
          if (this.redessin) return;
          champ.definirValeur(choisi.id, choisi.raison_sociale);
          prendreTiers(x, choisi);
        },
        retirer: () => {
          if (this.redessin) return;
          this.choix.delete(x);
          Object.assign(x, { per_id: null, tiers: null, ind_id: null, contact: null });
          this.#dessiner();
          this.#changer();
        },
        // Liste complète des tiers (I1), filtrée par défaut selon la fonction de l'intervenant.
        listeComplete: (recherche) => choisirTiers({
          relations: x.fonction === this.fixe && this.relationsFixe ? [...this.relationsFixe] : relationsFonction(x.fonction),
          titre: texte('structure_btp.intervenants.choix_titre', { fonction: this.fonction(x.fonction)?.libelle ?? texte('structure_btp.intervenants.intervenant') }),
          recherche,
        }),
      });
      place.replaceWith(champ);
      // Loupe et « + » : le champ garde le focus, donc le texte tapé ; au clavier, il est repris tant qu'on reste dans la cellule.
      cellule.querySelectorAll('[data-liste-tiers], [data-nouveau-tiers]').forEach((b) => b.addEventListener('mousedown', (e) => e.preventDefault()));
      cellule.querySelector('[data-liste-tiers]')?.addEventListener('click', () => champ.ouvrirListe());
      cellule.addEventListener('focusout', (e) => { if (!cellule.contains(e.relatedTarget)) champ.texteSaisi = null; });
    });
  }
}
