import { texte, texteHtml, icone, iconeHtml } from '@logibtp/socle/dictionnaire';
import { PageBase } from '@logibtp/navigation';
import { echapper, formatDate, formatDateHeure, formatNombre, lireNombre, PadSignature, creerCombo } from '@logibtp/socle/ui';
import { api } from '../api.js';
import { ETAT_GARANTIE } from '@logibtp/sav';
import { MODULE_FACULTATIF } from '../codes.js';
import { estHorsLigne } from '../hors-ligne/attente.js';
import { lireOperation } from '../hors-ligne/operations.js';
import { envoyerOuGarder, OPERATION_TERRAIN, formulairePhotos, appareilSav, ordreSav } from '../terrain/operations-terrain.js';
import { selecteurPhotos } from '../terrain/actions-tache.js';
import { poserComboRecherche } from '../terrain/combo-recherche.js';
import { heuresSaisies, ajouterPiece, piecesEnvoyees, depotHabituel, memoriserDepot } from '../terrain/pieces-sav.js';
import { lireBrouillonSav, ecrireBrouillonSav, effacerBrouillonSav, CHAMPS_BROUILLON_SAV, CASES_BROUILLON_SAV } from '../terrain/brouillon-sav.js';

// Application de terrain, lot 6 (ANALYSE-TERRAIN.md T20 ; Exécution E12, E22) : compte rendu d'une intervention SAV
// (droit execution/sav) : constat, travaux, fournitures, photos, intervention terminée ou à reprendre, signature du client
// ou client absent, courriel de confirmation. Temps passé et pièces prises au stock (T1223d, Q19) : sorties du dépôt et
// reprises dans la facture ; équipement de la demande, sa garantie et ses interventions affichés. Le serveur édite le bon (modèle BON_SAV), le range dans la GED de l'ordre
// avec son empreinte, valide les étapes et prévient le bureau (TerrainSavBtp.cs). Hors ligne : compte rendu gardé sur
// l'appareil (signature et photos comprises), envoyé au retour du réseau ; intervention créée sur l'appareil
// (/terrain/sav/local-<identifiant>, terrain-suites lot 23) : renseignée de même, son ordre est créé à l'envoi.

export class PageSavTerrain extends PageBase {
  icone = icone('terrain_btp_sav');
  #modifiee = false;
  #pieces = [];

  get modifiee() { return this.#modifiee; }

  urlCourante() { return `/terrain/sav/${this.params.id}`; }

  async ouvrir() {
    this.titre = texte('terrain_btp.sav_page.titre');
    this.appareil = appareilSav(this.params.id);
    this.ordre = this.appareil ? null : Number(this.params.id);
    this.conteneur.innerHTML = `<div class="page-terrain" data-sav><p class="aide">${texteHtml('terrain_btp.chargement')}</p></div>`;
    if (this.appareil) { await this.#ouvrirLocale(); return; }
    try {
      this.d = await api.terrain.sav(this.ordre);
      this.avecEquipement = this.app.moduleActif(MODULE_FACULTATIF.SAV) && this.app.acces('sav');
    } catch (e) {
      this.conteneur.querySelector('[data-sav]').innerHTML = estHorsLigne(e)
        ? `<p class="carte avertissement">${iconeHtml('terrain_btp_hors_ligne')} ${texteHtml('terrain_btp.sav_page.hors_ligne')}</p>`
        : `<p class="carte avertissement">${echapper(e.message)}</p>`;
      return;
    }
    this.titre = texte('terrain_btp.sav_page.titre_ordre', { numero: this.d.ordre.numero ?? '' }).trim();
    this.#rendre();
  }

  /** Intervention créée sur l'appareil : gardée, sinon déjà envoyée (ordre retrouvé par l'identifiant de l'appareil). */
  async #ouvrirLocale() {
    const gardee = await lireOperation(this.app.utilisateur(), OPERATION_TERRAIN.SAV_CREATION, this.appareil).catch(() => null);
    if (!gardee) {
      try {
        const r = await api.terrain.interventionAppareil(this.appareil);
        await this.app.naviguer(`/terrain/sav/${r.ent_id}`, { remplacer: true });
      } catch (e) {
        this.conteneur.querySelector('[data-sav]').innerHTML = `<p class="carte avertissement">${estHorsLigne(e) ? `${iconeHtml('terrain_btp_hors_ligne')} ` : ''}${texteHtml('terrain_btp.sav_page.locale_introuvable')}</p>`;
      }
      return;
    }
    this.creation = gardee.corps.creation;
    this.d = gardee.corps.affichage;
    this.avecEquipement = false;
    this.titre = texte('terrain_btp.sav_page.titre_ordre', { numero: this.d.ordre.numero ?? '' }).trim();
    this.#rendre();
  }

  #rendre() {
    const d = this.d;
    const zone = this.conteneur.querySelector('[data-sav]');
    zone.innerHTML = `
      <div class="terrain-entete"><h1 class="page-titre">${iconeHtml('terrain_btp_sav')} ${texteHtml('terrain_btp.sav_page.titre')}</h1><a class="terrain-bouton" href="/terrain?onglet=sav">${iconeHtml('precedent')} ${texteHtml('terrain_btp.page.titre')}</a></div>
      <div class="carte"><b>${echapper(d.ordre.numero ?? '')}</b> ${echapper(d.ordre.objet ?? '')}<br><span class="aide">${iconeHtml('terrain_btp_chantier')} ${echapper(d.ordre.chantier ?? '')}</span>
        ${d.client.nom ? `<br>${texteHtml('terrain_btp.reception.client', { nom: d.client.nom })}` : ''}${d.client.telephone ? ` · <a href="tel:${echapper(d.client.telephone.replace(/[^+\d]/g, ''))}">${iconeHtml('terrain_btp_appeler')} ${echapper(d.client.telephone)}</a>` : ''}${d.adresse ? `<br>${iconeHtml('terrain_btp_adresse')} ${echapper(d.adresse)}` : ''}</div>
      ${d.equipement ? this.#carteEquipement(d.equipement) : ''}
      ${d.comptes_rendus.length ? `<details class="terrain-historique"><summary>${texteHtml('terrain_btp.sav_page.historique', { nombre: d.comptes_rendus.length })}</summary>
        <ul>${d.comptes_rendus.map((c) => `<li>${formatDateHeure(c.cree_le)} · ${c.terminee ? `${iconeHtml('terrain_btp_succes')} ${texteHtml('terrain_btp.sav_page.terminee')}` : `${iconeHtml('terrain_btp_a_reprendre')} ${texteHtml('terrain_btp.sav_page.a_reprendre')}`} · ${echapper(c.absent ? texte('terrain_btp.sav_page.client_absent') : c.signataire ?? '')}${c.equipement ? ` · ${echapper(c.equipement.numero)}` : ''}${c.heures ? ` · ${texteHtml('terrain_btp.sav_page.nb_heures', { heures: formatNombre(c.heures, 2) })}` : ''}${(c.pieces ?? []).map((p) => ` · ${echapper(`${formatNombre(p.quantite, null)} ${p.unite} ${p.libelle}`)}`).join('')}
          ${c.bon ? ` · <a href="${echapper(api.terrain.urlBonSav(this.ordre, c.id))}" target="_blank" rel="noopener">${iconeHtml('terrain_btp_piece')} ${texteHtml('terrain_btp.sav_page.bon')}</a>` : ''}</li>`).join('')}</ul></details>` : ''}
      ${this.avecEquipement ? `<div class="terrain-champ"><span>${texteHtml('terrain_btp.sav_page.equipement')}</span>
        <span data-equipement></span></div>` : ''}
      <label class="terrain-champ">${texteHtml('terrain_btp.sav_page.constat')} <textarea data-constat rows="3"></textarea></label>
      <label class="terrain-champ">${texteHtml('terrain_btp.sav_page.travaux')} <textarea data-travaux rows="4"></textarea></label>
      <label class="terrain-champ">${texteHtml('terrain_btp.sav_page.heures')} <input data-heures inputmode="decimal" autocomplete="off" placeholder="${texteHtml('terrain_btp.sav_page.heures_exemple')}"></label>
      <div class="terrain-champ" data-zone-pieces hidden><span>${texteHtml('terrain_btp.sav_page.pieces')}</span>
        <div class="terrain-champs"><label>${texteHtml('terrain_btp.sav_page.depot')} <span data-depot></span></label>
          <label>${texteHtml('terrain_btp.sav_page.article')} <span data-article></span></label>
          <label>${texteHtml('terrain_btp.sav_page.quantite')} <input data-quantite inputmode="decimal" autocomplete="off" value="1"></label></div>
        <button type="button" class="terrain-bouton" data-ajouter-piece>${iconeHtml('ajouter')} ${texteHtml('terrain_btp.sav_page.ajouter_piece')}</button>
        <ul class="liste-simple" data-pieces></ul></div>
      <label class="terrain-champ">${texteHtml('terrain_btp.sav_page.fournitures')} <textarea data-fournitures rows="3"></textarea></label>
      <details class="terrain-champ"><summary>${iconeHtml('terrain_btp_photos')} ${texteHtml('terrain_btp.page.actions.photos')}</summary><div data-photos></div></details>
      <label class="coche"><input type="checkbox" data-terminee checked> ${texteHtml('terrain_btp.sav_page.intervention_terminee')}</label>
      <label class="coche"><input type="checkbox" data-absent> ${texteHtml('terrain_btp.sav_page.absent')}</label>
      <div data-bloc-signature>
        <div class="terrain-champs">
          <label>${texteHtml('terrain_btp.reception.nom')} <input data-nom autocomplete="name" value="${echapper(d.client.contact ?? d.client.nom ?? '')}"></label>
          <label>${texteHtml('terrain_btp.reception.qualite')} <input data-qualite value="${texteHtml('terrain_btp.reception.qualite_defaut')}"></label>
        </div>
        <div class="terrain-champ"><span>${texteHtml('terrain_btp.reception.signature')}</span><div data-signature></div></div>
      </div>
      <label class="terrain-champ">${texteHtml('terrain_btp.sav_page.envoyer_bon')} <input type="email" data-courriel inputmode="email" value="${echapper(d.client.courriel ?? '')}" placeholder="${texteHtml('terrain_btp.reception.courriel_aide')}"></label>
      <div class="terrain-enregistrer"><button type="button" class="principal" data-signer>${iconeHtml('enregistrer')} ${texteHtml('terrain_btp.sav_page.enregistrer')}</button></div>
      <div data-resultat></div>`;
    const $ = (s) => zone.querySelector(s);
    this.pad = new PadSignature($('[data-signature]'), { changer: () => { this.#modifiee = true; } });
    this.photos = selecteurPhotos($('[data-photos]'));
    zone.querySelectorAll('input, textarea').forEach((c) => c.addEventListener('input', () => { this.#modifiee = true; this.#garderBrouillon(); }));
    zone.querySelectorAll('input[type="checkbox"]').forEach((c) => c.addEventListener('change', () => this.#garderBrouillon()));
    $('[data-absent]').addEventListener('change', (e) => { $('[data-bloc-signature]').hidden = e.target.checked; });
    this.#reprendreBrouillon();
    $('[data-signer]').addEventListener('click', () => this.#enregistrer());
    if (this.avecEquipement) this.#equipements();
    this.#preparerPieces();
  }

  /** Saisie en cours gardée sur l'appareil (T1225a, N18). */
  #garderBrouillon() {
    const $ = (s) => this.conteneur.querySelector(s);
    if (!$('[data-constat]')) return;
    ecrireBrouillonSav(this.urlCourante(), {
      champs: Object.fromEntries(CHAMPS_BROUILLON_SAV.map((n) => [n, $(`[data-${n}]`)?.value ?? ''])),
      cases: Object.fromEntries(CASES_BROUILLON_SAV.map((n) => [n, Boolean($(`[data-${n}]`)?.checked)])),
      pieces: this.#pieces,
    });
  }

  /** Brouillon de l'appareil repris à l'ouverture, annoncé (la signature et les photos sont à refaire). */
  #reprendreBrouillon() {
    const b = lireBrouillonSav(this.urlCourante());
    if (!b) return;
    const $ = (s) => this.conteneur.querySelector(s);
    for (const n of CHAMPS_BROUILLON_SAV) { const c = $(`[data-${n}]`); if (c && b.champs[n] !== undefined) c.value = b.champs[n]; }
    for (const n of CASES_BROUILLON_SAV) { const c = $(`[data-${n}]`); if (c && b.cases?.[n] !== undefined) c.checked = b.cases[n]; }
    $('[data-bloc-signature]').hidden = $('[data-absent]').checked;
    this.#pieces = Array.isArray(b.pieces) ? b.pieces : [];
    this.#modifiee = true;
    this.app.message(texte('terrain_btp.sav_page.brouillon_repris', { date: formatDateHeure(b.le) }), 'info');
  }

  /** Équipement de la demande : numéro, désignation, garantie au jour de la demande, dernières interventions. */
  #carteEquipement(e) {
    const g = e.garantie;
    return `<div class="carte" data-carte-equipement>${iconeHtml('sav_btp_equipement')} <b>${echapper(e.numero)}</b> ${echapper(e.designation ?? '')}
      <br><span class="${g.etat === ETAT_GARANTIE.ECHUE ? 'avertissement' : 'etiquette'}">${texteHtml(`sav_btp.garanties.${g.etat}`)}${g.fin ? ` · ${texteHtml('terrain_btp.sav_page.garantie_fin', { date: formatDate(g.fin) })}` : ''}</span>
      ${e.interventions.length ? `<details><summary>${texteHtml('terrain_btp.sav_page.interventions', { nombre: e.interventions.length })}</summary><ul class="liste-simple">
        ${e.interventions.map((i) => `<li>${formatDate(i.le)} · ${echapper(i.numero ?? '')} : ${echapper(i.constat)} — ${echapper(i.travaux)}</li>`).join('')}</ul></details>` : ''}</div>`;
  }

  /** Pièces prises au stock : dépôt habituel de l'appareil, article cherché parmi ceux en stock. Sans réseau ni dépôt : fournitures en texte. */
  async #preparerPieces() {
    const lu = await api.terrain.articlesSav().catch(() => null);
    const zone = this.conteneur.querySelector('[data-zone-pieces]');
    if (!zone || !lu?.depots.length) return;
    zone.hidden = false;
    const depots = lu.depots;
    this.depot = depots.find((x) => x.id === depotHabituel()) ?? depots[0];
    const combo = creerCombo({ options: depots.map((x) => ({ valeur: x.id, libelle: `${x.code} – ${x.libelle}` })), valeur: this.depot.id, vide: false });
    combo.addEventListener('change', () => {
      this.depot = depots.find((x) => x.id === Number(combo.valeurCombo));
      memoriserDepot(this.depot.id);
      this.#comboArticle();
    });
    zone.querySelector('[data-depot]').append(combo);
    zone.querySelector('[data-ajouter-piece]').addEventListener('click', () => this.#ajouterPiece());
    this.#comboArticle();
    if (this.#pieces.length) this.#rendrePieces();
  }

  #comboArticle() {
    const lieu = this.depot.id;
    this.articles = new Map();
    const chercher = async (recherche) => {
      const { articles } = await api.terrain.articlesSav(lieu, recherche);
      articles.forEach((a) => this.articles.set(a.id, a));
      return articles.map((a) => ({ valeur: a.id, libelle: `${a.code} – ${a.libelle}`, detail: `${formatNombre(a.quantite, null)} ${a.unite}` }));
    };
    this.comboArticle = poserComboRecherche(this.conteneur.querySelector('[data-article]'), chercher);
  }

  #ajouterPiece() {
    const champ = this.conteneur.querySelector('[data-quantite]');
    const a = this.articles?.get(Number(this.comboArticle?.combo().valeurCombo));
    const quantite = lireNombre(champ.value);
    if (!a || !quantite || !(Number(quantite) > 0)) { this.app.message(texte('terrain_btp.sav_page.piece_incomplete'), 'avertissement'); return; }
    this.#pieces = ajouterPiece(this.#pieces, { article: a.id, code: a.code, libelle: a.libelle, unite: a.unite, quantite, lieu: this.depot.id, depot: this.depot.code });
    this.#modifiee = true;
    champ.value = '1';
    this.comboArticle.combo().definirValeur('');
    this.#rendrePieces();
  }

  #rendrePieces() {
    this.#garderBrouillon();
    const liste = this.conteneur.querySelector('[data-pieces]');
    liste.innerHTML = this.#pieces.map((p, i) => `<li>${echapper(`${formatNombre(p.quantite, null)} ${p.unite} ${p.code} – ${p.libelle}`)} <small class="aide">${echapper(p.depot)}</small>
      <button type="button" data-retirer="${i}" title="${texteHtml('commun.retirer')}">${iconeHtml('supprimer')}</button></li>`).join('');
    liste.querySelectorAll('[data-retirer]').forEach((b) => b.addEventListener('click', () => { this.#pieces.splice(Number(b.dataset.retirer), 1); this.#rendrePieces(); }));
  }

  /** Choix de l'équipement installé (module SAV) : celui de la demande, sinon ceux du chantier d'abord ; numéro de série, code-barres ou désignation. */
  #equipements() {
    const demande = this.d.equipement;
    const chercher = async (recherche) => (await api.terrain.equipementsSav(recherche, { ordre: this.ordre }))
      .map((q) => ({ valeur: q.id, libelle: `${q.numero} · ${q.article ?? ''}`, detail: q.chantier ?? '' }));
    this.comboEquipement = poserComboRecherche(this.conteneur.querySelector('[data-equipement]'), chercher, {
      options: demande ? [{ valeur: demande.id, libelle: `${demande.numero} · ${demande.designation ?? ''}` }] : [], valeur: demande?.id ?? '',
      titre: texte('terrain_btp.sav_page.equipement_recherche'), changer: () => { this.#modifiee = true; },
    });
  }

  async #enregistrer() {
    const $ = (s) => this.conteneur.querySelector(s);
    const absent = $('[data-absent]').checked;
    const heures = heuresSaisies($('[data-heures]').value);
    const compteRendu = {
      constat: $('[data-constat]').value.trim(),
      travaux: $('[data-travaux]').value.trim(),
      fournitures: $('[data-fournitures]').value.split('\n').map((x) => x.trim()).filter(Boolean),
      terminee: $('[data-terminee]').checked,
      absent,
      nom: absent ? null : $('[data-nom]').value.trim(),
      qualite: absent ? null : $('[data-qualite]').value.trim() || null,
      signature: absent ? null : this.pad.enPng(),
      courriel: $('[data-courriel]').value.trim() || null,
      equipement: this.comboEquipement?.combo().valeurCombo ? Number(this.comboEquipement.combo().valeurCombo) : this.avecEquipement ? null : this.d.equipement?.id ?? null,
      heures: heures ?? null,
      pieces: piecesEnvoyees(this.#pieces),
    };
    const manque = !compteRendu.constat ? 'constat' : !compteRendu.travaux ? 'travaux' : heures === undefined ? 'heures'
      : !absent && !compteRendu.nom ? 'nom' : !absent && !compteRendu.signature ? 'signature' : null;
    if (manque) { this.app.message(texte(`terrain_btp.sav_page.manque.${manque}`), 'avertissement'); return; }
    const bouton = $('[data-signer]');
    bouton.disabled = true;
    try {
      const photos = this.photos.nombre ? await this.photos.photos(texte('terrain_btp.sav_page.libelle', { numero: this.d.ordre.numero ?? '' }).trim()) : null;
      // Intervention créée sur l'appareil : l'ordre est créé (ou retrouvé) à l'envoi par l'identifiant de l'appareil.
      const corps = { ordre: this.ordre, creation: this.creation ?? null, compteRendu, photos };
      const r = await envoyerOuGarder(this.app, { type: OPERATION_TERRAIN.SAV, id: `${this.ordre ?? this.appareil}:${Date.now()}`, corps,
        libelle: texte('terrain_btp.sav_page.libelle', { numero: this.d.ordre.numero ?? '' }).trim(), url: this.urlCourante() }, async () => {
        this.ordre = await ordreSav(corps);
        // Photos d'abord : un compte rendu enregistré peut terminer l'ordre.
        if (photos) await api.terrain.photosSav(this.ordre, formulairePhotos(photos));
        return api.terrain.enregistrerSav(this.ordre, compteRendu);
      });
      this.#modifiee = false;
      effacerBrouillonSav(this.urlCourante());
      bouton.hidden = true;
      const res = $('[data-resultat]');
      if (r.horsLigne) { res.innerHTML = `<p class="carte">${iconeHtml('terrain_btp_attente')} ${texteHtml('terrain_btp.sav_page.gardee')}</p>`; return; }
      const c = r.reponse.compte_rendu;
      res.innerHTML = `<div class="carte">${iconeHtml('terrain_btp_succes')} ${texteHtml('terrain_btp.sav_page.enregistre_point')}
        ${c.bon ? `<a class="terrain-bouton" href="${echapper(api.terrain.urlBonSav(this.ordre, c.id))}" target="_blank" rel="noopener">${iconeHtml('terrain_btp_piece')} ${texteHtml('terrain_btp.sav_page.ouvrir_bon')}</a>` : ''}
        ${c.courriel && r.reponse.courriel_envoye ? `<p class="aide">${texteHtml('terrain_btp.sav_page.bon_envoye', { courriel: c.courriel })}</p>` : ''}
        ${r.reponse.avertissements.map((a) => `<p class="avertissement">${iconeHtml('avertissement')} ${echapper(a)}</p>`).join('')}</div>`;
      this.app.message(texte('terrain_btp.sav_page.enregistre'), 'succes');
    } catch (e) {
      this.app.erreur(e);
    } finally {
      bouton.disabled = false;
    }
  }
}
