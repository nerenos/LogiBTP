import { texte, texteHtml, icone, iconeHtml, couleurTheme } from '@logibtp/socle/dictionnaire';
import { PageBase } from '@logibtp/navigation';
import { echapper, creerCombo, confirmer } from '@logibtp/socle/ui';
import { api } from '../api.js';
import { TYPES_FICHE } from '../fiches/definitions.js';

// Référentiels communs (lot 2 des demandes du 25/10/2026) : listes de valeurs du cœur (types de matériel, activités,
// priorités et évaluations des projets ; deux niveaux pour les deux premières), modes de règlement, unités (décimales
// par défaut, synonymes), numérotation des documents (format, remise à zéro, reprise du dernier numéro) et codes des
// fiches (chrono du module Fiche : mêmes réglages, jeton {PARENT} du marché). Chaque section s'enregistre à part ;
// écriture : administrateur. Un élément retiré encore employé est désactivé.

const action = (attr, symbole, titre) => `<button type="button" class="bouton-icone" ${attr} title="${echapper(titre)}" aria-label="${echapper(titre)}">${iconeHtml(symbole)}</button>`;
const JETONS_NUMERO = () => texte('parametres_btp.referentiels.jetons_numero');
const JETONS_CODE = () => texte('parametres_btp.referentiels.jetons_code');

export class PageParametresReferentiels extends PageBase {
  icone = icone('parametres_btp_referentiels');
  #modifiees = new Set();

  get modifiee() { return this.#modifiees.size > 0; }

  async ouvrir() {
    const app = this.app;
    this.titre = texte('parametres_btp.referentiels.titre');
    this.admin = app.estAdmin();
    this.conteneur.innerHTML = `<div class="page-parametres"><div class="entete-page"><h1 class="page-titre">${iconeHtml('parametres_btp_referentiels')} ${texteHtml('parametres_btp.referentiels.titre')}</h1></div>
      <div data-listes></div>
      <div data-section="modes"></div><div data-section="unites"></div><div data-section="numeros"></div><div data-section="codes"></div></div>`;
    const listes = await api.listesValeurs.listes();
    const zone = this.conteneur.querySelector('[data-listes]');
    zone.innerHTML = listes.map((l) => `<div data-liste="${echapper(l.code)}"></div>`).join('');
    await Promise.all([
      ...listes.map((l) => this.#liste(zone.querySelector(`[data-liste="${l.code}"]`), l)),
      this.#modes(this.conteneur.querySelector('[data-section="modes"]')),
      this.#unites(this.conteneur.querySelector('[data-section="unites"]')),
      this.#numeros(this.conteneur.querySelector('[data-section="numeros"]')),
      this.#codes(this.conteneur.querySelector('[data-section="codes"]')),
    ]);
  }

  /** Marque une section modifiée (bouton Enregistrer actif, page modifiée). */
  #modifier(cle, zone, oui = true) {
    if (oui) this.#modifiees.add(cle); else this.#modifiees.delete(cle);
    const b = zone.querySelector('[data-enregistrer]');
    if (b) b.disabled = !oui;
  }

  #entete(titre, aide, ajouter) {
    return `<div class="titre-actions"><h2>${echapper(titre)}</h2>${this.admin ? `<span class="titre-actions-boutons">${action('data-ajouter', 'ajouter', ajouter)}
      <button type="button" class="principal" data-enregistrer disabled>${texteHtml('commun.enregistrer')}</button></span>` : ''}</div>${aide ? `<p class="aide">${aide}</p>` : ''}`;
  }

  /** Liste de valeurs du cœur : code, libellé, regroupement (listes à deux niveaux), couleur, ordre, actif. */
  async #liste(zone, def) {
    let valeurs = await api.listesValeurs.lire(def.code);
    const rendre = () => {
      const groupes = valeurs.filter((v) => !v.parent);
      zone.innerHTML = `${this.#entete(def.libelle, def.hierarchie ? texteHtml('parametres_btp.referentiels.listes.aide') : '', texte('parametres_btp.referentiels.listes.ajouter'))}
        <table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('commun.code')}</th><th>${texteHtml('commun.libelle')}</th>${def.hierarchie ? `<th>${texteHtml('parametres_btp.referentiels.colonnes.regroupement')}</th>` : ''}<th>${texteHtml('parametres_btp.referentiels.colonnes.couleur')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.ordre')}</th><th>${texteHtml('parametres_btp.documents.actif')}</th><th></th></tr></thead><tbody>
        ${valeurs.map((v, i) => `<tr data-i="${i}"${v.parent ? ' class="dans-groupe"' : ''}>
          <td><input data-c="code" value="${echapper(v.code)}" size="14" maxlength="30" ${this.admin ? '' : 'readonly'}></td>
          <td><input data-c="libelle" value="${echapper(v.libelle)}" size="28" maxlength="100" ${this.admin ? '' : 'readonly'}></td>
          ${def.hierarchie ? '<td data-parent></td>' : ''}
          <td><input type="color" data-c="couleur" value="${echapper(v.couleur ?? couleurTheme('--valeur-liste-defaut', '#64748b'))}" ${this.admin ? '' : 'disabled'}></td>
          <td><input data-c="ordre" value="${v.ordre}" size="4" inputmode="numeric" ${this.admin ? '' : 'readonly'}></td>
          <td><input type="checkbox" data-c="actif" ${v.actif ? 'checked' : ''} ${this.admin ? '' : 'disabled'}></td>
          <td class="cellule-boutons">${this.admin ? action('data-retirer', 'retirer', texte('parametres_btp.referentiels.listes.retirer')) : ''}</td></tr>`).join('')}</tbody></table>`;
      zone.querySelectorAll('tr[data-i]').forEach((tr) => {
        const v = valeurs[Number(tr.dataset.i)];
        const td = tr.querySelector('[data-parent]');
        if (td) {
          const combo = creerCombo({ options: groupes.filter((g) => g !== v).map((g) => ({ valeur: g.code, libelle: g.libelle, detail: g.code })), valeur: v.parent ?? '', vide: true });
          combo.disabled = !this.admin;
          combo.addEventListener('change', () => { v.parent = combo.valeurCombo || null; this.#modifier(def.code, zone); });
          td.append(combo);
        }
        tr.querySelectorAll('[data-c]').forEach((c) => c.addEventListener('change', () => {
          v[c.dataset.c] = c.type === 'checkbox' ? c.checked : c.dataset.c === 'ordre' ? Number(c.value) || 0 : c.value.trim();
          this.#modifier(def.code, zone);
        }));
        tr.querySelector('[data-retirer]')?.addEventListener('click', () => {
          valeurs = valeurs.filter((x) => x !== v).map((x) => (x.parent === v.code ? { ...x, parent: null } : x));
          rendre();
          this.#modifier(def.code, zone);
        });
      });
      zone.querySelector('[data-ajouter]')?.addEventListener('click', () => {
        valeurs.push({ code: '', libelle: '', parent: null, couleur: null, ordre: (valeurs.at(-1)?.ordre ?? 0) + 10, actif: true });
        rendre();
        this.#modifier(def.code, zone);
      });
      zone.querySelector('[data-enregistrer]')?.addEventListener('click', async () => {
        try {
          valeurs = await api.listesValeurs.enregistrer(def.code, valeurs.map((v) => ({ ...v, code: v.code.toUpperCase() })));
          this.#modifier(def.code, zone, false);
          this.app.message(texte('parametres_btp.referentiels.listes.enregistres', { liste: def.libelle }), 'succes');
          rendre();
        } catch (e) { this.app.erreur(e); }
      });
    };
    rendre();
  }

  /** Modes de règlement (module Document) : code, libellé, ordre, actif. */
  async #modes(zone) {
    let modes = await api.modesReglement();
    const rendre = () => {
      zone.innerHTML = `${this.#entete(texte('parametres_btp.referentiels.modes.titre'), texteHtml('parametres_btp.referentiels.modes.aide'), texte('parametres_btp.referentiels.modes.ajouter'))}
        <table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('commun.code')}</th><th>${texteHtml('commun.libelle')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.ordre')}</th><th>${texteHtml('parametres_btp.documents.actif')}</th><th></th></tr></thead><tbody>
        ${modes.map((m, i) => `<tr data-i="${i}"><td><input data-c="code" value="${echapper(m.code)}" size="14" maxlength="20" ${this.admin ? '' : 'readonly'}></td>
          <td><input data-c="libelle" value="${echapper(m.libelle)}" size="28" maxlength="80" ${this.admin ? '' : 'readonly'}></td>
          <td><input data-c="ordre" value="${m.ordre}" size="4" inputmode="numeric" ${this.admin ? '' : 'readonly'}></td>
          <td><input type="checkbox" data-c="actif" ${m.actif ? 'checked' : ''} ${this.admin ? '' : 'disabled'}></td>
          <td class="cellule-boutons">${this.admin ? action('data-retirer', 'retirer', texte('parametres_btp.referentiels.modes.retirer')) : ''}</td></tr>`).join('')}</tbody></table>`;
      lierTableau(zone, modes, () => this.#modifier('modes', zone), rendre, () => ({ code: '', libelle: '', ordre: modes.length + 1, actif: true }));
      zone.querySelector('[data-enregistrer]')?.addEventListener('click', async () => {
        try {
          modes = await api.enregistrerModesReglement(modes.map((m) => ({ ...m, code: m.code.toUpperCase() })));
          this.#modifier('modes', zone, false);
          this.app.message(texte('parametres_btp.referentiels.modes.enregistres'), 'succes');
          rendre();
        } catch (e) { this.app.erreur(e); }
      });
    };
    rendre();
  }

  /** Unités : code, libellé, décimales par défaut des quantités, synonymes (séparés par des virgules), ordre, actif. */
  async #unites(zone) {
    let unites = await api.unitesParametrage();
    const rendre = () => {
      zone.innerHTML = `${this.#entete(texte('parametres_btp.referentiels.unites.titre'), texteHtml('parametres_btp.referentiels.unites.aide'), texte('parametres_btp.referentiels.unites.ajouter'))}
        <table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('commun.code')}</th><th>${texteHtml('commun.libelle')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.decimales')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.synonymes')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.ordre')}</th><th>${texteHtml('parametres_btp.documents.actif')}</th><th></th></tr></thead><tbody>
        ${unites.map((u, i) => `<tr data-i="${i}"><td><input data-c="code" value="${echapper(u.code)}" size="6" maxlength="10" ${this.admin ? '' : 'readonly'}></td>
          <td><input data-c="libelle" value="${echapper(u.libelle)}" size="20" maxlength="50" ${this.admin ? '' : 'readonly'}></td>
          <td><input data-c="precision" value="${u.precision}" size="2" inputmode="numeric" ${this.admin ? '' : 'readonly'}></td>
          <td><input data-c="synonymes" value="${echapper((u.synonymes ?? []).join(', '))}" size="36" ${this.admin ? '' : 'readonly'}></td>
          <td><input data-c="ordre" value="${u.ordre}" size="4" inputmode="numeric" ${this.admin ? '' : 'readonly'}></td>
          <td><input type="checkbox" data-c="actif" ${u.actif ? 'checked' : ''} ${this.admin ? '' : 'disabled'}></td>
          <td class="cellule-boutons">${this.admin ? action('data-retirer', 'retirer', texte('parametres_btp.referentiels.unites.retirer')) : ''}</td></tr>`).join('')}</tbody></table>`;
      lierTableau(zone, unites, () => this.#modifier('unites', zone), rendre,
        () => ({ code: '', libelle: '', precision: 2, synonymes: [], ordre: (unites.at(-1)?.ordre ?? 0) + 1, actif: true }),
        { precision: (v) => Number(v) || 0, synonymes: (v) => v.split(',').map((s) => s.trim()).filter(Boolean) });
      zone.querySelector('[data-enregistrer]')?.addEventListener('click', async () => {
        try {
          unites = await api.enregistrerUnitesParametrage(unites);
          this.#modifier('unites', zone, false);
          this.app.message(texte('parametres_btp.referentiels.unites.enregistrees'), 'succes');
          rendre();
        } catch (e) { this.app.erreur(e); }
      });
    };
    rendre();
  }

  /**
   * Numérotation des documents (chronos) : par type, préfixe, format, remise à zéro (chaque exercice ou jamais) et
   * reprise du dernier numéro attribué de l'exercice en cours ; prochain numéro calculé par le serveur.
   */
  async #numeros(zone) {
    let types = await api.numerotations();
    const saisies = new Map();
    const rendre = () => {
      zone.innerHTML = `<div class="titre-actions"><h2>${texteHtml('parametres_btp.referentiels.numeros.titre')}</h2></div>
        <p class="aide">${texteHtml('parametres_btp.referentiels.numeros.aide', { jetons: JETONS_NUMERO() })}</p>
        <table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('parametres_btp.referentiels.colonnes.type')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.prefixe')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.format')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.raz_html')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.dernier_numero_html')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.prochain_numero_html')}</th><th></th></tr></thead><tbody>
        ${types.map((t) => `<tr data-code="${echapper(t.code)}"><td>${echapper(t.libelle)}<div><small>${echapper(t.code)}${t.continue ? ` · ${texteHtml('parametres_btp.referentiels.numeros.continue')}` : ''}</small></div></td>
          <td><input data-c="prefixe" value="${echapper(t.prefixe ?? '')}" size="5" maxlength="10" ${this.admin ? '' : 'readonly'}></td>
          <td><input data-c="format" value="${echapper(t.format ?? '')}" placeholder="{P}{AAAA}-{N:5}" size="14" maxlength="40" ${this.admin ? '' : 'readonly'}></td>
          <td data-raz></td>
          <td><input data-c="dernier" value="${t.dernier}" size="5" inputmode="numeric" ${this.admin ? '' : 'readonly'}></td>
          <td class="nombre">${echapper(t.prochain)}</td>
          <td class="cellule-boutons">${this.admin ? `<button type="button" data-appliquer disabled>${texteHtml('parametres_btp.referentiels.appliquer')}</button>` : ''}</td></tr>`).join('')}</tbody></table>`;
      zone.querySelectorAll('tr[data-code]').forEach((tr) => {
        const t = types.find((x) => x.code === tr.dataset.code);
        const s = { prefixe: t.prefixe, format: t.format, raz: t.raz, dernier: t.dernier };
        const changer = () => { saisies.set(t.code, s); tr.querySelector('[data-appliquer]').disabled = false; this.#modifier('numeros', zone); };
        const raz = creerCombo({ options: ['A', 'J'].map((valeur) => ({ valeur, libelle: texte(`parametres_btp.referentiels.raz.${valeur}`) })), valeur: t.raz, vide: false });
        raz.disabled = !this.admin;
        raz.addEventListener('change', () => { s.raz = raz.valeurCombo; changer(); });
        tr.querySelector('[data-raz]').append(raz);
        tr.querySelectorAll('[data-c]').forEach((c) => c.addEventListener('change', () => { s[c.dataset.c] = c.dataset.c === 'dernier' ? Number(c.value) || 0 : c.value.trim() || null; changer(); }));
        tr.querySelector('[data-appliquer]')?.addEventListener('click', async () => {
          if (s.dernier !== t.dernier && !(await confirmer(texte('parametres_btp.referentiels.numeros.reprendre', { type: t.libelle, numero: s.dernier })))) return;
          try {
            types = await api.enregistrerNumerotation(t.code, s);
            saisies.delete(t.code);
            if (!saisies.size) this.#modifier('numeros', zone, false);
            this.app.message(texte('parametres_btp.referentiels.numeros.enregistree', { type: t.libelle }), 'succes');
            rendre();
          } catch (e) { this.app.erreur(e); }
        });
      });
    };
    rendre();
  }

  /**
   * Codes des fiches (chrono du module Fiche) : par type (et par variante : sens d'un marché), préfixe, format, remise
   * à zéro et reprise du dernier rang de l'exercice en cours ; le code prévisionnel s'affiche à la création d'une fiche.
   * Rang tiré du parent (marché : plus grand rang des marchés du chantier) : pas de compteur ; compteur par portée
   * (élément : par bibliothèque) : reprise du compteur commun seulement.
   */
  async #codes(zone) {
    const fournisseur = (await this.app.services()).fiche;
    const types = Object.keys(TYPES_FICHE).filter((t) => TYPES_FICHE[t].definition.chrono);
    let lignes = (await Promise.all(types.map((t) => fournisseur.chronos(t).catch(() => [])))).flat();
    const saisies = new Map();
    const cle = (l) => `${l.type}|${l.variante}`;
    const rendre = () => {
      zone.innerHTML = `<div class="titre-actions"><h2>${texteHtml('parametres_btp.referentiels.codes.titre')}</h2></div>
        <p class="aide">${texteHtml('parametres_btp.referentiels.codes.aide', { jetons: JETONS_CODE() })}</p>
        <table class="tableau-compact largeur-contenu"><thead><tr><th>${texteHtml('parametres_btp.referentiels.colonnes.fiche')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.prefixe')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.format')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.raz_html')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.dernier_rang_html')}</th><th>${texteHtml('parametres_btp.referentiels.colonnes.prochain_code_html')}</th><th></th></tr></thead><tbody>
        ${lignes.map((l) => `<tr data-cle="${echapper(cle(l))}"><td>${echapper(l.libelle)}${l.libelle_variante ? ` · ${echapper(l.libelle_variante)}` : ''}<div><small>${echapper(l.type)}${l.portee ? ` · ${texteHtml('parametres_btp.referentiels.codes.portee')}` : ''}${l.parent ? ` · ${texteHtml('parametres_btp.referentiels.codes.parent')}` : ''}</small></div></td>
          <td><input data-c="prefixe" value="${echapper(l.prefixe ?? '')}" size="5" maxlength="10" ${this.admin ? '' : 'readonly'}></td>
          <td><input data-c="format" value="${echapper(l.format ?? '')}" size="16" maxlength="40" ${this.admin ? '' : 'readonly'}></td>
          <td data-raz></td>
          <td><input data-c="dernier" value="${l.parent ? '' : l.dernier}" size="5" inputmode="numeric" ${this.admin && !l.parent ? '' : 'readonly'}></td>
          <td>${echapper(l.prochain)}</td>
          <td class="cellule-boutons">${this.admin ? `<button type="button" data-appliquer disabled>${texteHtml('parametres_btp.referentiels.appliquer')}</button>` : ''}</td></tr>`).join('')}</tbody></table>`;
      zone.querySelectorAll('tr[data-cle]').forEach((tr) => {
        const l = lignes.find((x) => cle(x) === tr.dataset.cle);
        const s = { variante: l.variante, prefixe: l.prefixe, format: l.format, raz: l.raz, dernier: l.parent ? null : l.dernier };
        const changer = () => { saisies.set(cle(l), s); tr.querySelector('[data-appliquer]').disabled = false; this.#modifier('codes', zone); };
        const raz = creerCombo({ options: ['A', 'J'].map((valeur) => ({ valeur, libelle: texte(`parametres_btp.referentiels.raz.${valeur}`) })), valeur: l.raz, vide: false });
        raz.disabled = !this.admin;
        raz.addEventListener('change', () => { s.raz = raz.valeurCombo; changer(); });
        tr.querySelector('[data-raz]').append(raz);
        tr.querySelectorAll('[data-c]').forEach((c) => c.addEventListener('change', () => { s[c.dataset.c] = c.dataset.c === 'dernier' ? Number(c.value) || 0 : c.value.trim() || null; changer(); }));
        tr.querySelector('[data-appliquer]')?.addEventListener('click', async () => {
          if (!l.parent && s.dernier !== l.dernier && !(await confirmer(texte('parametres_btp.referentiels.codes.reprendre', { fiche: l.libelle, rang: s.dernier })))) return;
          try {
            const r = await fournisseur.enregistrerChrono(l.type, s);
            lignes = [...lignes.filter((x) => x.type !== l.type), ...r].sort((a, b) => types.indexOf(a.type) - types.indexOf(b.type));
            saisies.delete(cle(l));
            if (!saisies.size) this.#modifier('codes', zone, false);
            this.app.message(texte('parametres_btp.referentiels.codes.enregistres', { fiche: l.libelle }), 'succes');
            rendre();
          } catch (e) { this.app.erreur(e); }
        });
      });
    };
    rendre();
  }
}

/**
 * Saisie d'un tableau de lignes { champ: valeur } (attributs data-i et data-c) : changement, retrait, ajout.
 * `convertir` : conversion d'un champ saisi (sinon texte, ordre en nombre, case à cocher en booléen).
 */
function lierTableau(zone, lignes, modifier, rendre, nouvelle, convertir = {}) {
  zone.querySelectorAll('tr[data-i]').forEach((tr) => {
    const l = lignes[Number(tr.dataset.i)];
    tr.querySelectorAll('[data-c]').forEach((c) => c.addEventListener('change', () => {
      const k = c.dataset.c;
      l[k] = c.type === 'checkbox' ? c.checked : convertir[k] ? convertir[k](c.value) : k === 'ordre' ? Number(c.value) || 0 : c.value.trim();
      modifier();
    }));
    tr.querySelector('[data-retirer]')?.addEventListener('click', () => { lignes.splice(lignes.indexOf(l), 1); rendre(); modifier(); });
  });
  zone.querySelector('[data-ajouter]')?.addEventListener('click', () => { lignes.push(nouvelle()); rendre(); modifier(); });
}
