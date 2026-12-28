import { texteBrut } from '@logibtp/socle';
import { texte, texteHtml, existe, iconeHtml, couleurTheme } from '@logibtp/socle/dictionnaire';
import { CFG_LIGNES as C, ordreAffichage, echapper, formatNombre, formatLibre, lireNombre, creerCombo, editerLibelle, htmlSur, confirmer, formatJour } from '@logibtp/socle/ui';
import { TL, TYPE_ZONE_ENTETE, erreursSaisieZones, estChiffree, estPied, estTranche, calculerEcheances, lignesCondition, montantRetenue, MODES_REGLEMENT, regle, estFamilleAchat } from '../src/index.js';
import { LIBELLES_BASE_PIED, LIBELLES_TYPE_PRIX } from './editeur-document.js';
import { creerEditeurStyle } from './style-ligne.js';
import { CLASSE_STYLE_LIGNE, fusionnerStylesParDefaut } from '../src/index.js';

const lireEtiquettes = (v) => {
  const x = typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return []; } })() : v;
  return Array.isArray(x) ? x : [];
};

const lireStyle = (v) => {
  const x = typeof v === 'string' ? (() => { try { return JSON.parse(v); } catch { return null; } })() : v;
  return x && typeof x === 'object' && !Array.isArray(x) ? x : {};
};

// Panneaux autour de la grille : entête, détail de la ligne, totaux, messages, écarts.
// Chaque champ modifié forme une étape d'annulation ; un panneau ne se redessine pas pendant une saisie.

export const opt = (valeur, libelle, courant) => `<option value="${echapper(valeur)}" ${String(valeur) === String(courant ?? '') ? 'selected' : ''}>${echapper(libelle)}</option>`;
const STYLES_NUM = [['1', '1, 2, 3'], ['A', 'A, B, C'], ['a', 'a, b, c']];

export function lier(zone, selecteur, appliquer) {
  zone.querySelectorAll(selecteur).forEach((el) => {
    el.addEventListener('change', () => {
      const v = el.type === 'checkbox' ? el.checked : el.value;
      appliquer(el.dataset.champ, v, el);
    });
  });
}

export function valeurChamp(el, v) {
  if (el.type === 'checkbox') return v;
  if (el.dataset.nombre !== undefined) return lireNombre(v) ?? null;
  if (el.dataset.entier !== undefined) return v === '' ? null : Number(v);
  return v === '' ? null : v;
}

/** Générateurs de champs de formulaire liés à un objet (data-champ). */
export function champsFormulaire(objet) {
  return {
    sel: (champ, libelle, options, entier = false) =>
      `<label>${libelle}<select data-champ="${champ}" ${entier ? 'data-entier' : ''}>${options.map(([v, t]) => opt(v, t, objet[champ])).join('')}</select></label>`,
    txt: (champ, libelle, nombre = false) =>
      `<label>${libelle}<input data-champ="${champ}" ${nombre ? 'data-nombre' : ''} value="${echapper(nombre ? formatLibre(objet[champ]) : objet[champ] ?? '')}"></label>`,
    coche: (champ, libelle) => `<label class="coche"><input type="checkbox" data-champ="${champ}" ${objet[champ] ? 'checked' : ''}> ${libelle}</label>`,
    zone: (champ, libelle) => `<label class="large">${libelle}<textarea data-champ="${champ}" rows="3">${echapper(objet[champ] ?? '')}</textarea></label>`,
  };
}

/** Champs du détail portant un prix ou un montant (option montantsMasques de l'éditeur). */
const CHAMPS_MONTANTS = /data-champ="lig_(pv|precision_pv|pied_valeur|mode_calcul_ouvrage)/;

/**
 * Panneaux du document (classe mère). Points de spécialisation : champsEntete, sectionsEntete / lierEntete,
 * champsDetail, calculDetail, aideLigneAbsente, lignesTotaux.
 */
export class PanneauxDocument {
  constructor(editeur) {
    this.editeur = editeur;
  }

  get regles() { return this.editeur.regles; }

  // ------------------------------------------------------------------ entête

  /**
   * Taux de TVA par défaut du document (nouvelles lignes de prix hors d'un titre à taux ; vide : taux par défaut du
   * paramétrage) et action qui l'impose à tous les titres et à toutes les lignes de prix.
   */
  champTauxDocument(d) {
    const ed = this.editeur;
    const taux = ed.definition.taux_tva ?? [];
    const defaut = taux.find((t) => t.ttv_defaut) ?? taux[0];
    // Toujours proposée (le panneau ne se redessine pas tant que le champ a le focus) : taux saisi, sinon celui du paramétrage.
    const appliquer = !ed.fige && !ed.estAvancement && defaut;
    return `<label title="${texteHtml('document.panneaux.tva_defaut_aide')}">${texteHtml('document.panneaux.tva_defaut')}
      <select data-champ="ent_tva_id" data-entier>${opt('', defaut ? texte('document.panneaux.tva_parametrage', { code: defaut.ttv_code }) : '—', d.ent_tva_id)}${taux.map((t) => opt(t.ttv_id, t.ttv_code, d.ent_tva_id)).join('')}</select></label>
      ${appliquer ? `<button type="button" data-action="appliquer-tva-document" title="${texteHtml('document.panneaux.tva_appliquer_aide')}">${texteHtml('document.panneaux.tva_appliquer')}</button>` : ''}`;
  }

  /** Taux effectif du document : saisi, sinon taux par défaut du paramétrage, sinon le premier. */
  tauxDocument(d) {
    const taux = this.editeur.definition.taux_tva ?? [];
    return taux.some((t) => t.ttv_id === d.ent_tva_id) ? d.ent_tva_id : (taux.find((t) => t.ttv_defaut) ?? taux[0])?.ttv_id ?? null;
  }

  /** Champs propres à la spécialisation, ajoutés après les champs génériques (data-champ sur le document). */
  champsEntete(_d) { return []; }

  /** Champ du tiers de l'entête (identifiant) ; une spécialisation peut le saisir ailleurs (annuaire du document). */
  champTiers(d) { return `<label>${texteHtml('document.panneaux.tiers')} <input data-champ="ent_tiers_id" data-entier value="${echapper(d.ent_tiers_id ?? '')}"></label>`; }

  /** Sections HTML ajoutées sous le formulaire d'entête. */
  sectionsEntete() { return ''; }

  /** Branchement des sections ajoutées. */
  lierEntete(_zone) {}

  rendreEntete(zone) {
    if (zone.contains(document.activeElement) || this.#pointeurDans(zone)) return;
    const editeur = this.editeur;
    const d = editeur.saisie.document;
    const def = editeur.definition;
    const props = def.proprietes.filter((p) => p.prd_niveau === 'E');
    const valeurs = d.ent_proprietes ?? {};
    const statut = def.statuts?.find((s) => s.std_id === d.ent_std_id);
    zone.innerHTML = `
      <div class="entete-titre">
        <strong>${echapper(def.type.tyd_libelle)}</strong>
        <span class="numero">${echapper(d.ent_numero ?? texte('document.panneaux.non_numerote'))}${d.ent_indice ? ` · ${texteHtml('document.panneaux.indice', { indice: d.ent_indice })}` : ''}</span>
        <span class="statut"><span class="statut-piece" data-teinte="${echapper(statut?.teinte ?? 'neutre')}">${echapper(statut?.std_libelle ?? '')}</span> · v${d.ent_version ?? 1}</span>
      </div>
      <div class="formulaire">
        <label class="large">${texteHtml('document.panneaux.objet')} <input data-champ="ent_objet" value="${echapper(d.ent_objet ?? '')}"></label>
        <label>${texteHtml('document.panneaux.date')} <input type="date" data-champ="ent_date" value="${echapper(d.ent_date ?? '')}"></label>
        ${this.champTiers(d)}
        <label>${texteHtml('document.panneaux.notre_reference')} <input data-champ="ent_notre_reference" maxlength="50" value="${echapper(d.ent_notre_reference ?? '')}"></label>
        <label>${texteHtml('document.panneaux.reference_externe')} <input data-champ="ent_reference_externe" maxlength="100" title="${texteHtml('document.panneaux.reference_externe_aide')}" value="${echapper(d.ent_reference_externe ?? '')}"></label>
        ${def.type?.tyd_consultation ? `<label title="${texteHtml('document.panneaux.consultation_aide')}">${texteHtml('document.panneaux.consultation')} <input data-champ="ent_consultation" maxlength="30" size="12" value="${echapper(d.ent_consultation ?? '')}"></label>` : ''}
        ${estFamilleAchat(def.type?.tyd_famille) ? `<label title="${texteHtml('document.panneaux.date_externe_aide')}">${texteHtml('document.panneaux.date_externe')} <input type="date" data-champ="ent_date_externe" value="${echapper(d.ent_date_externe ?? '')}"></label>` : ''}
        ${this.champsEntete(d).join('')}
        ${props.map((p) => {
          const v = valeurs[p.prd_code] ?? '';
          const libelle = `${echapper(p.prd_libelle)}${p.prd_obligatoire ? ' *' : ''}`;
          if (p.prd_type_donnee === 'liste') {
            const options = (p.prd_options ?? []).map((o) => (typeof o === 'string' ? { code: o, libelle: o } : o));
            return `<label>${libelle}<select data-prop="${p.prd_code}">${opt('', '—', v)}${options.map((o) => opt(o.code, o.libelle, v)).join('')}</select></label>`;
          }
          if (p.prd_type_donnee === 'booleen') return `<label>${libelle}<input type="checkbox" data-prop="${p.prd_code}" ${v ? 'checked' : ''}></label>`;
          const type = { entier: 'number', decimal: 'text', date: 'date' }[p.prd_type_donnee] ?? 'text';
          return `<label>${libelle}<input type="${type}" data-prop="${p.prd_code}" data-type="${p.prd_type_donnee}" value="${echapper(v)}"></label>`;
        }).join('')}
      </div>
      ${this.sectionZones()}
      ${this.sectionsEntete()}
      ${this.sectionTextes()}`;

    const m = editeur.magasin;
    this.lierTextes(zone);
    lier(zone.querySelector('.formulaire'), '[data-champ]', (champ, v, el) => m.modifier((b) => { b.document[champ] = valeurChamp(el, v); }, texte('document.etapes.entete')));
    zone.querySelectorAll('[data-prop]').forEach((el) => el.addEventListener('change', () => {
      let v = el.type === 'checkbox' ? el.checked : el.value;
      if (el.dataset.type === 'entier') v = v === '' ? null : Number(v);
      if (el.dataset.type === 'decimal') v = v === '' ? null : Number(lireNombre(v));
      m.modifier((b) => { b.document.ent_proprietes = { ...(b.document.ent_proprietes ?? {}), [el.dataset.prop]: v === '' ? null : v }; }, texte('document.etapes.propriete'));
    }));
    this.lierZones(zone);
    this.lierEntete(zone);
    // Lecture seule (pièce figée ou tenue par un autre) : champs de l'entête non modifiables (B1225B, M14 et G15).
    if (editeur.fige || m?.lectureSeule) {
      zone.querySelectorAll('.formulaire input, .formulaire textarea, .formulaire select').forEach((el) => {
        if (el.type === 'checkbox' || el.tagName === 'SELECT') el.disabled = true;
        else el.readOnly = true;
      });
    }
  }

  /**
   * Clic en cours dans l'entête : le champ quitté envoie sa modification au `blur`, quand le focus n'est encore nulle
   * part ; redessiner l'entête à ce moment remplacerait le champ cliqué et perdrait la frappe suivante (B1225B, M9). Le
   * rendu attend la fin du clic, puis ne se fait que si le focus n'est pas resté dans l'entête.
   */
  #pointeurDans(zone) {
    if (!zone.dataset.suiviPointeur) {
      zone.dataset.suiviPointeur = '1';
      zone.addEventListener('pointerdown', () => {
        this.pointeurEntete = true;
        const fin = () => {
          this.pointeurEntete = false;
          if (!this.enteteEnAttente) return;
          this.enteteEnAttente = false;
          setTimeout(() => this.rendreEntete(zone));
        };
        document.addEventListener('pointerup', fin, { capture: true, once: true });
        document.addEventListener('pointercancel', fin, { capture: true, once: true });
      });
    }
    if (!this.pointeurEntete) return false;
    this.enteteEnAttente = true;
    return true;
  }

  // ------------------------------------------------------------------ zones supplémentaires d'entête

  /**
   * Zones supplémentaires d'entête du type (définition : `zones`, colonnes x_ du document), un groupe de l'onglet Entête
   * par groupe paramétré (sans groupe : titre par défaut). Valeurs dans `saisie.zones` ; consultation seule si le document
   * est figé. Les zones obligatoires vides sont signalées (le serveur les refuse à la validation).
   */
  sectionZones() {
    const ed = this.editeur;
    const zones = ed.definition.zones ?? [];
    if (zones.length === 0) return '';
    const valeurs = ed.saisie.zones ?? {};
    const manquantes = new Set(erreursSaisieZones(zones, ed.definition.type?.tyd_famille, ed.definition.type?.tyd_code, valeurs, true).map((e) => e.champ));
    const lecture = ed.fige || !!ed.magasin?.lectureSeule;
    const groupes = new Map();
    for (const z of zones) {
      const g = z.groupe ?? '';
      if (!groupes.has(g)) groupes.set(g, []);
      groupes.get(g).push(z);
    }
    const champ = (z) => {
      const v = valeurs[z.colonne];
      const libelle = `${echapper(z.libelle)}${z.obligatoire && z.type !== TYPE_ZONE_ENTETE.CASE_A_COCHER ? ' *' : ''}`;
      const classe = manquantes.has(z.colonne) ? ' class="invalide"' : '';
      const base = `data-zone="${echapper(z.colonne)}" data-type="${z.type}" ${lecture ? 'disabled' : ''}`;
      switch (z.type) {
        case TYPE_ZONE_ENTETE.CASE_A_COCHER: return `<label class="coche">${libelle} <input type="checkbox" ${base} ${v ? 'checked' : ''}></label>`;
        case TYPE_ZONE_ENTETE.DATE: return `<label>${libelle} <input type="date" ${base}${classe} value="${echapper(v ?? '')}"></label>`;
        case TYPE_ZONE_ENTETE.LISTE: return `<label>${libelle} <span data-zone-liste="${echapper(z.colonne)}"></span></label>`;
        case TYPE_ZONE_ENTETE.NOMBRE:
        case TYPE_ZONE_ENTETE.MONTANT: return `<label>${libelle} <input ${base}${classe} value="${echapper(v === null || v === undefined ? '' : formatLibre(v))}"></label>`;
        default: return `<label>${libelle} <input ${base}${classe} value="${echapper(v ?? '')}"></label>`;
      }
    };
    return [...groupes].map(([groupe, liste]) => `<fieldset class="zones-entete"><legend>${groupe ? echapper(groupe) : texteHtml('document.zones.groupe_defaut')}</legend>
      <div class="formulaire">${liste.map(champ).join('')}</div></fieldset>`).join('');
  }

  /** Branche les champs des zones : chaque valeur modifiée forme une étape d'annulation. */
  lierZones(zone) {
    const ed = this.editeur;
    const m = ed.magasin;
    const changer = (colonne, valeur) => m.modifier((b) => { b.zones = { ...(b.zones ?? {}), [colonne]: valeur }; }, texte('document.etapes.zone_entete'));
    const lecture = ed.fige || !!m?.lectureSeule;
    zone.querySelectorAll('[data-zone]').forEach((el) => el.addEventListener('change', () => {
      const colonne = el.dataset.zone;
      let v;
      if (el.type === 'checkbox') v = el.checked;
      else if (el.dataset.type === TYPE_ZONE_ENTETE.NOMBRE || el.dataset.type === TYPE_ZONE_ENTETE.MONTANT) { const n = lireNombre(el.value); v = n === null ? null : n === undefined ? el.value : Number(n); }
      else v = el.value.trim() === '' ? null : el.value;
      changer(colonne, v);
    }));
    for (const place of zone.querySelectorAll('[data-zone-liste]')) {
      const z = (ed.definition.zones ?? []).find((x) => x.colonne === place.dataset.zoneListe);
      if (!z) continue;
      const combo = creerCombo({ options: (z.valeurs ?? []).map((o) => ({ valeur: o.valeur, libelle: o.libelle ?? o.valeur })), valeur: ed.saisie.zones?.[z.colonne] ?? '', vide: true });
      combo.readOnly = lecture;
      combo.addEventListener('change', () => changer(z.colonne, combo.valeurCombo || null));
      place.replaceWith(combo);
    }
  }

  // ------------------------------------------------------------------ options (D8)

  /** Champs d'options propres à la spécialisation (data-champ sur le document), après les options génériques. */
  champsOptions(_d) { return []; }

  /** Sections HTML ajoutées sous les options, et leur branchement. */
  sectionsOptions() { return ''; }

  lierOptions(_zone) {}

  /**
   * Onglet Options : réglages du document consultés rarement (modèle de saisie, validité, TVA par défaut, décimales,
   * numérotation, options de la spécialisation, étiquettes du document) ; l'entête garde l'identité, les rattachements
   * et, en bas juste avant les totaux, les textes de l'édition.
   */
  rendreOptions(zone) {
    if (!zone || zone.contains(document.activeElement)) return;
    const editeur = this.editeur;
    const d = editeur.saisie.document;
    const def = editeur.definition;
    const fmt = typeof d.ent_num_format === 'string' ? JSON.parse(d.ent_num_format) : d.ent_num_format ?? { separateur: '.', niveaux: [{ style: '1' }] };
    const niveaux = [0, 1, 2].map((i) => fmt.niveaux?.[i]?.style ?? '');
    zone.innerHTML = `
      <fieldset class="options-document"><legend>${texteHtml('document.panneaux.options')}</legend>
      <div class="formulaire">
        ${def.modeles?.length ? `<label title="${texteHtml('document.panneaux.modele_aide')}">${texteHtml('document.panneaux.modele')} <select data-champ="ent_modele">${opt('', '—', d.ent_modele)}${def.modeles.map((x) => opt(x.code, x.libelle, d.ent_modele)).join('')}</select></label>` : ''}
        <label title="${texteHtml('document.panneaux.validite_aide')}">${texteHtml('document.panneaux.validite')}
          <input data-champ="ent_validite_jours" data-entier type="number" min="1" max="3650" value="${d.ent_validite_jours ?? ''}"></label>
        ${d.ent_date_validite ? `<label>${texteHtml('document.panneaux.valable_jusqu')} <input type="date" value="${echapper(d.ent_date_validite)}" disabled></label>` : ''}
        ${this.champTauxDocument(d)}
        <label>${texteHtml('document.panneaux.decimales_montants')} <input data-champ="ent_precision_montant" data-entier type="number" min="0" max="6" value="${d.ent_precision_montant ?? 2}"></label>
        <fieldset class="numerotation"><legend>${texteHtml('document.panneaux.numerotation')}</legend>
          ${niveaux.map((s, i) => `<select data-niveau="${i}">${i > 0 ? opt('', '—', s) : ''}${STYLES_NUM.map(([v, l]) => opt(v, l, s)).join('')}</select>`).join('')}
          <input data-separateur maxlength="2" value="${echapper(fmt.separateur ?? '.')}" title="${texteHtml('document.panneaux.separateur')}">
        </fieldset>
        ${this.champsOptions(d).join('')}
      </div></fieldset>
      ${this.sectionEtiquettes(d)}
      <fieldset class="styles-document"><legend>${texteHtml('document.styles.document_titre')}</legend>
        <p class="aide">${texteHtml('document.styles.document_aide')}</p><div data-styles-document></div>
        ${this.fournisseurStylesDefaut() ? `<button type="button" data-styles-defaut title="${texteHtml('document.styles.defaut_aide')}">${texteHtml('document.styles.defaut')}</button>` : ''}</fieldset>
      ${this.sectionsOptions()}`;
    const m = editeur.magasin;
    this.lierStylesDocument(zone.querySelector('[data-styles-document]'));
    zone.querySelector('[data-styles-defaut]')?.addEventListener('click', (e) => { e.currentTarget.blur(); this.enregistrerStylesDefaut(); });
    this.lierEtiquettes(zone);
    lier(zone.querySelector('.formulaire'), '[data-champ]', (champ, v, el) => m.modifier((b) => { b.document[champ] = valeurChamp(el, v); }, texte('document.etapes.entete')));
    const majFormat = () => {
      const styles = [...zone.querySelectorAll('[data-niveau]')].map((x) => x.value).filter(Boolean);
      const separateur = zone.querySelector('[data-separateur]').value || '.';
      m.modifier((b) => { b.document.ent_num_format = { separateur, niveaux: styles.map((style) => ({ style })) }; }, texte('document.etapes.numerotation'));
    };
    zone.querySelectorAll('[data-niveau], [data-separateur]').forEach((el) => el.addEventListener('change', majFormat));
    zone.querySelector('[data-action="appliquer-tva-document"]')?.addEventListener('click', async (e) => {
      e.currentTarget.blur();
      const id = this.tauxDocument(editeur.saisie.document);
      if (!id) return;
      const ok = await confirmer(texte('document.panneaux.tva_confirmer', { taux: editeur.libelleTaux(id) }),
        { titre: texte('document.etapes.tva_document'), ok: texte('document.panneaux.appliquer') });
      if (ok) m.modifier((b) => this.regles.appliquerTauxDocument(b, id), texte('document.etapes.tva_document'));
    });
    this.lierOptions(zone);
  }

  // ------------------------------------------------------------------ textes de l'édition

  /**
   * Textes d'introduction (avant les lignes) et de conclusion (après le pied et les récapitulatifs) : HTML à variables,
   * repris du modèle du type à la création ; aperçu du texte calculé (figé à la validation).
   */
  sectionTextes() {
    const ed = this.editeur;
    const d = ed.saisie.document;
    const calcule = ed.resultat?.document ?? {};
    const bloc = (cle, titre, aide) => {
      const html = d[`ent_texte_${cle}_html`];
      const apercu = calcule[`ent_texte_${cle}`] ?? html;
      return `<div class="texte-document" data-texte="${cle}">
        <div class="texte-document-titre"><strong>${titre}</strong> <span class="aide">${aide}</span>
          <button type="button" data-texte-editer="${cle}">${ed.fige ? texteHtml('document.panneaux.consulter') : `${iconeHtml('document_modifier')} ${texteHtml('commun.modifier')}`}</button>
          ${!ed.fige && ed.definition.type?.[`tyd_texte_${cle}_html`] ? `<button type="button" data-texte-modele="${cle}" title="${texteHtml('document.panneaux.texte_modele_aide')}">${iconeHtml('document_modele')} ${texteHtml('document.panneaux.modele')}</button>` : ''}
          ${!ed.fige && this.peutChoisirTexte() ? `<button type="button" data-texte-choisir="${cle}" title="${texteHtml('document.panneaux.texte_choisir_aide')}">${iconeHtml('document_textes')} ${texteHtml('document.panneaux.texte')}</button>` : ''}</div>
        <div class="texte-document-apercu">${apercu ? htmlSur(apercu) : `<span class="aide">${texteHtml('document.panneaux.aucun_texte')}</span>`}</div></div>`;
    };
    return `<fieldset class="textes-document"><legend>${texteHtml('document.panneaux.textes')}</legend>
      ${bloc('intro', texteHtml('document.panneaux.introduction'), texteHtml('document.panneaux.introduction_aide'))}
      ${bloc('fin', texteHtml('document.panneaux.conclusion'), texteHtml('document.panneaux.conclusion_aide'))}</fieldset>`;
  }

  /** Point d'accroche : textes réutilisables proposés dans les textes de l'édition (aucun par défaut). */
  peutChoisirTexte() { return false; }

  /** Point d'accroche : HTML du texte choisi (null : abandon). */
  async choisirTexte() { return null; }

  lierTextes(zone) {
    const ed = this.editeur;
    const titres = { intro: texte('document.panneaux.texte_intro'), fin: texte('document.panneaux.texte_fin') };
    zone.querySelectorAll('[data-texte-editer]').forEach((b) => b.addEventListener('click', async () => {
      const cle = b.dataset.texteEditer;
      const champ = `ent_texte_${cle}_html`;
      if (ed.fige) {
        await editerLibelle({ html: ed.resultat?.document?.[`ent_texte_${cle}`] ?? ed.saisie.document[champ] ?? '', titre: texte('document.panneaux.lecture_seule', { titre: titres[cle] }), lecture: true });
        return;
      }
      const v = await editerLibelle({ html: ed.saisie.document[champ] ?? '', titre: titres[cle], variables: ed.variablesTexte() });
      // Le panneau ne se redessine pas tant qu'il a le focus (saisie) : le bouton le rend avant la modification.
      b.blur();
      if (v !== undefined) ed.magasin.modifier((d) => { d.document[champ] = v || null; }, titres[cle]);
    }));
    zone.querySelectorAll('[data-texte-choisir]').forEach((b) => b.addEventListener('click', async () => {
      const cle = b.dataset.texteChoisir;
      b.blur();
      const html = await this.choisirTexte();
      if (!html) return;
      const champ = `ent_texte_${cle}_html`;
      ed.magasin.modifier((d) => { d.document[champ] = d.document[champ] ? `${d.document[champ]}${html}` : html; }, titres[cle]);
    }));
    zone.querySelectorAll('[data-texte-modele]').forEach((b) => b.addEventListener('click', () => {
      const cle = b.dataset.texteModele;
      b.blur();
      ed.magasin.modifier((d) => { d.document[`ent_texte_${cle}_html`] = ed.definition.type[`tyd_texte_${cle}_html`]; }, texte('document.etapes.texte_modele'));
    }));
  }

  // ------------------------------------------------------------------ règlement et échéancier

  /**
   * Section Règlement : condition de paiement, mode de règlement et, avec `apercu`, l'échéancier (aperçu ou enregistré).
   * Rendue par l'hôte où il la veut (onglet Règlements de la page document : `rendreReglement`), plus dans l'entête.
   */
  sectionReglement({ apercu = true } = {}) {
    if (!this.editeur.definition.conditions_paiement?.length) return '';
    return `<fieldset class="reglement-document"><legend>${texteHtml('document.panneaux.reglement')}</legend>
      <div class="formulaire">
        <label title="${texteHtml('document.panneaux.condition_aide')}">${texteHtml('document.panneaux.condition')} <span data-condition-paiement></span></label>
        <label title="${texteHtml('document.panneaux.mode_aide')}">${texteHtml('document.panneaux.mode')} <span data-mode-reglement></span></label>
      </div>
      ${apercu ? '<div data-echeancier></div>' : ''}</fieldset>`;
  }

  /** Section Règlement rendue et branchée dans une zone (onglet Règlements). */
  rendreReglement(zone, options = {}) {
    if (!zone) return;
    zone.innerHTML = this.sectionReglement(options);
    zone.hidden = !zone.innerHTML;
    this.lierReglement(zone);
  }

  /**
   * Condition et mode effectifs : ceux du document, sinon du tiers (reglement_tiers, chargé avec le document), sinon
   * la condition par défaut du type (ventes ou achats). { condition, origine, mode }.
   */
  reglementEffectif() {
    const s = this.editeur.saisie;
    const d = s.document;
    const conditions = this.editeur.definition.conditions_paiement ?? [];
    // Tiers choisi ou changé depuis le chargement : sa condition, lue par la page (`chargerReglementTiers` de l'éditeur).
    const tiers = this.editeur.reglementTiers?.() ?? s.reglement_tiers ?? null;
    const connue = (c) => conditions.find((x) => x.code === c);
    let condition = connue(d.ent_cpa_code);
    let origine = 'document';
    if (!condition && tiers?.condition && connue(tiers.condition)) { condition = connue(tiers.condition); origine = 'tiers'; }
    if (!condition) { condition = connue(this.editeur.definition.condition_defaut); origine = 'defaut'; }
    return { condition: condition ?? null, origine, mode: d.ent_mode_reglement ?? tiers?.mode ?? null };
  }

  lierReglement(zone) {
    const place = zone.querySelector('[data-condition-paiement]');
    if (!place) return;
    const m = this.editeur.magasin;
    const d = this.editeur.saisie.document;
    const combo = (options, valeur, champ, titre) => {
      const c = creerCombo({ options, valeur: valeur ?? '' });
      c.readOnly = !!m.lectureSeule;
      c.title = titre;
      c.addEventListener('change', () => {
        m.modifier((b) => { b.document[champ] = c.valeurCombo || null; }, texte('document.etapes.reglement'));
        this.rendreEcheancier(zone.querySelector('[data-echeancier]'));
      });
      return c;
    };
    place.replaceWith(combo(this.editeur.definition.conditions_paiement.map((x) => ({ valeur: x.code, libelle: x.libelle, detail: x.code })),
      d.ent_cpa_code, 'ent_cpa_code', place.parentElement.title));
    const mode = zone.querySelector('[data-mode-reglement]');
    mode.replaceWith(combo(this.modesReglement().map(([valeur, libelle]) => ({ valeur, libelle })), d.ent_mode_reglement, 'ent_mode_reglement', mode.parentElement.title));
    this.rendreEcheancier(zone.querySelector('[data-echeancier]'));
  }

  /**
   * Échéancier : enregistré à la validation d'une pièce (factures, avoirs), sinon aperçu calculé sur le net à payer
   * (calculerEcheances, règle répliquée dans Echeances.cs) ; retenue de garantie (postes lig_pied_retenue) à part.
   */
  /** Modes de règlement [code, libellé] : ceux de la définition (table mode_reglement), sinon la liste du module. */
  modesReglement() {
    const m = this.editeur.definition.modes_reglement;
    return m?.length ? m.map((x) => [x.code, x.libelle]) : MODES_REGLEMENT;
  }

  rendreEcheancier(div) {
    if (!div) return;
    if (this.editeur.montantsMasques) { div.innerHTML = ''; return; }
    const s = this.editeur.saisie;
    const r = this.editeur.resultat;
    const { condition, origine, mode } = this.reglementEffectif();
    const libelleMode = (v) => this.modesReglement().find(([c]) => c === v)?.[1] ?? v ?? '';
    let lignes;
    let titre;
    if (s.echeances?.length) {
      lignes = s.echeances.map((e) => ({ rang: e.ech_rang, date: e.ech_date, montant: e.ech_montant, mode: e.ech_mode, nature: e.ech_nature, manuel: e.ech_manuel }));
      titre = s.document.ent_cpa_code ? texteHtml('document.panneaux.echeancier_condition', { condition: condition?.libelle ?? s.document.ent_cpa_code }) : texteHtml('document.panneaux.echeancier');
    } else {
      if (!r?.document || !s.document.ent_date) { div.innerHTML = ''; return; }
      // Situation : la facture d'avancement de la période porte l'échéancier.
      if (r.situation) { div.innerHTML = `<p class="aide">${texteHtml('document.panneaux.sans_echeance_situation')}</p>`; return; }
      // Devis, commande : « à la commande » et « à la réception » en toutes lettres, leur date n'est pas encore connue.
      const contexte = s.contexte_echeancier ?? {};
      const bases = this.editeur.definition.type?.tyd_numerotation_continue ? [] : lignesCondition(condition?.lignes, contexte.part);
      lignes = calculerEcheances({
        date: s.document.ent_date, montant: r.document.ent_net_a_payer ?? 0, lignes: condition?.lignes ?? [],
        retenue: montantRetenue(r.lignes), mode, precision: s.document.ent_precision_montant ?? 2, reception: contexte.reception ?? null, part: contexte.part ?? null,
      }).map((e, i) => ({ ...e, base: e.nature === 'RETENUE' ? null : bases[i]?.base }));
      titre = condition ? texteHtml('document.panneaux.apercu_condition', { condition: condition.libelle, origine: texte(`document.panneaux.origines.${origine}`) }) : texteHtml('document.panneaux.apercu_comptant');
    }
    div.innerHTML = `<p class="aide">${titre}</p>
      <table class="echeancier"><thead><tr><th>${texteHtml('document.panneaux.numero')}</th><th>${texteHtml('document.panneaux.echeance')}</th><th class="nombre">${texteHtml('document.panneaux.montant')}</th><th>${texteHtml('document.panneaux.mode_court')}</th></tr></thead>
      <tbody>${lignes.map((e) => `<tr${e.nature === 'RETENUE' ? ' class="retenue"' : ''}><td>${e.rang}</td>
        <td>${e.nature === 'RETENUE' ? (e.date ? texteHtml('document.panneaux.retenue_liberee', { date: formatJour(e.date) }) : texteHtml('document.panneaux.retenue')) : existe(`document.panneaux.bases_echeance.${e.base}`) ? texteHtml(`document.panneaux.bases_echeance.${e.base}`) : formatJour(e.date)}${e.manuel ? ` ${iconeHtml('document_modifier')}` : ''}</td>
        <td class="nombre">${formatNombre(e.montant, s.document.ent_precision_montant ?? 2)}</td><td>${echapper(libelleMode(e.mode))}</td></tr>`).join('')}</tbody></table>`;
  }

  /**
   * Étiquettes propres au document (ent_etiquettes) : une étiquette de même code qu'une étiquette globale la
   * personnalise (libellé, couleur) dans ce document seulement.
   */
  sectionEtiquettes(d) {
    const propres = lireEtiquettes(d.ent_etiquettes);
    const globales = (this.editeur.definition.etiquettes ?? []).filter((e) => e.actif !== false);
    return `<fieldset class="etiquettes-document"><legend>${texteHtml('document.parametrage.etiquettes')}</legend>
      <p class="aide">${texteHtml('document.panneaux.etiquettes_globales')} ${globales.map((e) => `<span class="pastille-couleur" style="background:${echapper(e.couleur)}"></span> ${echapper(e.libelle)}`).join(' · ') || texteHtml('document.panneaux.aucune')}</p>
      <table class="etiquettes"><tbody>
        ${propres.map((e, i) => `<tr data-i="${i}">
          <td><input data-etq="code" value="${echapper(e.code)}" size="10" title="${texteHtml('document.panneaux.etiquette_code_aide')}"></td>
          <td><input data-etq="libelle" value="${echapper(e.libelle ?? '')}"></td>
          <td><input data-etq="couleur" type="color" value="${echapper(e.couleur ?? couleurTheme('--document-etiquette-vide', '#999999'))}"></td>
          <td><button type="button" data-etq-suppr title="${texteHtml('commun.retirer')}">${iconeHtml('retirer')}</button></td></tr>`).join('')}
      </tbody></table>
      <button type="button" data-etq-ajout>${texteHtml('document.panneaux.etiquette_ajouter')}</button>
    </fieldset>`;
  }

  /** Styles des classes de ligne propres au document (ent_styles_lignes) : un éditeur par classe. */
  lierStylesDocument(zone) {
    const editeur = this.editeur;
    const m = editeur.magasin;
    const propres = lireStyle(editeur.saisie.document.ent_styles_lignes);
    const ro = Boolean(editeur.fige || m.lectureSeule);
    for (const classe of Object.values(CLASSE_STYLE_LIGNE)) {
      const bloc = document.createElement('div');
      bloc.className = 'styles-lignes-classe';
      bloc.innerHTML = `<h3>${texteHtml(`document.styles.classe.${classe}`)}</h3>`;
      bloc.append(creerEditeurStyle({
        style: propres[classe] ?? {}, lectureSeule: ro,
        surChangement: (style) => m.modifier((b) => {
          const tous = { ...lireStyle(b.document.ent_styles_lignes) };
          if (Object.keys(style).length) tous[classe] = style; else delete tous[classe];
          b.document.ent_styles_lignes = Object.keys(tous).length ? tous : null;
        }, texte('document.etapes.styles_document')),
      }));
      zone.append(bloc);
    }
  }

  /**
   * Point d'accroche : enregistrement des styles du document comme styles par défaut (paramétrage global), proposé par
   * l'hôte à qui peut modifier le paramétrage : { styles() → [{ classe, famille, type, valeur }], enregistrer(liste) }.
   * null (défaut) : action absente.
   */
  fournisseurStylesDefaut() { return null; }

  /**
   * Styles du document (ent_styles_lignes) fusionnés dans les styles paramétrés globaux : les documents sans style
   * propre les prennent à leur prochaine ouverture ; le document garde ses styles.
   */
  async enregistrerStylesDefaut() {
    const ed = this.editeur;
    const fournisseur = this.fournisseurStylesDefaut();
    const propres = lireStyle(ed.saisie.document.ent_styles_lignes);
    if (!fournisseur) return;
    if (!Object.keys(propres).length) { ed.surMessage?.(texte('document.styles.defaut_aucun')); return; }
    if (!await confirmer(texte('document.styles.defaut_confirmer'), { titre: texte('document.styles.defaut') })) return;
    try {
      const liste = await fournisseur.enregistrer(fusionnerStylesParDefaut(await fournisseur.styles(), propres));
      ed.definition.styles_lignes = liste ?? ed.definition.styles_lignes;
      ed.surMessage?.(texte('document.styles.defaut_enregistres'));
    } catch (x) {
      ed.surMessage?.(x?.message ?? String(x));
    }
  }

  lierEtiquettes(zone) {
    const m = this.editeur.magasin;
    const ecrire = (modif, libelle) => m.modifier((b) => {
      const liste = lireEtiquettes(b.document.ent_etiquettes).map((e) => ({ ...e }));
      modif(liste);
      b.document.ent_etiquettes = liste;
    }, libelle);
    zone.querySelectorAll('[data-etq]').forEach((el) => el.addEventListener('change', () => {
      const i = Number(el.closest('tr').dataset.i);
      const champ = el.dataset.etq;
      const v = champ === 'code' ? el.value.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_') : el.value;
      ecrire((l) => { l[i][champ] = v; }, texte('document.etapes.etiquettes'));
    }));
    zone.querySelectorAll('[data-etq-suppr]').forEach((b) => b.addEventListener('click', () => {
      const i = Number(b.closest('tr').dataset.i);
      ecrire((l) => l.splice(i, 1), texte('document.etapes.etiquettes'));
    }));
    zone.querySelector('[data-etq-ajout]')?.addEventListener('click', () => {
      ecrire((l) => {
        let n = l.length + 1;
        while (l.some((e) => e.code === `DOC_${n}`)) n += 1;
        l.push({ code: `DOC_${n}`, libelle: texte('document.parametrage.etiquette_n', { n }), couleur: couleurTheme('--document-etiquette-defaut', '#64748b') });
      }, texte('document.etapes.etiquettes'));
    });
  }

  // ------------------------------------------------------------------ détail de la ligne

  /** Message affiché quand la ligne sélectionnée n'est pas saisie (ligne calculée…). */
  aideLigneAbsente(_calculee) { return `<p class="aide">${texteHtml('document.panneaux.selectionner')}</p>`; }

  /**
   * Champs du détail de la ligne `l` (saisie). `f` fournit sel, txt et coche. Une spécialisation
   * complète ou remplace la liste renvoyée par super.champsDetail.
   */
  champsDetail(l, f) {
    const lignes = this.editeur.saisie.lignes;
    const taux = this.editeur.definition.taux_tva;
    const champs = [];
    if (l.lig_tyl_id === TL.TITRE) {
      champs.push(f.sel('lig_tva_id', texteHtml('document.panneaux.tva_tranche'), [['', '—'], ...taux.map((t) => [t.ttv_id, t.ttv_libelle])], true));
      champs.push(`<button data-action="appliquer-tva" ${l.lig_tva_id ? '' : 'disabled'} title="${texteHtml(l.lig_tva_id ? 'document.panneaux.tva_reappliquer_aide' : 'document.panneaux.tva_reappliquer_vide')}">${texteHtml('document.panneaux.tva_reappliquer')}</button>`);
      champs.push(f.txt('lig_num_depart', texteHtml('document.panneaux.num_depart')));
    }
    // Type de prix d'une tranche : appliqué à toute sa descendance (hérité). Frais annexes : titres seulement.
    if (estTranche(l)) {
      // Frais annexes (F) : sur un titre, si la règle FRAIS_ANNEXES le permet (ventes).
      const fraisPermis = regle(this.editeur.definition, 'FRAIS_ANNEXES', true);
      const types = Object.entries(LIBELLES_TYPE_PRIX).filter(([t]) => t !== 'F' || (l.lig_tyl_id === TL.TITRE && fraisPermis) || l.lig_type_prix === 'F');
      champs.push(f.sel('lig_type_prix', texteHtml('document.panneaux.type_prix_tranche'), types));
    }
    if (estChiffree(l)) {
      if (this.regles.ouvrageAncetre(lignes, l.lig_id)) champs.push(f.sel('lig_qte_type', texteHtml('document.panneaux.quantite'), [['R', texte('document.panneaux.qte_relative')], ['A', texte('document.panneaux.qte_absolue')]]));
      champs.push(f.sel('lig_precision_qte', texteHtml('document.panneaux.decimales_qte'), [0, 1, 2, 3, 4, 5, 6].map((n) => [n, n]), true));
      champs.push(f.sel('lig_precision_pv', texteHtml('document.panneaux.decimales_pv'), [0, 1, 2, 3, 4, 5, 6].map((n) => [n, n]), true));
      // Frais annexes : choisis sur un titre (la ligne l'hérite) ; une ligne seule ne peut pas en être.
      champs.push(f.sel('lig_type_prix', texteHtml('document.panneaux.type_prix'), Object.entries(LIBELLES_TYPE_PRIX).filter(([t]) => t !== 'F' || l.lig_type_prix === 'F')));
      champs.push(f.txt('lig_code', texteHtml('document.panneaux.code_article')));
      champs.push(f.txt('lig_art_id', texteHtml('document.panneaux.id_article')));
      champs.push(f.txt('lig_num_depart', texteHtml('document.panneaux.num_depart')));
    }
    if (l.lig_tyl_id === TL.SOUS_TOTAL) {
      const precedents = ordreAffichage(C, lignes).map((r) => r.item).filter((x) => x.lig_tyl_id === TL.SOUS_TOTAL && x.lig_id !== l.lig_id);
      champs.push(f.sel('lig_st_depuis_id', texteHtml('document.panneaux.st_depuis'), [['', texte('document.panneaux.st_debut')], ...precedents.map((x) => [x.lig_id, texte('document.panneaux.st_libelle', { libelle: x.lig_libelle_html ?? x.lig_id })])], true));
    }
    if (l.lig_tyl_id === TL.PIED_HT || l.lig_tyl_id === TL.PIED_TTC) {
      champs.push(f.sel('lig_pied_mode', texteHtml('document.panneaux.mode_court'), [['P', texte('document.panneaux.pourcentage')], ['C', texte('document.panneaux.coefficient')], ['M', texte('document.panneaux.montant')]]));
      if ((l.lig_pied_mode ?? 'M') !== 'M') {
        champs.push(f.sel('lig_pied_base', texteHtml('document.panneaux.base'), Object.entries(LIBELLES_BASE_PIED)));
        if (l.lig_pied_base === 'LIGNE') {
          const st = this.sousTotauxPiedAvant(l.lig_id);
          champs.push(f.sel('lig_pied_base_id', texteHtml('document.panneaux.st_base'), [['', '—'], ...st.map((x) => [x.lig_id, texte('document.panneaux.st_montant', { libelle: x.lig_libelle_brut || texte('document.panneaux.sous_total'), montant: formatNombre(x.lig_montant_ht, 2) })])], true));
        }
      }
      champs.push(f.sel('lig_pied_sens', texteHtml('document.panneaux.sens'), [[1, texte('document.panneaux.ajout')], [-1, texte('document.panneaux.deduction')]], true));
      champs.push(f.txt('lig_pied_valeur', texteHtml('document.panneaux.valeur'), true));
      champs.push(f.sel('lig_type_prix', texteHtml('document.panneaux.traitement'), [['V', texte('document.panneaux.dans_net')], ['M', texte('document.panneaux.pour_memoire')]]));
      if (l.lig_tyl_id === TL.PIED_TTC) champs.push(f.coche('lig_pied_retenue', texteHtml('document.panneaux.retenue_aide')));
    }
    if (!estPied(l)) {
      champs.push(l.lig_type_prix === 'F'
        ? `<label class="coche" title="${texteHtml('document.panneaux.frais_non_imprime_aide')}"><input type="checkbox" checked disabled> ${texteHtml('document.panneaux.non_imprimer_frais')}</label>`
        : f.coche('lig_is_non_editee', texteHtml('document.panneaux.non_imprimer')));
    }
    const etiquettes = this.editeur.etiquettes();
    if (etiquettes.length) champs.push(f.sel('lig_etiquette', texteHtml('document.panneaux.etiquette'), [['', '—'], ...etiquettes.map((e) => [e.code, e.libelle])]));
    const parent = l.lig_proprietes?.commentaire_parent;
    if (parent) champs.push(`<label class="large">${texteHtml('document.panneaux.commentaire_parent')}<textarea rows="2" disabled>${echapper(parent)}</textarea></label>`);
    champs.push(f.zone('lig_commentaire', texteHtml(parent ? 'document.panneaux.commentaire_document' : 'document.panneaux.commentaire')));
    return champs;
  }

  /** Sous-totaux de pied placés avant la ligne de pied `ligId` (bases possibles d'un pourcentage ou coefficient). */
  sousTotauxPiedAvant(ligId) {
    const r = this.editeur.resultat;
    // Ligne d'un pied de section : sous-totaux de ce pied ; sinon ceux du pied du document.
    const contient = (structure) => structure.some((e) => e.lig_id === ligId || (e.genre !== 'consolide' && e.lignes?.includes(ligId)));
    const pied = (r.pieds_sections ?? []).find((s) => contient(s.pied))?.pied ?? r.pied ?? [];
    const i = pied.findIndex((e) => e.lig_id === ligId || e.lignes?.includes(ligId));
    const ids = pied.slice(0, i < 0 ? pied.length : i).filter((e) => e.genre === 'ligne').map((e) => e.lig_id);
    return ids.map((id) => r.lignes.find((x) => x.lig_id === id)).filter(Boolean);
  }

  /** Valeurs calculées affichées sous le formulaire : [libellé, valeur formatée]. */
  calculDetail(c) {
    if (estChiffree(c)) {
      return [[texte('document.panneaux.qte_vendue'), formatLibre(c.lig_qte_vendue)], [texte('document.panneaux.qte_totale'), formatLibre(c.lig_qte_totale)],
        [texte('document.panneaux.pv_net'), formatNombre(c.lig_pv_remise, c.lig_precision_pv ?? 2)], [texte('document.panneaux.montant_ht'), formatNombre(c.lig_montant_ht, 2)]];
    }
    if (estPied(c) && c.lig_base_calcul !== undefined && c.lig_base_calcul !== null) {
      return [[texte('document.panneaux.base'), `${formatNombre(c.lig_base_calcul, 2)} <small>(${echapper(this.editeur.libelleBasePied(c))})</small>`]];
    }
    return [];
  }

  rendreDetail(zone, ligId) {
    // Saisie en cours dans le panneau : on ne redessine pas sous le curseur, sauf si la ligne courante a changé (clic sur
    // une autre ligne sans prendre le focus) : la saisie est d'abord validée sur sa ligne, puis le panneau suit la
    // nouvelle ligne (B1226A-M3 : avant, la saisie suivante partait sur l'ancienne ligne).
    if (zone.contains(document.activeElement)) {
      if (String(zone.dataset.ligId ?? '') === String(ligId ?? '')) return;
      document.activeElement.blur?.();
    }
    zone.dataset.ligId = ligId ?? '';
    const editeur = this.editeur;
    const l = editeur.saisie.lignes.find((x) => x.lig_id === ligId);
    const c = editeur.resultat.lignes.find((x) => x.lig_id === ligId);
    if (!l || !c) {
      zone.innerHTML = this.aideLigneAbsente(c);
      return;
    }
    const masques = editeur.montantsMasques;
    const champs = this.champsDetail(l, champsFormulaire(l)).filter((c) => !masques || !CHAMPS_MONTANTS.test(c));
    const props = editeur.definition.proprietes.filter((p) => p.prd_niveau === 'L');
    const valeurs = l.lig_proprietes ?? {};
    const calcul = masques ? [] : this.calculDetail(c);

    zone.innerHTML = `
      <h3>${echapper(c.lig_numerotation ?? '')} ${echapper(c.lig_libelle_brut ?? '')}</h3>
      <div class="formulaire">${champs.join('')}
        ${props.map((p) => `<label>${echapper(p.prd_libelle)}<input data-prop="${p.prd_code}" value="${echapper(valeurs[p.prd_code] ?? '')}"></label>`).join('')}
      </div>
      <fieldset class="style-ligne" ${l._virtuelle ? 'hidden' : ''}><legend>${texteHtml('document.styles.ligne_titre')}</legend>
        <p class="aide">${texteHtml('document.styles.ligne_aide')}</p><div data-style-ligne></div></fieldset>
      ${calcul.length ? `<dl class="calcul">${calcul.map(([t, v]) => `<dt>${echapper(t)}</dt><dd>${v}</dd>`).join('')}</dl>` : ''}`;

    const m = editeur.magasin;
    // Ligne reprise du parent d'un document d'avancement : informations du parent en lecture seule.
    zone.querySelectorAll('[data-champ]').forEach((el) => { if (editeur.fige || editeur.champVerrouille?.(l, el.dataset.champ)) el.disabled = true; });
    lier(zone, '[data-champ]', (champ, v, el) => {
      // Champs qui changent le formulaire (base proposée selon le mode…) : le panneau se redessine.
      if (['lig_pied_mode', 'lig_pied_base'].includes(champ)) el.blur();
      editeur.modifierLigne(ligId, champ, champ === 'lig_art_id' ? (v === '' ? null : Number(v)) : valeurChamp(el, v));
    });
    zone.querySelectorAll('[data-prop]').forEach((el) => el.addEventListener('change', () => {
      m.modifier((b) => {
        const x = b.lignes.find((y) => y.lig_id === ligId);
        x.lig_proprietes = { ...(x.lig_proprietes ?? {}), [el.dataset.prop]: el.value || null };
      }, texte('document.etapes.propriete'));
    }));
    zone.querySelector('[data-style-ligne]')?.append(creerEditeurStyle({
      style: lireStyle(l.lig_style), lectureSeule: Boolean(editeur.fige || m.lectureSeule),
      surChangement: (style) => m.modifier((b) => { b.lignes.find((y) => y.lig_id === ligId).lig_style = Object.keys(style).length ? style : null; }, texte('document.etapes.style_ligne')),
    }));
    zone.querySelector('[data-action="appliquer-tva"]')?.addEventListener('click', () => {
      m.modifier((b) => this.regles.appliquerTauxTitre(b, ligId), texte('document.etapes.tva_titre'));
    });
  }

  // ------------------------------------------------------------------ totaux, messages, écarts

  /** Lignes ajoutées aux totaux : [libellé, valeur formatée], affichées sous le net à payer ; compact : barre sous la grille. */
  lignesTotaux(_document, { compact: _compact = false } = {}) { return []; }

  /**
   * Postes du pied posés après la TVA (retenue de garantie, paiement direct…) : [{ libelle, montant }], dans l'ordre du
   * calcul, pour expliquer l'écart entre le total TTC et le net à payer ; un poste hors cumul (caution…) n'y entre pas.
   */
  postesApresTva(r) {
    const ids = (r.pied ?? []).filter((e) => e.genre === 'groupe' && e.cle === 'TTC').flatMap((e) => e.lignes ?? []);
    return ids.map((id) => r.lignes.find((x) => x.lig_id === id)).filter((l) => l && (l.lig_type_prix ?? 'V') === 'V' && Number(l.lig_montant_ht ?? 0) !== 0)
      .map((l) => ({ libelle: texteBrut(l.lig_libelle_html ?? '') || texte('document.panneaux.poste_pied'), montant: l.lig_montant_ht }));
  }

  rendreTotaux(zone, { compact = false } = {}) {
    const editeur = this.editeur;
    const r = editeur.resultat;
    const d = r.document;
    const pm = editeur.saisie.document.ent_precision_montant ?? 2;
    zone.hidden = Boolean(editeur.montantsMasques);
    if (editeur.montantsMasques) { zone.innerHTML = ''; return; }
    if (editeur.pieceStock) {
      const valeur = [texteHtml('document.panneaux.valeur'), formatNombre(d.ent_total_ht, pm)];
      zone.innerHTML = compact ? `<span class="net"><small>${valeur[0]}</small> ${valeur[1]}</span>`
        : `<h3>${texteHtml('document.panneaux.totaux')}</h3><table class="totaux"><tr class="net"><th>${valeur[0]}</th><td>${valeur[1]}</td></tr></table>`;
      return;
    }
    // Situation (présentation C) : précédent et montant de la période en information, le total restant le cumul.
    const situation = r.situation
      ? [[texte('document.panneaux.situation_precedent'), formatNombre(r.situation.precedent, pm)], [texte('document.panneaux.situation_periode'), formatNombre(r.situation.periode, pm)]]
      : [];
    const extra = [...this.lignesTotaux(d, { compact }), ...situation];
    // Situation : un état cumulé, rien à payer ; son TTC est le cumul (T1223d, RT-N2).
    const net = r.situation ? { cle: 'document.panneaux.cumul_ttc', montant: d.ent_total_ttc } : { cle: 'document.panneaux.net', montant: d.ent_net_a_payer };
    if (compact) {
      const detailTva = r.tva.map((t) => texte('document.panneaux.tva_detail', { code: t.tva_code, montant: formatNombre(t.tva_montant_net, pm), base: formatNombre(t.tva_base_ht, pm) })).join(' · ');
      // Erreur de calcul : totaux signalés en attention (D5).
      const ecart = (r.erreurs ?? []).length > 0;
      zone.classList.toggle('attention', ecart);
      zone.title = ecart ? texte('document.panneaux.totaux_erreur') : '';
      zone.innerHTML = `
        <span><small>${texteHtml('document.panneaux.total_ht')}</small> ${formatNombre(d.ent_total_ht, pm)}</span>
        <span title="${echapper(detailTva)}"><small>${texteHtml('document.panneaux.tva')}</small> ${formatNombre(d.ent_total_tva, pm)}</span>
        ${r.situation ? '' : `<span><small>${texteHtml('document.panneaux.ttc')}</small> ${formatNombre(d.ent_total_ttc, pm)}</span>
        ${this.postesApresTva(r).map((p) => `<span><small>${echapper(p.libelle)}</small> ${formatNombre(p.montant, pm)}</span>`).join('')}`}
        <span class="net"><small>${texteHtml(net.cle)}</small> ${formatNombre(net.montant, pm)}</span>
        ${extra.map(([t, v]) => `<span><small>${echapper(t)}</small> ${v}</span>`).join('')}`;
      return;
    }
    zone.innerHTML = `<h3>${texteHtml('document.panneaux.totaux')}</h3>
      <table class="totaux">
        <tr><th>${texteHtml('document.panneaux.total_ht')}</th><td>${formatNombre(d.ent_total_ht, pm)}</td></tr>
        ${r.tva.map((t) => `
          <tr class="tva"><th>${texteHtml('document.panneaux.tva_base', { code: t.tva_code, base: formatNombre(t.tva_base_ht, pm) })}</th><td>${formatNombre(t.tva_montant, pm)}</td></tr>
          ${Number(t.tva_montant_annulation) !== 0 ? `<tr class="tva annulation"><th>${texteHtml('document.panneaux.tva_annulation', { code: t.tva_code })}</th><td>${formatNombre(t.tva_montant_annulation, pm)}</td></tr>` : ''}
          ${t.tva_mention ? `<tr class="mention"><td colspan="2">${echapper(t.tva_mention)}</td></tr>` : ''}`).join('')}
        <tr><th>${texteHtml('document.panneaux.total_tva')}</th><td>${formatNombre(d.ent_total_tva, pm)}</td></tr>
        ${r.situation ? '' : `<tr><th>${texteHtml('document.panneaux.total_ttc')}</th><td>${formatNombre(d.ent_total_ttc, pm)}</td></tr>
        ${this.postesApresTva(r).map((p) => `<tr class="poste-pied"><th>${echapper(p.libelle)}</th><td>${formatNombre(p.montant, pm)}</td></tr>`).join('')}`}
        <tr class="net"><th>${texteHtml(net.cle)}</th><td>${formatNombre(net.montant, pm)}</td></tr>
        ${extra.map(([t, v]) => `<tr class="mention"><th>${echapper(t)}</th><td>${v}</td></tr>`).join('')}
      </table>`;
  }

  /** Contrôles de la spécialisation affichés avec ceux du calcul : [{ lig_id, code, message, niveau }]. */
  controlesSupplementaires() { return []; }

  /**
   * Contrôles du document ; messages : ceux à afficher à la place ([{ lig_id, code, message, gravite }], ex. les
   * notifications de la ligne courante quand le panneau des notifications regroupe tout le document).
   */
  rendreMessages(zone, selectionner, messages = null) {
    const r = this.editeur.resultat;
    const items = messages?.map((e) => ({ ...e, niveau: e.gravite ?? 'avertissement' }))
      ?? [...r.erreurs.map((e) => ({ ...e, niveau: 'erreur' })), ...this.controlesSupplementaires(),
        ...r.avertissements.map((e) => ({ ...e, niveau: 'avertissement' }))];
    zone.hidden = items.length === 0;
    zone.innerHTML = `<h3>${texteHtml(messages ? 'document.panneaux.notifications_ligne' : 'document.panneaux.controles', { nombre: items.length })}</h3><ul>${items.map((e) =>
      `<li class="${e.niveau}" data-lig="${e.lig_id ?? ''}"><code>${echapper(e.code)}</code> ${echapper(e.message)}</li>`).join('')}</ul>`;
    zone.querySelectorAll('li[data-lig]').forEach((li) => li.addEventListener('click', () => {
      if (li.dataset.lig) selectionner(Number(li.dataset.lig));
    }));
  }

  /** Arbitrage des écarts client / serveur, ligne par ligne : S serveur validé, A anomalie. */
  rendreEcarts(zone, ecarts, arbitrer) {
    zone.hidden = !ecarts?.length;
    if (!ecarts?.length) return;
    zone.innerHTML = `
      <h3>${texteHtml('document.panneaux.ecarts', { nombre: ecarts.length })}</h3>
      <table><thead><tr><th>${texteHtml('document.panneaux.ligne')}</th><th>${texteHtml('document.panneaux.champ')}</th><th>${texteHtml('document.panneaux.client')}</th><th>${texteHtml('document.panneaux.serveur')}</th></tr></thead>
      <tbody>${ecarts.map((e) => `<tr><td>${e.lig_id ?? texteHtml('document.panneaux.document')}</td><td><code>${echapper(e.champ)}</code></td>
        <td>${echapper(e.valeur_client ?? '∅')}</td><td>${echapper(e.valeur_serveur ?? '∅')}</td></tr>`).join('')}</tbody></table>
      <label>${texteHtml('document.panneaux.commentaire_court')} <input data-commentaire></label>
      <div class="boutons">
        <button data-decision="S" title="${texteHtml('document.panneaux.serveur_valide_aide')}">${texteHtml('document.panneaux.serveur_valide')}</button>
        <button data-decision="A" title="${texteHtml('document.panneaux.anomalie_aide')}">${texteHtml('document.panneaux.anomalie')}</button>
      </div>`;
    zone.querySelectorAll('[data-decision]').forEach((b) => b.addEventListener('click', () => {
      arbitrer(b.dataset.decision, zone.querySelector('[data-commentaire]').value);
    }));
  }
}
