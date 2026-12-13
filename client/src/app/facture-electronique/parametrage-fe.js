// Facturation électronique : écrans de paramétrage jusque-là réglés en SQL seulement (TODO § RFE). Trois tableaux dans
// l'onglet Paramètres de la page /facture-electronique : niveau et envoi des signaux de notification
// (facture_electronique_signal), code BT-3 émis par type de pièce de vente (type_document.tyd_fe_type_facture), nature
// biens / services par nature d'article (nature_element.nat_fe_nature). Chaque changement est enregistré aussitôt
// (GET /api/facture-electronique/parametrage, PUT …/signaux/{code}, …/types/{code}, …/natures/{id} : Btp/ParametrageFeBtp.cs) ;
// sans droit de paramétrage, lecture seule. Le drapeau « code service obligatoire » est sur la fiche du tiers (db/1.9).

import { texte, texteHtml, iconeHtml } from '@logibtp/socle/dictionnaire';
import { echapper, creerCombo } from '@logibtp/socle/ui';
import { NIVEAU_NOTIFICATION } from '@logibtp/socle';
import { TYPE_FACTURE } from '@logibtp/facture-electronique';
import { NATURE_FE } from '../codes.js';

const T = 'facture_electronique_btp.parametrage';

/** Options du combo des niveaux de notification. */
export function optionsNiveaux() {
  return Object.values(NIVEAU_NOTIFICATION).map((v) => ({ valeur: v, libelle: texte(`${T}.niveaux.${v}`) }));
}

/** Options du combo des codes BT-3 (vide : jamais émis). */
export function optionsTypesFacture() {
  return Object.values(TYPE_FACTURE).map((v) => ({ valeur: v, libelle: texte(`${T}.types_facture.${v}`) }));
}

/** Options du combo biens / services d'une nature d'article (vide : selon le type de ligne). */
export function optionsNaturesFe() {
  return [NATURE_FE.BIENS, NATURE_FE.SERVICES].map((v) => ({ valeur: v, libelle: texte(`${T}.natures.${v}`) }));
}

const entete = (cles) => `<thead><tr>${cles.map((c) => `<th>${texteHtml(`${T}.colonnes.${c}`)}</th>`).join('')}</tr></thead>`;

/** Squelette des trois tableaux (cellules des combos remplies ensuite). */
export function parametrageFeHtml(p, { peutModifier = false } = {}) {
  const inactif = peutModifier ? '' : ' disabled';
  const signaux = (p?.signaux ?? []).map((s) => `<tr data-signal="${echapper(s.code)}"><td>${echapper(s.libelle)}</td><td data-niveau></td>
    <td><input type="checkbox" data-actif aria-label="${texteHtml(`${T}.colonnes.actif`)}"${s.actif ? ' checked' : ''}${inactif}></td></tr>`).join('');
  const types = (p?.types ?? []).map((t) => `<tr data-type="${echapper(t.code)}"><td>${echapper(t.libelle)}</td><td data-bt3></td></tr>`).join('');
  const natures = (p?.natures ?? []).map((n) => `<tr data-nature="${n.id}"><td>${echapper(n.libelle)}${n.actif ? '' : ` <span class="aide">${texteHtml(`${T}.inactive`)}</span>`}</td><td data-nature-fe></td></tr>`).join('');
  const bloc = (titre, aide, cles, corps, attribut) => `<fieldset class="options-fe-btp" ${attribut}><legend>${iconeHtml('facture_electronique_btp_parametres')} ${texteHtml(`${T}.${titre}`)}</legend>
    <p class="aide">${texteHtml(`${T}.${aide}`)}</p><table class="tableau-compact">${entete(cles)}<tbody>${corps}</tbody></table></fieldset>`;
  return bloc('titre_signaux', 'aide_signaux', ['signal', 'niveau', 'actif'], signaux, 'data-bloc-signaux')
    + bloc('titre_types', 'aide_types', ['type', 'code_bt3'], types, 'data-bloc-types')
    + bloc('titre_natures', 'aide_natures', ['nature_article', 'nature_fe'], natures, 'data-bloc-natures');
}

/**
 * Paramétrage de la facturation électronique propre au BTP.
 * options : { api: { lire, signal, type, nature }, peutModifier, erreur, message }.
 */
export class ParametrageFeBtp {
  constructor(zone, options) {
    this.zone = zone;
    this.options = options;
    this.donnees = null;
  }

  async charger() {
    try {
      this.donnees = await this.options.api.lire();
    } catch (x) {
      this.options.erreur(x);
      this.donnees = null;
    }
    this.afficher();
  }

  /** Enregistre un changement ; en cas d'échec, l'écran est relu (valeur d'avant remise). */
  async #ecrire(action) {
    try {
      this.donnees = await action();
      this.options.message(texte(`${T}.enregistre`), 'succes');
    } catch (x) {
      this.options.erreur(x);
      await this.charger();
    }
  }

  afficher() {
    const { peutModifier } = this.options;
    this.zone.innerHTML = this.donnees ? parametrageFeHtml(this.donnees, { peutModifier }) : '';
    if (!this.donnees) return;
    const poser = (cellule, combo, ecrire) => {
      combo.disabled = !peutModifier;
      combo.addEventListener('change', () => ecrire(combo.valeurCombo));
      cellule.append(combo);
    };
    for (const s of this.donnees.signaux ?? []) {
      const ligne = this.zone.querySelector(`[data-signal="${CSS.escape(s.code)}"]`);
      const actif = ligne.querySelector('[data-actif]');
      const niveau = creerCombo({ options: optionsNiveaux(), valeur: s.niveau, vide: false, titre: texte(`${T}.colonnes.niveau`) });
      const ecrire = () => this.#ecrire(() => this.options.api.signal(s.code, niveau.valeurCombo, actif.checked));
      poser(ligne.querySelector('[data-niveau]'), niveau, ecrire);
      actif.addEventListener('change', ecrire);
    }
    for (const t of this.donnees.types ?? []) {
      const combo = creerCombo({ options: [{ valeur: '', libelle: texte(`${T}.non_emis`) }, ...optionsTypesFacture()], valeur: t.type_facture ?? '', vide: false, titre: texte(`${T}.colonnes.code_bt3`) });
      poser(this.zone.querySelector(`[data-type="${CSS.escape(t.code)}"] [data-bt3]`), combo, (v) => this.#ecrire(() => this.options.api.type(t.code, v)));
    }
    for (const n of this.donnees.natures ?? []) {
      const combo = creerCombo({ options: [{ valeur: '', libelle: texte(`${T}.selon_ligne`) }, ...optionsNaturesFe()], valeur: n.nature ?? '', vide: false, titre: texte(`${T}.colonnes.nature_fe`) });
      poser(this.zone.querySelector(`[data-nature="${n.id}"] [data-nature-fe]`), combo, (v) => this.#ecrire(() => this.options.api.nature(n.id, v)));
    }
  }
}
