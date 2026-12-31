import { texte, texteHtml, pluriel, textesParCode, icone, iconeHtml } from '@logibtp/socle/dictionnaire';
import { urlDocument, urlFiche, TYPE_FICHE, MODELE_EDITION } from '../codes.js';
import { dateLocale, aujourdhui, D, S, arr6, arrondir } from '@logibtp/socle';
import { ratio } from '@logibtp/bibliotheque';
import { PageBase } from '@logibtp/navigation';
import { echapper, formatNombre, creerCombo, lirePreferences, ecrirePreferences, formatDate, formatDateHeure, formatLibre, telechargerCsv, celluleCsv, nombreSaisi, saisir } from '@logibtp/socle/ui';
import { api } from '../api.js';

// Module Stock, lot 4 (ANALYSE-MODULE-STOCK.md § 5.5, § 5.6, S16 à S21) : magasin (comptoir de sortie et de retour
// d'un dépôt, pour un chantier ou en dotation d'un salarié : articles choisis par code, libellé ou marque ; retour
// réutilisable ou mis au rebut), visuel des dotations (salariés × articles sur une période : sorti, rendu, rebut, net
// doté ; dates au survol ; export CSV) et onglet Dotations de la fiche salarié.

const DOTATIONS = textesParCode('stock_btp.magasin.dotations', ['EPI', 'OUTILLAGE']);
const nomSalarie = (s) => `${s.nom} ${s.prenom}${s.code ? ` (${s.code})` : ''}`;

/** Dépôts du comptoir, triés par code. */
export function depotsTries(lieux) {
  return lieux.filter((l) => l.depot).sort((a, b) => String(a.code).localeCompare(String(b.code), 'fr', { numeric: true }));
}

/** Stock présent d'un dépôt (état de v_stk_stock) par article ; un article absent de l'état n'a pas de stock. */
export function disponiblesParArticle(etat) {
  return new Map((etat?.lignes ?? []).map((l) => [l.ele_id, l]));
}

/** Quantité saisie positive (Dec), null sinon. */
export function quantitePositive(q) {
  try {
    const d = D(q);
    return d && d.isFinite() && d.gt(0) ? d : null;
  } catch {
    return null;
  }
}

/**
 * Unités de saisie d'un article (T1231a, M3) : l'unité de stock d'abord, puis les unités dont la conversion est
 * calculable ; [{ unite, ratio (Dec : quantité en unité de stock pour 1 unité) }].
 */
export function unitesMagasin(a) {
  const liste = [{ unite: a.unite, ratio: D(1) }];
  for (const { unite } of a.unites ?? []) {
    if (!unite || liste.some((x) => x.unite === unite)) continue;
    try {
      liste.push({ unite, ratio: ratio(unite, { unite_stock: a.unite, unites: a.unites, donnees: a.donnees ?? {} }) });
    } catch { /* sans conversion : unité non proposée */ }
  }
  return liste;
}

/** Quantité d'une ligne du panier en unité de stock (Dec ; 0 si elle n'est pas lisible). */
export const quantiteStock = (ligne) => (quantitePositive(ligne.quantite) ?? D(0)).times(D(ligne.ratio ?? 1));

/**
 * Quantité en unité de stock telle qu'elle est mouvementée : après une conversion, à la précision de l'unité de stock
 * (comme les mouvements, S22) ; saisie en unité de stock, inchangée.
 */
const arrondiStock = (q, converti, precision) => (converti ? arrondir(q, precision ?? 2) : arr6(q));
const convertie = (ligne) => ligne.unite !== ligne.uniteStock;

/**
 * Ajoute un article au panier dans l'unité saisie : même article et même unité (hors rebut) cumulés, sinon ligne à part.
 * false sans quantité positive en unité de stock ou sans conversion de l'unité.
 */
export function ajouterAuPanier(panier, a, quantite, unite = a.unite) {
  const q = quantitePositive(quantite);
  const u = unitesMagasin(a).find((x) => x.unite === unite);
  if (!q || !u || !arrondiStock(q.times(u.ratio), unite !== a.unite, a.precision).gt(0)) return false;
  const l = panier.find((x) => x.ele === a.id && x.unite === unite && !x.rebut);
  if (l) l.quantite = S((quantitePositive(l.quantite) ?? D(0)).plus(q));
  else {
    panier.push({ ele: a.id, code: a.code, libelle: a.libelle, unite, uniteStock: a.unite, precision: a.precision, ratio: S(u.ratio), quantite: S(q), rebut: false });
  }
  return true;
}

/** Lignes envoyées, en unité de stock : un article (rebut à part) saisi dans plusieurs unités est cumulé avant l'arrondi. */
export function lignesEnvoi(panier, retour = false) {
  const cumul = new Map();
  for (const l of panier) {
    const rebut = retour && l.rebut;
    const cle = `${l.ele}|${rebut}`;
    const x = cumul.get(cle) ?? { ele: l.ele, quantite: D(0), rebut, converti: false, precision: l.precision };
    x.converti ||= convertie(l);
    x.quantite = x.quantite.plus(quantiteStock(l));
    cumul.set(cle, x);
  }
  return [...cumul.values()].map((x) => ({ ele: x.ele, quantite: S(arrondiStock(x.quantite, x.converti, x.precision)), rebut: x.rebut }));
}

/**
 * Cellule « Disponible » d'une ligne de sortie ; état non lu (refus, hors ligne) : tiret ; signalée si le cumul de
 * l'article dans le panier, en unité de stock, dépasse le disponible.
 */
export function disponibleLigne(dispos, ligne, panier = [ligne]) {
  if (!dispos) return { texte: '—', insuffisant: false };
  const d = dispos.get(ligne.ele);
  const quantite = d?.quantite ?? 0;
  const demande = lignesEnvoi(panier.filter((x) => x.ele === ligne.ele))[0]?.quantite ?? 0;
  return { texte: formatNombre(quantite, d?.precision ?? 0), insuffisant: D(demande).gt(D(quantite)) };
}

/** « soit 30 m2 » : quantité d'une ligne saisie dans une autre unité que celle du stock ; vide sinon. */
export function equivalence(ligne) {
  if (!convertie(ligne) || !quantitePositive(ligne.quantite)) return '';
  return texte('stock_btp.magasin.equivalence', { quantite: formatLibre(S(arrondiStock(quantiteStock(ligne), true, ligne.precision)), 6), unite: ligne.uniteStock });
}

/**
 * Quantités d'une sortie à corriger (T1231a, M4), en unité de stock : saisies (texte par article) comparées aux quantités
 * sorties. null : saisie illisible ou négative ; [] : rien de changé ; sinon toutes les lignes, 0 compris.
 */
export function lignesCorrigees(lignes, saisies) {
  const r = [];
  let change = false;
  for (const l of lignes) {
    let q;
    try { q = D(saisies.get(l.ele)); } catch { return null; }
    if (!q?.isFinite() || q.lt(0)) return null;
    change ||= !q.eq(D(l.quantite));
    r.push({ ele: l.ele, quantite: S(q) });
  }
  return change ? r : [];
}

/** Comptoir du magasin : /stock/magasin?lieu=&mode=sortie|retour|correction&salarie=&sortie=. */
export class PageMagasin extends PageBase {
  icone = icone('stock_btp_magasin');
  #panier = [];
  /** Stock présent du dépôt choisi (null : pas encore lu ou lecture refusée). */
  #dispos = null;

  get modifiee() { return this.#panier.length > 0; }

  async ouvrir() {
    this.titre = texte('stock_btp.routes.magasin');
    const p = new URLSearchParams(globalThis.location?.search ?? '');
    this.mode = ['retour', 'correction'].includes(p.get('mode')) ? p.get('mode') : 'sortie';
    this.sortie = Number(p.get('sortie')) || null;
    this.conteneur.innerHTML = `<div class="page-parametres page-magasin"><div class="entete-page"><h1 class="page-titre">${iconeHtml('stock_btp_magasin')} ${texteHtml('stock_btp.routes.magasin')}</h1>
      <span data-lieu></span><span class="onglets"><button type="button" data-mode="sortie">${iconeHtml('stock_btp_sortie')} ${texteHtml('stock_btp.magasin.sortie')}</button><button type="button" data-mode="retour">${iconeHtml('stock_btp_entree')} ${texteHtml('stock_btp.magasin.retour')}</button><button type="button" data-mode="correction">${iconeHtml('stock_btp_valider')} ${texteHtml('stock_btp.magasin.correction.action')}</button></span></div>
      <div data-saisie><p class="ligne"><label><input type="radio" name="benef" value="salarie" checked> ${texteHtml('stock_btp.magasin.benef_salarie')}</label> <label><input type="radio" name="benef" value="chantier"> ${texteHtml('stock_btp.magasin.chantier')}</label>
        <span data-beneficiaire></span></p>
      <p class="ligne"><span data-marques></span> <span data-article></span> <label>${texteHtml('stock_btp.colonnes.quantite')} <input data-quantite size="6" value="1"></label> <span data-unite></span> <span data-equivalence class="aide"></span>
        <button type="button" data-ajouter>${iconeHtml('ajouter')} ${texteHtml('commun.ajouter')}</button></p>
      <div data-panier></div>
      <p class="ligne"><label>${texteHtml('stock_btp.magasin.commentaire')} <input data-commentaire size="40"></label> <button type="button" class="principal" data-valider>${texteHtml('commun.valider')}</button></p></div>
      <div data-correction hidden></div>
      <div data-resultat></div></div>`;
    const [lieux, articles, marques, salaries, refs, acces] = await Promise.all([api.stock.lieux(), api.stock.articles(), api.stock.marques(), api.stock.salaries(),
      (await this.app.services()).structure?.referentiels().catch(() => null),
      // Droit de faire sorties et retours (T1223a, lot 9) ; réponse absente (hors ligne) : le serveur contrôlera.
      api.stock.accesMagasin().catch(() => null)]);
    this.peutGerer = acces?.peut_gerer !== false;
    this.articles = articles;
    this.salaries = salaries;
    const depots = depotsTries(lieux);
    this.lieu = Number(p.get('lieu')) || depots[0]?.id || null;
    const lieu = creerCombo({ options: depots.map((l) => ({ valeur: l.id, libelle: `${l.code} – ${l.libelle}` })), valeur: this.lieu ?? '', vide: false });
    lieu.addEventListener('change', () => { this.lieu = Number(lieu.valeurCombo); this.sortie = null; this.#chargerDisponibles(); if (this.mode === 'correction') this.#rendreCorrection(); });
    this.conteneur.querySelector('[data-lieu]').append(lieu);
    this.comboSalarie = creerCombo({ options: salaries.map((s) => ({ valeur: s.id, libelle: nomSalarie(s) })), valeur: Number(p.get('salarie')) || '', titre: texte('stock_btp.magasin.salarie') });
    this.comboSalarie.placeholder = texte('stock_btp.magasin.salarie_placeholder');
    this.comboSalarie.size = 30;
    this.comboChantier = creerCombo({ options: (refs?.chantiers ?? []).filter((c) => !String(c.code).startsWith('DOT-')).map((c) => ({ valeur: c.id, libelle: `${c.code} – ${c.libelle ?? ''}` })), valeur: '', titre: texte('stock_btp.magasin.chantier') });
    this.comboChantier.placeholder = texte('stock_btp.magasin.chantier_placeholder');
    this.comboChantier.size = 30;
    const zoneBenef = this.conteneur.querySelector('[data-beneficiaire]');
    const benef = () => { zoneBenef.replaceChildren(this.#benef() === 'salarie' ? this.comboSalarie : this.comboChantier); };
    this.conteneur.querySelectorAll('input[name="benef"]').forEach((r) => r.addEventListener('change', benef));
    benef();
    // Marques : filtre rapide des articles proposés.
    this.marque = null;
    const zoneMarques = this.conteneur.querySelector('[data-marques]');
    zoneMarques.innerHTML = marques.filter((m) => m.actif).map((m) => `<button type="button" class="pastille" data-marque="${echapper(m.code)}" style="border-color:${echapper(m.couleur ?? '')}">${echapper(m.libelle)}</button>`).join(' ');
    zoneMarques.querySelectorAll('[data-marque]').forEach((b) => b.addEventListener('click', () => {
      this.marque = this.marque === b.dataset.marque ? null : b.dataset.marque;
      zoneMarques.querySelectorAll('[data-marque]').forEach((x) => x.classList.toggle('actif', x.dataset.marque === this.marque));
      this.#comboArticle();
    }));
    this.#comboArticle();
    this.conteneur.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => {
      this.mode = b.dataset.mode;
      this.#rendre();
      if (this.mode === 'correction') this.#rendreCorrection();
    }));
    this.conteneur.querySelector('[data-ajouter]').addEventListener('click', () => this.#ajouter());
    this.conteneur.querySelector('[data-quantite]').addEventListener('keydown', (e) => { if (e.key === 'Enter') this.#ajouter(); });
    this.conteneur.querySelector('[data-quantite]').addEventListener('input', () => this.#equivalenceSaisie());
    this.conteneur.querySelector('[data-valider]').addEventListener('click', () => this.#valider());
    this.#rendre();
    await this.#chargerDisponibles();
    if (this.mode === 'correction') await this.#rendreCorrection();
  }

  async #chargerDisponibles() {
    const lieu = this.lieu;
    this.#dispos = null;
    this.#rendre();
    if (!lieu) return;
    const etat = await api.stock.etat(lieu).catch(() => null);
    // Réponse d'un dépôt quitté entre-temps : ignorée.
    if (lieu !== this.lieu || !etat) return;
    this.#dispos = disponiblesParArticle(etat);
    this.#rendre();
  }

  #benef() { return this.conteneur.querySelector('input[name="benef"]:checked').value; }

  #comboArticle() {
    const liste = this.articles.filter((a) => articleDeMarque(a, this.marque));
    this.comboArticle = creerCombo({ options: liste.map((a) => ({ valeur: a.id, libelle: `${a.code} – ${a.libelle}${a.dotation ? ` [${DOTATIONS[a.dotation]}]` : ''}` })), valeur: '', titre: texte('stock_btp.colonnes.article') });
    this.comboArticle.placeholder = texte('stock_btp.magasin.article_placeholder');
    this.comboArticle.size = 40;
    this.comboArticle.addEventListener('change', () => this.#choisirUnite());
    this.conteneur.querySelector('[data-article]').replaceChildren(this.comboArticle);
    this.#choisirUnite();
  }

  #articleChoisi() { return this.articles.find((x) => x.id === Number(this.comboArticle.valeurCombo)); }

  /** Unité de la quantité, dès que l'article est choisi : liste quand des conversions sont connues, sinon l'unité de stock. */
  #choisirUnite() {
    const a = this.#articleChoisi();
    const zone = this.conteneur.querySelector('[data-unite]');
    const unites = a ? unitesMagasin(a) : [];
    this.comboUnite = unites.length > 1
      ? creerCombo({ options: unites.map((u) => ({ valeur: u.unite, libelle: u.unite })), valeur: a.unite, vide: false, titre: texte('stock_btp.magasin.unite_saisie') })
      : null;
    if (this.comboUnite) {
      this.comboUnite.size = 6;
      this.comboUnite.addEventListener('change', () => this.#equivalenceSaisie());
      zone.replaceChildren(this.comboUnite);
    } else zone.textContent = a?.unite ?? '';
    this.#equivalenceSaisie();
  }

  #uniteSaisie(a) { return this.comboUnite?.valeurCombo || a.unite; }

  #equivalenceSaisie() {
    const a = this.#articleChoisi();
    const panier = [];
    const ok = a && ajouterAuPanier(panier, a, nombreSaisi(this.conteneur.querySelector('[data-quantite]').value), this.#uniteSaisie(a));
    this.conteneur.querySelector('[data-equivalence]').textContent = ok ? equivalence(panier[0]) : '';
  }

  #ajouter() {
    const a = this.#articleChoisi();
    const q = nombreSaisi(this.conteneur.querySelector('[data-quantite]').value);
    if (!a || !ajouterAuPanier(this.#panier, a, q, this.#uniteSaisie(a))) { this.app.message(texte('stock_btp.magasin.article_quantite'), 'avertissement'); return; }
    this.conteneur.querySelector('[data-quantite]').value = '1';
    this.comboArticle.definirValeur('');
    this.#choisirUnite();
    this.comboArticle.focus();
    this.#rendre();
  }

  #rendre() {
    this.conteneur.querySelectorAll('[data-mode]').forEach((b) => b.classList.toggle('actif', b.dataset.mode === this.mode));
    const retour = this.mode === 'retour';
    const correction = this.mode === 'correction';
    this.conteneur.querySelector('[data-saisie]').hidden = correction;
    this.conteneur.querySelector('[data-correction]').hidden = !correction;
    const valider = this.conteneur.querySelector('[data-valider]');
    valider.textContent = retour ? texte('stock_btp.magasin.valider_retour') : texte('stock_btp.magasin.valider_sortie');
    valider.disabled = !this.peutGerer;
    valider.title = this.peutGerer ? '' : texte('stock_btp.magasin.reserve');
    const zone = this.conteneur.querySelector('[data-panier]');
    zone.innerHTML = this.#panier.length ? `<table class="tableau-compact"><thead><tr><th>${texteHtml('stock_btp.colonnes.article')}</th><th>${texteHtml('commun.libelle')}</th><th>${texteHtml('stock_btp.colonnes.quantite')}</th><th>${texteHtml('stock_btp.colonnes.unite_court')}</th>
      ${retour ? `<th title="${texteHtml('stock_btp.magasin.rebut_titre')}">${texteHtml('stock_btp.magasin.rebut')}</th>` : `<th title="${texteHtml('stock_btp.magasin.disponible_titre')}">${texteHtml('stock_btp.magasin.disponible')}</th>`}<th class="cellule-boutons"></th></tr></thead><tbody>
      ${this.#panier.map((l, i) => `<tr data-i="${i}"><td>${echapper(l.code)}</td><td>${echapper(l.libelle)}</td><td><input data-q size="6" value="${echapper(String(l.quantite))}"></td>
        <td>${echapper(l.unite)} <span data-equiv class="aide">${echapper(equivalence(l))}</span></td>${retour ? `<td><input type="checkbox" data-rebut ${l.rebut ? 'checked' : ''}></td>` : this.#celluleDisponible(l)}
        <td class="cellule-boutons"><button type="button" data-retirer title="${texteHtml('commun.retirer')}">${iconeHtml('retirer')}</button></td></tr>`).join('')}</tbody></table>`
      : `<p class="aide">${retour ? texteHtml('stock_btp.magasin.aide_retour') : texteHtml('stock_btp.magasin.aide_sortie')}</p>`;
    zone.querySelectorAll('tr[data-i]').forEach((tr) => {
      const l = this.#panier[Number(tr.dataset.i)];
      tr.querySelector('[data-q]').addEventListener('change', (e) => {
        const q = nombreSaisi(e.target.value);
        if (!quantitePositive(q) || !arrondiStock(quantiteStock({ ...l, quantite: q }), convertie(l), l.precision).gt(0)) {
          this.app.message(texte('stock_btp.magasin.article_quantite'), 'avertissement');
          e.target.value = l.quantite;
          return;
        }
        l.quantite = q;
        tr.querySelector('[data-equiv]').textContent = equivalence(l);
        // Le disponible compare le cumul de l'article : toutes ses lignes sont revues.
        zone.querySelectorAll('tr[data-i]').forEach((x) => x.querySelector('[data-dispo]')?.classList.toggle('avertissement', disponibleLigne(this.#dispos, this.#panier[Number(x.dataset.i)], this.#panier).insuffisant));
      });
      tr.querySelector('[data-rebut]')?.addEventListener('change', (e) => { l.rebut = e.target.checked; });
      tr.querySelector('[data-retirer]').addEventListener('click', () => { this.#panier.splice(this.#panier.indexOf(l), 1); this.#rendre(); });
    });
  }

  #celluleDisponible(ligne) {
    const d = disponibleLigne(this.#dispos, ligne, this.#panier);
    // Disponible en unité de stock : unité rappelée quand la ligne est saisie dans une autre.
    const unite = this.#dispos && ligne.unite !== ligne.uniteStock ? ` ${ligne.uniteStock}` : '';
    return `<td data-dispo class="nombre${d.insuffisant ? ' avertissement' : ''}">${echapper(d.texte + unite)}</td>`;
  }

  /** Sorties du dépôt encore à corriger ; choisie : ses lignes et la saisie des bonnes quantités (T1231a, M4). */
  async #rendreCorrection() {
    const zone = this.conteneur.querySelector('[data-correction]');
    const lieu = this.lieu;
    let sorties;
    try { sorties = await api.stock.sortiesACorriger(lieu); } catch (e) { this.app.erreur(e); return; }
    if (lieu !== this.lieu || this.mode !== 'correction') return;
    zone.innerHTML = `<p class="aide">${texteHtml('stock_btp.magasin.correction.aide')}</p><p class="ligne"><span data-sorties></span></p><div data-sortie></div>`;
    const combo = creerCombo({ options: sorties.map((s) => ({ valeur: s.ent_id, libelle: [s.numero, formatDate(String(s.date).slice(0, 10)), s.beneficiaire].filter(Boolean).join(' – ') })),
      valeur: this.sortie ?? '', titre: texte('stock_btp.magasin.correction.sortie') });
    combo.placeholder = texte('stock_btp.magasin.correction.sortie_placeholder');
    combo.size = 50;
    combo.addEventListener('change', () => { this.sortie = Number(combo.valeurCombo) || null; this.#rendreSortie(); });
    zone.querySelector('[data-sorties]').append(combo);
    await this.#rendreSortie();
  }

  async #rendreSortie() {
    const zone = this.conteneur.querySelector('[data-sortie]');
    const id = this.sortie;
    zone.replaceChildren();
    if (!id) return;
    let d;
    try { d = await api.stock.sortieACorriger(id); } catch (e) { this.app.erreur(e); return; }
    if (id !== this.sortie) return;
    if (d.refus) { zone.innerHTML = `<p class="avertissement">${echapper(d.refus)}</p>`; return; }
    zone.innerHTML = `<table class="tableau-compact"><thead><tr><th>${texteHtml('stock_btp.colonnes.article')}</th><th>${texteHtml('commun.libelle')}</th>
      <th>${texteHtml('stock_btp.magasin.correction.sorti')}</th><th>${texteHtml('stock_btp.magasin.correction.bonne_quantite')}</th><th>${texteHtml('stock_btp.colonnes.unite_court')}</th></tr></thead><tbody>
      ${d.lignes.map((l) => `<tr><td>${echapper(l.code)}</td><td>${echapper(l.libelle ?? '')}</td><td class="nombre">${echapper(formatLibre(S(D(l.quantite)), 6))}</td>
        <td><input data-ele="${l.ele}" size="8" value="${echapper(String(l.quantite))}"></td><td>${echapper(l.unite ?? '')}</td></tr>`).join('')}</tbody></table>
      <p class="ligne"><button type="button" class="principal" data-corriger>${iconeHtml('stock_btp_valider')} ${texteHtml('stock_btp.magasin.correction.valider')}</button></p>`;
    const bouton = zone.querySelector('[data-corriger]');
    bouton.disabled = !this.peutGerer;
    bouton.title = this.peutGerer ? '' : texte('stock_btp.magasin.reserve');
    bouton.addEventListener('click', async () => {
      const saisies = new Map([...zone.querySelectorAll('input[data-ele]')].map((i) => [Number(i.dataset.ele), nombreSaisi(i.value)]));
      const lignes = lignesCorrigees(d.lignes, saisies);
      if (!lignes?.length) { this.app.message(texte(lignes ? 'stock_btp.magasin.correction.inchangee' : 'stock_btp.magasin.correction.quantite'), 'avertissement'); return; }
      bouton.disabled = true;
      try {
        const pieces = await api.stock.corrigerSortie(id, lignes);
        this.sortie = null;
        this.#afficherPieces(pieces);
        this.app.message(texte('stock_btp.magasin.correction.ok'), 'succes');
        const avertis = pieces.flatMap((p) => p.avertissements ?? []);
        if (avertis.length) this.app.message(avertis.join('\n'), 'avertissement');
        await this.#chargerDisponibles();
        await this.#rendreCorrection();
      } catch (e) { bouton.disabled = false; this.app.erreur(e); }
    });
  }

  /** Pièces créées, en liens ; une sortie propose aussitôt sa correction. */
  #afficherPieces(pieces, corrigeable = false) {
    const zone = this.conteneur.querySelector('[data-resultat]');
    zone.innerHTML = `<p class="succes">${iconeHtml('stock_btp_valider')} ${pieces.map((p) => `<a href="${urlDocument(p.ent_id)}" data-doc>${echapper(p.numero ?? '')}</a> (${echapper(pluriel('stock_btp.magasin.lignes', p.lignes))})${
      corrigeable ? ` <button type="button" data-corriger-sortie="${p.ent_id}">${texteHtml('stock_btp.magasin.correction.action')}</button>` : ''}`).join(', ')}</p>`;
    zone.querySelectorAll('[data-doc]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); this.app.naviguer(a.getAttribute('href'), { nouvelleFenetre: true }); }));
    zone.querySelectorAll('[data-corriger-sortie]').forEach((b) => b.addEventListener('click', () => {
      this.sortie = Number(b.dataset.corrigerSortie);
      this.mode = 'correction';
      zone.replaceChildren();
      this.#rendre();
      this.#rendreCorrection();
    }));
  }

  async #valider() {
    const salarie = this.#benef() === 'salarie' ? Number(this.comboSalarie.valeurCombo) || null : null;
    const chantier = this.#benef() === 'chantier' ? Number(this.comboChantier.valeurCombo) || null : null;
    if (!salarie && !chantier) { this.app.message(texte('stock_btp.magasin.beneficiaire'), 'avertissement'); return; }
    if (!this.#panier.length) { this.app.message(texte('stock_btp.magasin.aucun_article'), 'avertissement'); return; }
    const saisie = { lieu: this.lieu, salarie, chantier, commentaire: this.conteneur.querySelector('[data-commentaire]').value,
      lignes: lignesEnvoi(this.#panier, this.mode === 'retour') };
    try {
      const pieces = await (this.mode === 'retour' ? api.stock.retourMagasin(saisie) : api.stock.sortieMagasin(saisie));
      this.#panier = [];
      this.#rendre();
      this.#afficherPieces(pieces, this.mode === 'sortie');
      this.app.message(this.mode === 'retour' ? texte('stock_btp.magasin.retour_ok') : texte('stock_btp.magasin.sortie_ok'), 'succes');
      // Sortie acceptée au-delà du disponible (réservé par d'autres pièces, ou stock négatif forcé).
      const avertis = pieces.flatMap((p) => p.avertissements ?? []);
      if (avertis.length) this.app.message(avertis.join('\n'), 'avertissement');
      await this.#chargerDisponibles();
    } catch (e) { this.app.erreur(e); }
  }
}

/**
 * Article retenu par la pastille de marque : marqué, ou mis en dotation du même code (marques livrées EPI et OUTILLAGE =
 * types de dotation) ; sans pastille, tous (T1225a, N6 : la pastille EPI vidait la liste des articles en dotation EPI).
 */
export function articleDeMarque(a, marque) {
  return !marque || (a.marques ?? []).includes(marque) || a.dotation === marque;
}

/** Dotations par salarié sur une période : /stock/dotations?du=&au=. */
export class PageDotations extends PageBase {
  icone = icone('stock_btp_dotation');

  async ouvrir() {
    this.titre = texte('stock_btp.routes.dotations');
    const p = new URLSearchParams(globalThis.location?.search ?? '');
    const an = new Date(); an.setFullYear(an.getFullYear() - 1);
    this.conteneur.innerHTML = `<div class="page-parametres"><div class="entete-page"><h1 class="page-titre">${iconeHtml('stock_btp_dotation')} ${texteHtml('stock_btp.routes.dotations')}</h1>
      <label>${texteHtml('stock_btp.dotations.du')} <input type="date" data-du value="${p.get('du') ?? dateLocale(an)}"></label> <label>${texteHtml('stock_btp.dotations.au')} <input type="date" data-au value="${p.get('au') ?? aujourdhui()}"></label>
      <span data-type></span><input type="search" data-recherche placeholder="${texteHtml('stock_btp.dotations.recherche')}" size="20"> <button type="button" data-csv>${iconeHtml('stock_btp_csv')} ${texteHtml('stock_btp.etat.csv')}</button></div>
      <p class="aide">${texteHtml('stock_btp.dotations.aide', { marque: icone('stock_btp_en_dotation') })}</p><div data-corps></div></div>`;
    this.articlesStock = new Map((await api.stock.articles()).map((a) => [a.id, a]));
    const type = creerCombo({ options: ['EPI', 'OUTILLAGE'].map((valeur) => ({ valeur, libelle: DOTATIONS[valeur] })), valeur: '', titre: texte('stock_btp.dotations.tous') });
    type.placeholder = texte('stock_btp.dotations.type_placeholder');
    type.addEventListener('change', () => { this.type = type.valeurCombo || null; this.#rendre(); });
    this.conteneur.querySelector('[data-type]').append(type);
    this.conteneur.querySelectorAll('[data-du], [data-au]').forEach((x) => x.addEventListener('change', () => this.#charger()));
    this.conteneur.querySelector('[data-recherche]').addEventListener('input', () => this.#rendre());
    this.conteneur.querySelector('[data-csv]').addEventListener('click', () => this.#exporter());
    await this.#charger();
  }

  async #charger() {
    this.donnees = await api.stock.dotations({ du: this.conteneur.querySelector('[data-du]').value, au: this.conteneur.querySelector('[data-au]').value });
    this.#rendre();
  }

  #vue() {
    const q = this.conteneur.querySelector('[data-recherche]').value.trim().toLowerCase();
    const articles = this.donnees.articles.filter((a) => !this.type || this.articlesStock.get(a.id)?.dotation === this.type);
    const ids = new Set(articles.map((a) => a.id));
    const salaries = this.donnees.salaries.filter((s) => (!q || `${s.nom} ${s.prenom} ${s.code ?? ''} ${s.service ?? ''}`.toLowerCase().includes(q))
      && s.articles.some((a) => ids.has(a.ele)));
    return { articles, salaries };
  }

  #rendre() {
    const { articles, salaries } = this.#vue();
    const cellule = (s, a) => {
      const x = s.articles.find((y) => y.ele === a.id);
      if (!x) return '<td></td>';
      const net = Number(x.sorti) - Number(x.rendu) - Number(x.rebut);
      const dates = x.mouvements.map((m) => `${formatDate(m.date)} ${Number(m.quantite) > 0 ? '+' : ''}${formatNombre(m.quantite, 2)} ${m.numero ?? ''}`).join('\n');
      return `<td class="nombre" title="${echapper(`${texte('stock_btp.dotations.survol', { sorti: formatNombre(x.sorti, 2), rendu: formatNombre(x.rendu, 2), rebut: formatNombre(x.rebut, 2) })}\n${dates}`)}">${net ? formatNombre(net, 2) : ''}${Number(x.net) ? ` ${iconeHtml('stock_btp_en_dotation')}` : ''}${pastilleRenouvellement(x)}</td>`;
    };
    this.conteneur.querySelector('[data-corps]').innerHTML = salaries.length ? `<table class="tableau-compact"><thead><tr><th>${texteHtml('stock_btp.magasin.salarie')}</th><th>${texteHtml('stock_btp.dotations.service')}</th>
      ${articles.map((a) => `<th title="${echapper(a.libelle ?? '')}">${echapper(a.code ?? '')}</th>`).join('')}</tr></thead><tbody>
      ${salaries.map((s) => `<tr><td><a href="${urlFiche(TYPE_FICHE.SALARIE, s.id)}" data-sal>${echapper(nomSalarie(s))}</a></td><td>${echapper(s.service ?? '')}</td>${articles.map((a) => cellule(s, a)).join('')}</tr>`).join('')}
      </tbody></table>` : `<p class="aide">${texteHtml('stock_btp.dotations.aucune')}</p>`;
    this.conteneur.querySelectorAll('[data-sal]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); this.app.naviguer(a.getAttribute('href'), { nouvelleFenetre: e.ctrlKey }); }));
  }

  #exporter() {
    const { articles, salaries } = this.#vue();
    const cel = celluleCsv;
    const lignes = [[texte('stock_btp.magasin.salarie'), texte('stock_btp.dotations.service'), texte('stock_btp.colonnes.article'), texte('commun.libelle'), texte('stock_btp.dotations.sorti'), texte('stock_btp.dotations.rendu'), texte('stock_btp.magasin.rebut'), texte('stock_btp.dotations.net'), texte('stock_btp.dotations.dates')].map(cel).join(';')];
    for (const s of salaries) {
      for (const x of s.articles) {
        const a = articles.find((y) => y.id === x.ele);
        if (!a) continue;
        lignes.push([cel(nomSalarie(s)), cel(s.service), cel(a.code), cel(a.libelle), x.sorti, x.rendu, x.rebut, x.net,
          cel(x.mouvements.map((m) => `${formatDate(m.date)} ${m.quantite}`).join(' | '))].map((v) => String(v).replace('.', ',')).join(';'));
      }
    }
    telechargerCsv(`dotations-${this.donnees.du}-${this.donnees.au}.csv`, lignes);
  }
}

/** Renouvellement d'un article doté : ⏰ si échu, ⌛ dans les 30 jours (date de la dernière sortie + durée de vie). */
export function pastilleRenouvellement(x) {
  if (!x?.renouveler_le || !(Number(x.net) > 0)) return '';
  const jours = (new Date(`${x.renouveler_le}T00:00`) - new Date(new Date().toDateString())) / 86400000;
  if (jours > 30) return '';
  return ` <span class="${jours < 0 ? 'avertissement' : ''}" title="${texteHtml('stock_btp.dotations.renouveler', { date: formatDate(x.renouveler_le) })}">${iconeHtml(jours < 0 ? 'stock_btp_renouveler_echu' : 'stock_btp_renouveler_bientot')}</span>`;
}

/** Saisies de la borne à valider (S17, S18) : /stock/a-valider ; accepter, ou refuser avec un motif (pièce annulée). */
export class PageSaisiesAValider extends PageBase {
  icone = icone('stock_btp_valide');

  async ouvrir() {
    this.titre = texte('stock_btp.routes.a_valider');
    this.conteneur.innerHTML = `<div class="page-parametres"><div class="entete-page"><h1 class="page-titre">${iconeHtml('stock_btp_valide')} ${texteHtml('stock_btp.routes.a_valider')}</h1></div>
      <p class="aide">${texteHtml('stock_btp.a_valider.aide')}</p>
      <div data-corps></div></div>`;
    await this.#charger();
  }

  async #charger() {
    const l = await api.stock.aValider();
    const z = this.conteneur.querySelector('[data-corps]');
    z.innerHTML = l.length ? `<table class="tableau-compact"><thead><tr><th>${texteHtml('stock_btp.colonnes.date')}</th><th>${texteHtml('stock_btp.colonnes.piece')}</th><th>${texteHtml('stock_btp.magasin.salarie')}</th><th>${texteHtml('stock_btp.a_valider.de')}</th><th>${texteHtml('stock_btp.a_valider.vers')}</th><th>${texteHtml('stock_btp.a_valider.articles')}</th><th class="cellule-boutons"></th></tr></thead><tbody>
      ${l.map((x) => `<tr data-id="${x.ent_id}"><td>${formatDateHeure(x.date)}</td>
        <td><a href="${urlDocument(x.ent_id)}" data-doc>${echapper(x.numero ?? '')}</a> <small>${echapper(x.type)}</small></td><td>${echapper(x.nom ?? '')}</td>
        <td>${echapper(x.origine ?? '')}</td><td>${echapper(x.destination ?? '')}</td><td>${echapper(x.lignes)}</td>
        <td class="cellule-boutons"><button type="button" class="bouton-icone" data-accepter title="${texteHtml('stock_btp.a_valider.accepter')}">${iconeHtml('stock_btp_valider')}</button><button type="button" class="bouton-icone" data-refuser title="${texteHtml('stock_btp.a_valider.refuser')}">${iconeHtml('retirer')}</button></td></tr>`).join('')}
      </tbody></table>` : `<p class="aide">${texteHtml('stock_btp.a_valider.aucune')}</p>`;
    z.querySelectorAll('tr[data-id]').forEach((tr) => {
      const id = Number(tr.dataset.id);
      tr.querySelector('[data-accepter]').addEventListener('click', async () => { try { await api.stock.traiterSaisie(id, true); await this.#charger(); } catch (e) { this.app.erreur(e); } });
      tr.querySelector('[data-refuser]').addEventListener('click', async () => {
        const motif = await saisir(texte('stock_btp.a_valider.motif'), '', { obligatoire: true });
        if (!motif) return;
        try { await api.stock.traiterSaisie(id, false, motif); await this.#charger(); } catch (e) { this.app.erreur(e); }
      });
      tr.querySelector('[data-doc]').addEventListener('click', (e) => { e.preventDefault(); this.app.naviguer(e.target.getAttribute('href'), { nouvelleFenetre: true }); });
    });
  }
}

/** Fiche de dotation à signer (S26) : /stock/dotations/fiche?salarie=&du=&au= ; imprimée par le navigateur. */
export class PageFicheDotation extends PageBase {
  icone = icone('stock_btp_imprimer');

  async ouvrir() {
    const p = new URLSearchParams(globalThis.location?.search ?? '');
    const salarie = Number(p.get('salarie'));
    const d = await api.stock.dotations({ du: p.get('du') ?? '2000-01-01', au: p.get('au') ?? null, salarie });
    const s = d.salaries[0];
    const art = new Map(d.articles.map((a) => [a.id, a]));
    this.titre = s ? texte('stock_btp.fiche.titre_salarie', { nom: `${s.prenom} ${s.nom}` }) : texte('stock_btp.routes.fiche_dotation');
    const lignes = (s?.articles ?? []).flatMap((x) => x.mouvements.map((m) => ({ ...m, a: art.get(x.ele) }))).sort((a, b) => new Date(a.date) - new Date(b.date));
    this.conteneur.innerHTML = `<div class="page-parametres fiche-dotation"><div class="entete-page sans-impression"><h1 class="page-titre">${iconeHtml('stock_btp_imprimer')} ${texteHtml('stock_btp.routes.fiche_dotation')}</h1>
        <button type="button" class="principal" data-imprimer title="${texteHtml('stock_btp.fiche.edition_titre')}">${iconeHtml('stock_btp_imprimer')} ${texteHtml('stock_btp.inventaire.imprimer')}</button></div>
      <h2>${texteHtml('stock_btp.fiche.titre')}</h2>
      <p>${texteHtml('stock_btp.fiche.salarie')} <b>${s ? echapper(`${s.prenom} ${s.nom}`) : '—'}</b>${s?.code ? ` (${echapper(s.code)})` : ''}${s?.service ? ` · ${echapper(s.service)}` : ''} · ${texteHtml('stock_btp.fiche.periode', { du: formatDate(d.du), au: formatDate(d.au) })}</p>
      <table class="tableau-compact pleine-largeur"><thead><tr><th>${texteHtml('stock_btp.colonnes.date')}</th><th>${texteHtml('stock_btp.colonnes.article')}</th><th>${texteHtml('commun.libelle')}</th><th>${texteHtml('stock_btp.fiche.remis')}</th><th>${texteHtml('stock_btp.dotations.rendu')}</th><th>${texteHtml('stock_btp.colonnes.piece')}</th></tr></thead><tbody>
        ${lignes.map((m) => `<tr><td>${formatDate(m.date)}</td><td>${echapper(m.a?.code ?? '')}</td><td>${echapper(m.a?.libelle ?? '')}</td>
          <td class="nombre">${Number(m.quantite) > 0 ? formatNombre(m.quantite, 2) : ''}</td><td class="nombre">${Number(m.quantite) < 0 ? formatNombre(-m.quantite, 2) : ''}</td>
          <td>${echapper(m.numero ?? '')}</td></tr>`).join('') || `<tr><td colspan="6">${texteHtml('stock_btp.article.aucun_mouvement')}</td></tr>`}</tbody></table>
      <p>${texteHtml('stock_btp.fiche.engagement')}</p>
      <h2>${texteHtml('stock_btp.fiche.signees')}</h2><div data-signees><p class="aide">${texteHtml('stock_btp.article.chargement')}</p></div></div>`;
    // Impression par le module Édition (modèle FICHE_DOTATION) : même fiche que celle signée à la borne et rangée en GED.
    const edition = (parametres) => `/edition?${new URLSearchParams({ source: 'fiche', id: `${TYPE_FICHE.SALARIE}/${salarie}`, modele: MODELE_EDITION.FICHE_DOTATION, ...parametres })}`;
    const ouvrir = (e, url) => { e.preventDefault(); this.app.naviguer(url, { nouvelleFenetre: true }); };
    this.conteneur.querySelector('[data-imprimer]').addEventListener('click', (e) => ouvrir(e, edition({ p_du: d.du, p_au: d.au })));
    const zone = this.conteneur.querySelector('[data-signees]');
    const f = await api.stock.fichesDotation(salarie);
    zone.innerHTML = `<p class="aide">${f.a_signer.nombre ? echapper(pluriel('stock_btp.fiche.a_signer', f.a_signer.nombre, { du: formatDate(f.a_signer.du), au: formatDate(f.a_signer.au) })) : texteHtml('stock_btp.fiche.rien_a_signer')}</p>
      ${f.fiches.length ? `<table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('stock_btp.fiche.periode_colonne')}</th><th>${texteHtml('stock_btp.fiche.signee_le')}</th><th>${texteHtml('stock_btp.fiche.lieu')}</th><th class="cellule-boutons"></th></tr></thead><tbody>
      ${f.fiches.map((x) => `<tr><td>${texteHtml('stock_btp.fiche.periode', { du: formatDate(x.du), au: formatDate(x.au) })}</td><td>${x.signe_le ? `${formatDateHeure(x.signe_le)} ${echapper(x.signataire ?? '')}` : '—'}</td>
        <td>${texteHtml(`stock_btp.fiche.lieux.${x.lieu}`)}</td><td class="cellule-boutons"><a href="${edition({ p_fiche: x.id })}" data-edition="${x.id}" title="${texteHtml('stock_btp.fiche.reimprimer')}">${iconeHtml('stock_btp_imprimer')}</a></td></tr>`).join('')}</tbody></table>`
      : `<p class="aide">${texteHtml('stock_btp.fiche.aucune_signee')}</p>`}`;
    zone.querySelectorAll('[data-edition]').forEach((a) => a.addEventListener('click', (e) => ouvrir(e, a.getAttribute('href'))));
  }
}

/** Périodes de l'onglet Dotations : mouvements depuis N mois (null : toutes dates). */
const LIBELLES_PERIODES = textesParCode('stock_btp.dotations.periodes', ['1M', '6M', '1A', 'TOUT']);
const PERIODES_DOTATION = [{ code: '1M', mois: 1 }, { code: '6M', mois: 6 }, { code: '1A', mois: 12 }, { code: 'TOUT', mois: null }]
  .map((p) => ({ ...p, get libelle() { return LIBELLES_PERIODES[p.code]; } }));

/**
 * Onglet Dotations de la fiche salarié : articles encore dotés (au jour) ; sorti, rendu, rebut et mouvements de la
 * période choisie (1 mois, 6 mois, 1 an, tout ; préférence `dotationsPeriode`) ; totaux par unité en pied.
 */
export async function rendreDotationsSalarie(corps, { salarie, naviguer }) {
  const periode = PERIODES_DOTATION.find((p) => p.code === lirePreferences().dotationsPeriode) ?? PERIODES_DOTATION[2];
  const debut = new Date();
  if (periode.mois) debut.setMonth(debut.getMonth() - periode.mois);
  corps.innerHTML = `<p class="aide">${texteHtml('stock_btp.article.chargement')}</p>`;
  const d = await api.stock.dotations({ du: periode.mois ? dateLocale(debut) : '2000-01-01', salarie });
  const s = d.salaries[0];
  const art = new Map(d.articles.map((a) => [a.id, a]));
  const boutons = PERIODES_DOTATION.map((p) => `<button type="button" data-periode="${p.code}" class="${p === periode ? 'actif principal' : ''}" title="${p.mois ? texteHtml('stock_btp.dotations.periode_titre', { periode: p.libelle }) : texteHtml('stock_btp.dotations.periode_tout')}">${echapper(p.libelle)}</button>`).join('');
  const liens = `<a href="/stock/magasin?salarie=${salarie}" data-url>${iconeHtml('stock_btp_magasin')} ${texteHtml('stock_btp.dotations.doter')}</a> · <a href="/stock/magasin?mode=retour&salarie=${salarie}" data-url>${iconeHtml('stock_btp_entree')} ${texteHtml('stock_btp.magasin.retour')}</a>
      · <a href="/stock/dotations/fiche?salarie=${salarie}" data-url>${iconeHtml('stock_btp_imprimer')} ${texteHtml('stock_btp.dotations.fiche')}</a>`;
  if (!s) { corps.innerHTML = `<div class="titre-actions"><span class="titre-actions-boutons">${boutons}</span></div><p class="aide">${texteHtml('stock_btp.dotations.aucune')} ${liens}</p>`; }
  else {
    // Totaux par unité (quantités de même unité seulement).
    const totaux = new Map();
    for (const x of s.articles) {
      const u = art.get(x.ele)?.unite ?? '';
      const t = totaux.get(u) ?? { net: 0, sorti: 0, rendu: 0, rebut: 0, n: 0 };
      for (const k of ['net', 'sorti', 'rendu', 'rebut']) t[k] += Number(x[k]) || 0;
      t.n += 1;
      totaux.set(u, t);
    }
    corps.innerHTML = `<div class="titre-actions"><p class="ligne">${liens}</p><span class="titre-actions-boutons">${boutons}</span></div>
      <table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('stock_btp.colonnes.article')}</th><th>${texteHtml('commun.libelle')}</th><th>${texteHtml('stock_btp.dotations.dote')}<br><small>${texteHtml('stock_btp.dotations.aujourdhui')}</small></th><th>${texteHtml('stock_btp.dotations.sorti')}<br><small>${echapper(periode.libelle)}</small></th><th>${texteHtml('stock_btp.dotations.rendu')}<br><small>${echapper(periode.libelle)}</small></th><th>${texteHtml('stock_btp.magasin.rebut')}<br><small>${echapper(periode.libelle)}</small></th><th>${texteHtml('stock_btp.dotations.mouvements')}</th></tr></thead><tbody>
      ${s.articles.map((x) => { const a = art.get(x.ele); return `<tr><td>${echapper(a?.code ?? '')}</td><td>${echapper(a?.libelle ?? '')}</td><td class="nombre"><b>${formatNombre(x.net, 2)}</b> ${echapper(a?.unite ?? '')}${pastilleRenouvellement(x)}</td>
        <td class="nombre">${formatNombre(x.sorti, 2)}</td><td class="nombre">${formatNombre(x.rendu, 2)}</td><td class="nombre">${formatNombre(x.rebut, 2)}</td>
        <td>${x.mouvements.map((m) => `${formatDate(m.date)} ${Number(m.quantite) > 0 ? '+' : ''}${formatNombre(m.quantite, 2)} <a href="${urlDocument(m.ent_id)}" data-url>${echapper(m.numero ?? '')}</a>`).join('<br>')}</td></tr>`; }).join('')}
      </tbody><tfoot>${[...totaux].map(([u, t]) => `<tr><th colspan="2">${texteHtml('commun.total')}${u ? ` (${echapper(u)})` : ''} <small>${echapper(pluriel('stock_btp.dotations.articles', t.n))}</small></th>
        <th class="nombre">${formatNombre(t.net, 2)}</th><th class="nombre">${formatNombre(t.sorti, 2)}</th><th class="nombre">${formatNombre(t.rendu, 2)}</th><th class="nombre">${formatNombre(t.rebut, 2)}</th><th></th></tr>`).join('')}</tfoot></table>`;
  }
  corps.querySelectorAll('[data-periode]').forEach((b) => b.addEventListener('click', () => {
    ecrirePreferences({ dotationsPeriode: b.dataset.periode });
    rendreDotationsSalarie(corps, { salarie, naviguer });
  }));
  corps.querySelectorAll('[data-url]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); naviguer(a.getAttribute('href'), e); }));
}
