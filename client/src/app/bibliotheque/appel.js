import { texte, texteHtml, iconeHtml } from '@logibtp/socle/dictionnaire';
import { formatPrix } from '@logibtp/bibliotheque/ui';
import { ratio, codeAppel } from '@logibtp/bibliotheque';
import { D, S, arr6, arrondir } from '@logibtp/socle';
import { estFamilleAchat, FAMILLE_DOCUMENT } from '@logibtp/document';
import { echapper, formatNombre, ouvrirModale, ouvrirDialogue, creerCombo, confirmer, alerter } from '@logibtp/socle/ui';
import { estProvisoire, pastilleProvisoire, validerArticleProvisoire, fusionnerArticleProvisoire } from './bibliotheque.js';
import { TL } from '../../calcul/index.js';
import { TYPES_UNITE_STOCK } from '../codes.js';

// Appel de la bibliothèque dans un éditeur de document (devis, facture… et composition d'un ouvrage) :
//   - colonne Code : « CODE » dans la bibliothèque du document, « BIB:CODE » dans une autre ; absent de la bibliothèque
//     du document → élément de même code d'une autre bibliothèque (liste s'ils sont plusieurs), sinon recherche ;
//   - F3 : recherche dans la bibliothèque (code ou libellé, articles et ouvrages) ;
//   - article : la ligne reçoit le code d'appel, le libellé, l'unité de vente, le PA converti dans cette unité, les
//     coefficients, la remise, la nature et le lien vers l'élément (lig_art_id, lig_proprietes.element) ;
//   - ouvrage : la ligne est remplacée par l'ouvrage avec ses composantes, ses métrés et ses variables ;
//   - poste de pied (POSTE_PIED) : une ligne de pied HT ou TTC est ajoutée dans le pied (celui de la section de la ligne
//     pour un poste HT d'un document à sections), ou la ligne de pied du même niveau où le code est saisi la reçoit ;
//   - texte (TEXTE, lot 7) : une ligne de texte reçoit son libellé (la ligne vide où le code est saisi, sinon après elle) ;
//   - un code inconnu qui est un code-barres désigne son élément (lecteur, résolu par le serveur).
// Les prix sont copiés dans le document (ils ne suivent plus la bibliothèque) ; « Actualiser depuis la bibliothèque »
// les reprend pour les lignes choisies.

const nombre = (v) => (v === null || v === undefined || v === '' ? null : Number(S(arr6(D(v)))));
const prix = formatPrix;

/**
 * Unité de l'article selon le sens de la pièce (campagne T1223a, lot 10, Q17) : vente (ou famille inconnue) → unité de
 * vente ; achat et sous-traitance → unité d'achat ; pièce de stock → unité de stock ; à défaut, l'unité de stock.
 * Demande d'achat ou d'approvisionnement (`type`, TYPES_UNITE_STOCK) : unité de stock (T1231a, M2). Réplique :
 * OperationsLignesBtp.UniteSens.
 */
export function uniteSens(e, famille = null, type = null) {
  if (enUniteStock(famille, type)) return e.unite_stock;
  if (estFamilleAchat(famille)) return e.unite_achat || e.unite_stock;
  return e.unite_vente || e.unite_stock;
}

const enUniteStock = (famille, type) => famille === FAMILLE_DOCUMENT.STOCK || TYPES_UNITE_STOCK.includes(type);

/** La pièce vend-elle (prix de vente calculé par les coefficients) ? Famille inconnue : oui. */
const estVente = (famille) => !famille || famille === FAMILLE_DOCUMENT.VENTE;

/** Unité de la ligne (selon le sens de la pièce, voir uniteSens) et quantité en unité de stock pour 1 unité. */
export function uniteLigne(e, famille = null, type = null) {
  const unite = uniteSens(e, famille, type);
  try {
    return { unite, r: ratio(unite, { unite_stock: e.unite_stock, unites: e.unites ?? [], donnees: e.donnees ?? {} }) };
  } catch {
    return { unite: e.unite_stock, r: D(1) };
  }
}

/**
 * Précision du PV d'une ligne (T1223d, S7-8) : décimales utiles du prix de la bibliothèque dans l'unité de la ligne, de
 * 2 à 4 (0,0648 : 4 ; 12,50 : 2) ; les montants restent à la précision du document. Réplique :
 * OperationsLignesBtp.PrecisionPv.
 */
export function precisionPv(pv) {
  if (pv === null || pv === undefined || pv === '') return 2;
  const v = D(pv);
  return [2, 3].find((n) => arrondir(v, n).eq(arrondir(v, 4))) ?? 4;
}

/**
 * Valeurs de prix d'un article pour une ligne : prix de l'unité de stock convertis dans l'unité de la ligne (`unite`,
 * sinon celle du sens de la pièce). Hors vente (achat, sous-traitance, stock), le prix de la ligne est le PA : ni
 * coefficients ni PV fixe ni remise de l'article (T1223a, lot 10).
 */
export function prixArticle(e, famille = null, unite = null, type = null) {
  const parDefaut = uniteLigne(e, famille, type);
  const rUnite = unite ? ratioOuNul(e, unite) : null;
  const { unite: u, r } = rUnite ? { unite, r: rUnite } : parDefaut;
  const parUnite = (v) => (v === null || v === undefined || v === '' ? null : nombre(D(v).times(r)));
  if (!estVente(famille)) {
    return { lig_unt_code: u, lig_pa: parUnite(e.pa), lig_coef_fg: nombre(1), lig_coef_benef: nombre(1), lig_pv_fixe: false, lig_coef_remise: nombre(1), lig_precision_pv: precisionPv(parUnite(e.pa)), ratio: S(r) };
  }
  const pvFixe = e.pv_fixe === true;
  return {
    lig_unt_code: u, lig_pa: parUnite(e.pa), lig_coef_fg: nombre(e.coef_fg ?? 1), lig_coef_benef: nombre(e.coef_benef ?? 1),
    lig_pv_fixe: pvFixe, ...(pvFixe ? { lig_pv: parUnite(e.pv) } : {}), lig_coef_remise: nombre(e.coef_remise ?? 1), lig_precision_pv: precisionPv(parUnite(e.pv)), ratio: S(r),
  };
}

/** Données techniques de l'élément recopiées sur la ligne (db/165) : dimensions converties de mm en mètres. */
export function techniquesLigne(e) {
  const metres = (v) => (v === null || v === undefined || v === '' ? null : nombre(D(v).div(1000)));
  return {
    lig_poids: nombre(e.poids), lig_surface: nombre(e.surface), lig_volume: nombre(e.volume),
    lig_hauteur: metres(e.hauteur), lig_largeur: metres(e.largeur), lig_epaisseur: metres(e.epaisseur), lig_longueur: metres(e.longueur),
  };
}

/** Lien d'une ligne vers l'élément de la bibliothèque. */
export const lien = (e, extra = {}) => ({ id: e.id, bib: e.bib_code, code: e.code, type: e.type, ...extra });

/** PA et PV d'un article dans l'unité d'une ligne (unité de vente à défaut) ; lève une erreur sans correspondance d'unité. */
export function prixUnite(e, unite) {
  const u = unite || e.unite_vente || e.unite_stock;
  const r = ratio(u, { unite_stock: e.unite_stock, unites: e.unites ?? [], donnees: e.donnees ?? {} });
  const parUnite = (v) => (v === null || v === undefined || v === '' ? null : nombre(D(v).times(r)));
  return { pa: parUnite(e.pa), pv: parUnite(e.pv), unite: u, ratio: S(r) };
}

/** Famille du type de la pièce d'un éditeur (null : inconnue, traitée comme une vente). */
export const familleDe = (ed) => ed?.definition?.type?.tyd_famille ?? null;

/** Code du type de la pièce d'un éditeur (null : inconnu). */
const typeDe = (ed) => ed?.definition?.type?.tyd_code ?? null;

const TYPES_SANS_UNITES = ['OUVRAGE', 'ENSEMBLE', 'POSTE_PIED', 'TEXTE'];

/** Ratio d'une unité pour l'élément (quantité en unité de stock pour 1 unité, Dec), null sans correspondance. */
export function ratioOuNul(e, unite) {
  try {
    return ratio(unite, { unite_stock: e.unite_stock, unites: e.unites ?? [], donnees: e.donnees ?? {} });
  } catch {
    return null;
  }
}

/**
 * Unités d'un article (D2) dans l'ordre proposé : celle du sens de la pièce d'abord (achat : unité d'achat ; stock :
 * unité de stock ; vente : unité de vente, T1223a lot 10), puis vente, achat, stock et unités déclarées ; [{ unite,
 * role (VENTE | ACHAT | STOCK | AUTRE), ratio (Dec, null sans correspondance calculable) }], sans doublon. Ouvrage,
 * ensemble… : [].
 */
export function unitesArticle(e, famille = null, type = null) {
  if (!e?.unite_stock || TYPES_SANS_UNITES.includes(e.type)) return [];
  const vues = new Map();
  const ajouter = (unite, role) => { if (unite && !vues.has(unite)) vues.set(unite, { unite, role, ratio: ratioOuNul(e, unite) }); };
  if (enUniteStock(famille, type)) ajouter(e.unite_stock, 'STOCK');
  else if (estFamilleAchat(famille)) ajouter(e.unite_achat, 'ACHAT');
  ajouter(e.unite_vente, 'VENTE');
  ajouter(e.unite_achat, 'ACHAT');
  ajouter(e.unite_stock, 'STOCK');
  for (const u of e.unites ?? []) ajouter(u.unite, 'AUTRE');
  return [...vues.values()];
}

/**
 * Conversion des prix d'une ligne liée à un article quand son unité passe de `avant` à `apres` (D3) : null sans
 * correspondance (une des deux unités non déclarée) ou sans changement ; sinon { facteur (Dec : 1 après = facteur
 * avant), pa, pv (PV fixe seulement, sinon null : il se recalcule), qte (même quantité physique), ratio (lien) }.
 */
export function conversionUnite(e, ligne, avant, apres) {
  if (!avant || !apres || avant === apres) return null;
  const rAvant = ratioOuNul(e, avant);
  const rApres = ratioOuNul(e, apres);
  if (!rAvant || !rApres || unitesArticle(e).length === 0) return null;
  const facteur = rApres.div(rAvant);
  const fois = (v) => (v === null || v === undefined || v === '' ? null : nombre(D(v).times(facteur)));
  const divise = (v) => (v === null || v === undefined || v === '' ? null : nombre(D(v).div(facteur)));
  return {
    facteur, ratio: S(rApres),
    pa: fois(ligne.lig_pa), pv: ligne.lig_pv_fixe ? fois(ligne.lig_pv) : null, qte: divise(ligne.lig_qte),
  };
}

/** Valeurs d'une ligne pour un article, dans le sens de la pièce (famille du type de document). */
export function valeursArticle(e, bibDocument, proprietes = {}, famille = null, type = null) {
  const { ratio: r, ...p } = prixArticle(e, famille, null, type);
  return {
    ...p, ...techniquesLigne(e), lig_code: codeAppel(e, bibDocument), lig_art_id: e.id, lig_nat_id: e.nat_id ?? null, lig_libelle_html: e.libelle_html,
    lig_proprietes: { ...proprietes, element: lien(e, { unite: p.lig_unt_code, ratio: r }) },
  };
}

/** Valeurs d'une ligne de pied pour un poste de la bibliothèque ; taux : taux de TVA du document (code du poste → taux). */
export function valeursPoste(e, bibDocument, taux = []) {
  const p = e.poste ?? {};
  const mode = p.mode ?? 'M';
  return {
    lig_code: codeAppel(e, bibDocument), lig_art_id: e.id, lig_libelle_html: e.libelle_html,
    lig_pied_mode: mode, lig_pied_base: mode === 'M' || !p.base || p.base === 'CUMUL' ? null : p.base,
    lig_pied_sens: p.sens === 'AJOUT' ? 1 : -1, lig_pied_valeur: nombre(p.valeur), lig_pied_retenue: p.retenue === true,
    lig_cpt_code: p.compte || null, ...(p.tva ? { lig_tva_id: taux.find((t) => t.ttv_code === p.tva)?.ttv_id ?? null } : {}),
    lig_proprietes: { element: lien(e), ...(p.genre ? { genre_poste: p.genre } : {}) },
  };
}

/**
 * Mode de calcul des ouvrages d'une composition posé sur leurs lignes (D ou V, T1223d) : le prix du document est celui de
 * la bibliothèque, quel que soit le mode du document. Hors vente (prix = PA) : mode du document.
 */
function poserMode(lignes, mode, famille) {
  if (!estVente(famille)) return lignes;
  for (const l of lignes) {
    if (l.lig_tyl_id === TL.OUVRAGE) l.lig_mode_calcul_ouvrage = l.lig_mode_calcul_ouvrage || modeComposition(mode);
  }
  return lignes;
}

/** Mode d'une composition reporté sur une ligne : V sans mode (comme le calcul de la bibliothèque), null en bordereau. */
const modeComposition = (mode) => (mode === 'B' ? null : mode || 'V');

/** Contenu à insérer pour un ouvrage (format du presse-papiers) : la racine reçoit l'appel, les composantes suivent. */
export function contenuOuvrage(e, bibDocument, { quantite = 1, famille = null } = {}) {
  const c = e.composition ?? { lignes: [] };
  const lignes = poserMode(structuredClone(c.lignes ?? []).map((l) => ({ ...l, lig_origine_id: null })), c.mode, famille);
  const racine = lignes.find((l) => l.lig_parent_id === null && l.lig_tyl_id === TL.OUVRAGE);
  if (!racine) return null;
  Object.assign(racine, {
    ...techniquesLigne(e),
    lig_code: codeAppel(e, bibDocument), lig_art_id: e.id, lig_nat_id: e.nat_id ?? null, lig_libelle_html: e.libelle_html, lig_unt_code: e.unite_stock,
    lig_qte: quantite, lig_coef_fg: nombre(e.coef_fg ?? 1), lig_coef_benef: nombre(e.coef_benef ?? 1), lig_coef_remise: nombre(e.coef_remise ?? 1),
    // PV fixe de l'ouvrage de la bibliothèque : imposé à la ligne (sinon, prix de la composition).
    lig_pv_fixe: e.pv_fixe === true || e.pv_fixe === 'true', ...(e.pv_fixe === true || e.pv_fixe === 'true' ? { lig_pv: nombre(e.pv) } : {}),
    lig_precision_pv: precisionPv(e.pv),
    lig_proprietes: { ...(racine.lig_proprietes ?? {}), element: lien(e, { unite: e.unite_stock }) },
  });
  return { racines: [racine.lig_id], lignes, metres: structuredClone(c.metres ?? []), variables: structuredClone(c.variables ?? []) };
}

/**
 * Contenu à insérer pour un ensemble (structure réutilisable) : la tranche racine (titre) reçoit l'appel et le lien vers
 * l'élément ; ses lignes (vendues, options, variantes), métrés (celui de la tranche compris) et variables de tranche
 * suivent. `quantite` (quantité saisie sur la ligne d'appel) : posée sur la tranche, qui multiplie ses lignes (une
 * tranche dont la quantité vient de son métré la garde).
 */
export function contenuEnsemble(e, bibDocument, { quantite = null, famille = null } = {}) {
  const c = e.composition ?? { lignes: [] };
  const lignes = poserMode(structuredClone(c.lignes ?? []).map((l) => ({ ...l, lig_origine_id: null })), c.mode, famille);
  const racine = lignes.find((l) => l.lig_parent_id === null && l.lig_tyl_id === TL.TITRE);
  if (!racine) return null;
  // Le libellé de la tranche est celui de la composition (il peut citer les paramètres : {{$largeur}}…).
  Object.assign(racine, {
    lig_code: codeAppel(e, bibDocument), lig_art_id: e.id, lig_nat_id: e.nat_id ?? null, lig_libelle_html: racine.lig_libelle_html || e.libelle_html,
    lig_proprietes: { ...(racine.lig_proprietes ?? {}), element: lien(e) },
  });
  if (quantite !== null && quantite !== undefined && quantite !== '' && (racine.lig_qte_source ?? 'S') !== 'M') racine.lig_qte = quantite;
  return { racines: [racine.lig_id], lignes, metres: structuredClone(c.metres ?? []), variables: structuredClone(c.variables ?? []) };
}

/** Ligne sans contenu saisi (le code vient d'y être tapé) : elle peut être remplacée. */
/** Contenu d'un texte de la bibliothèque : une ligne de texte avec son libellé (sans prix), liée à l'élément. */
function contenuTexte(ed, e, bib) {
  const ligne = {
    ...ed.nouvelleLigne(1, TL.TEXTE, ed.saisie.document.ent_id), lig_code: codeAppel(e, bib), lig_libelle_html: e.libelle_html,
    lig_proprietes: { element: lien(e) },
  };
  return { racines: [1], lignes: [ligne], metres: [], variables: [] };
}

const ligneVide = (l) => !l.lig_libelle_html && (l.lig_pa === null || l.lig_pa === undefined) && !l.lig_art_id;

export class AppelBibliotheque {
  /**
   * fournisseur : FournisseurBibliotheque… ; editeur() : éditeur courant ; bibliotheque() : code de la bibliothèque du
   * document (null : bibliothèque par défaut) ; message(texte, niveau).
   */
  constructor({ fournisseur, editeur, bibliotheque = () => null, message = () => {}, postes = true }) {
    this.postes = postes;
    this.fournisseur = fournisseur;
    this.editeur = editeur;
    this.bibliotheque = bibliotheque;
    this.message = message;
  }

  /** Bibliothèque du document, ou la bibliothèque par défaut (codes d'appel sans préfixe). */
  async bibDocument() {
    if (this.bibliotheque()) return this.bibliotheque();
    this.bibs ??= await this.fournisseur.bibliotheques();
    return this.bibs.find((b) => b.defaut)?.code ?? null;
  }

  /** Saisie dans la colonne Code. */
  async appeler(ligId, code) {
    try {
      const e = await this.fournisseur.appelCode(code, this.bibliotheque());
      await this.deployer(ligId, e, { surLigne: true });
    } catch (x) {
      if (x.statut !== 404 && x.code !== 'INTROUVABLE') { this.message(x.message ?? String(x), 'erreur'); return; }
      // Code absent de la bibliothèque du document : élément de même code d'une autre bibliothèque (le seul : pris
      // d'office ; plusieurs : liste de ces éléments, appelés ensuite par BIB:CODE), sinon recherche.
      const memeCode = await this.memeCode(code);
      if (memeCode.length === 1) {
        await this.deployer(ligId, await this.fournisseur.element(memeCode[0].id), { surLigne: true });
        return;
      }
      // Dialogue fermé sans choix (Échap) : le code est gardé seul sur la ligne (simple information, sans élément).
      if (memeCode.length > 1) {
        this.message(texte('bibliotheque_btp.appel.plusieurs', { code }), 'avertissement');
        const choisi = await this.choisir(code, { memeCode: true });
        if (choisi) await this.deployer(ligId, await this.fournisseur.element(choisi.id), { surLigne: true });
        else this.garderCode(ligId, code);
        return;
      }
      this.message(texte('bibliotheque_btp.appel.introuvable', { code }), 'avertissement');
      if (!(await this.rechercher(ligId, code, { surLigne: true }))) this.garderCode(ligId, code);
    }
  }

  /** Code saisi conservé tel quel sur la ligne, sans appel de la bibliothèque (ligne libre). */
  garderCode(ligId, code) {
    const ed = this.editeur();
    if (!ed?.saisie.lignes.some((x) => x.lig_id === ligId)) return;
    ed.modifierLigne(ligId, 'lig_code', code);
    this.message(texte('bibliotheque_btp.appel.code_libre', { code }), 'info');
  }

  /** Éléments de toutes les bibliothèques dont le code est celui saisi (sans préfixe de bibliothèque, casse ignorée). */
  async memeCode(code) {
    const c = String(code ?? '').trim();
    if (!c || c.includes(':')) return [];
    const cle = c.toLocaleLowerCase('fr');
    return (await this.fournisseur.rechercher({ recherche: c, type: null }).catch(() => []))
      .filter((e) => String(e.code ?? '').toLocaleLowerCase('fr') === cle);
  }

  /** F3 : recherche puis déploiement de l'élément choisi (après la ligne courante, ou à sa place si elle est vide) ; rend le choix (null : aucun). */
  async rechercher(ligId, cherche = '', { surLigne = false } = {}) {
    const choisi = await this.choisir(cherche);
    if (choisi) await this.deployer(ligId, await this.fournisseur.element(choisi.id), { surLigne });
    return choisi;
  }

  /**
   * surLigne : le code a été saisi sur cette ligne (elle reçoit l'article, ou l'ouvrage la remplace) ; sinon l'élément
   * est inséré après elle, sauf si elle est vide.
   */
  async deployer(ligId, e, { surLigne = false } = {}) {
    const ed = this.editeur();
    const bib = await this.bibDocument();
    const l = ed.saisie.lignes.find((x) => x.lig_id === ligId) ?? null;
    const aEnfants = l && ed.saisie.lignes.some((x) => x.lig_parent_id === ligId);
    const surPlace = Boolean(l) && !aEnfants && (ligneVide(l) || (surLigne && l.lig_tyl_id === TL.ELEMENT));
    if (e.type === 'POSTE_PIED') {
      this.deployerPoste(ligId, e, bib, { surLigne });
      return;
    }
    if (e.type === 'TEXTE') {
      ed.insererContenu(contenuTexte(ed, e, bib), ligId, texte('bibliotheque_btp.appel.etapes.TEXTE', { code: e.code }), { remplacer: Boolean(l) && !aEnfants && ligneVide(l) });
    } else if (e.type === 'ENSEMBLE') {
      // Ensemble : sa tranche et ses lignes, après la ligne (ou à sa place si elle est vide).
      const contenu = contenuEnsemble(e, bib, { quantite: surPlace && l.lig_qte ? l.lig_qte : null, famille: familleDe(ed) });
      if (!contenu) { this.message(texte('bibliotheque_btp.appel.sans_tranche', { code: e.code }), 'avertissement'); return; }
      ed.insererContenu(contenu, ligId, texte('bibliotheque_btp.appel.etapes.ENSEMBLE', { code: e.code }), { remplacer: surPlace && ligneVide(l) });
    } else if (e.type === 'OUVRAGE') {
      const contenu = contenuOuvrage(e, bib, { quantite: surPlace && l.lig_qte ? l.lig_qte : 1, famille: familleDe(ed) });
      if (!contenu) { this.message(texte('bibliotheque_btp.appel.sans_composition', { code: e.code }), 'avertissement'); return; }
      ed.insererContenu(contenu, ligId, texte('bibliotheque_btp.appel.etapes.OUVRAGE', { code: e.code }), { remplacer: surPlace });
    } else if (surPlace) {
      // Article sur la ligne où le code est saisi : quantité, position et métré conservés.
      ed.magasin.modifier((d) => {
        const x = d.lignes.find((y) => y.lig_id === ligId);
        Object.assign(x, valeursArticle(e, bib, x.lig_proprietes ?? {}, familleDe(ed), typeDe(ed)));
        x.lig_tyl_id = TL.ELEMENT;
        if ((x.lig_qte === null || x.lig_qte === undefined) && x.lig_qte_source !== 'M') x.lig_qte = 1;
        ed.regles.appliquerContexte(d, ligId, ed.definition.taux_tva);
      }, texte('bibliotheque_btp.appel.etapes.ARTICLE', { code: e.code }));
    } else {
      const ligne = { ...ed.nouvelleLigne(1, TL.ELEMENT, ed.saisie.document.ent_id), ...valeursArticle(e, bib, {}, familleDe(ed), typeDe(ed)), lig_qte: 1 };
      ed.insererContenu({ racines: [1], lignes: [ligne], metres: [], variables: [] }, ligId, texte('bibliotheque_btp.appel.etapes.ARTICLE', { code: e.code }));
    }
    this.message(`${codeAppel(e, bib)} – ${e.libelle ?? ''}`.slice(0, 120));
  }

  /**
   * Poste de pied : la ligne de pied du même niveau où le code est saisi le reçoit ; sinon une ligne de pied est ajoutée
   * dans le pied de la portée (section racine de la ligne pour un poste HT d'un document à sections, sinon la racine).
   */
  deployerPoste(ligId, e, bib, { surLigne = false } = {}) {
    const ed = this.editeur();
    if (!this.postes || !ed.insererPoste) { this.message(texte('bibliotheque_btp.appel.poste_hors_pied', { code: e.code }), 'avertissement'); return; }
    const taux = ed.definition.taux_tva ?? [];
    const valeurs = valeursPoste(e, bib, taux);
    const cle = e.poste?.niveau === 'TTC' ? 'TTC' : 'HT';
    const type = cle === 'HT' ? TL.PIED_HT : TL.PIED_TTC;
    const lignes = ed.saisie.lignes;
    const l = lignes.find((x) => x.lig_id === ligId) ?? null;
    if (l && surLigne && l.lig_tyl_id === type) {
      ed.magasin.modifier((d) => {
        const x = d.lignes.find((y) => y.lig_id === ligId);
        Object.assign(x, valeurs, { lig_proprietes: { ...(x.lig_proprietes ?? {}), ...valeurs.lig_proprietes } });
        ed.regles.appliquerContexte(d, ligId, taux);
      }, texte('bibliotheque_btp.appel.etapes.POSTE_PIED', { code: e.code }));
    } else {
      let section = null;
      const vide = ed.groupesVides?.get(ligId);
      if (vide) section = vide.cle === cle ? vide.section : null;
      else if (cle === 'HT') {
        const parId = new Map(lignes.map((x) => [x.lig_id, x]));
        let x = l;
        while (x && x.lig_parent_id !== null) x = parId.get(x.lig_parent_id);
        if (x?.lig_tyl_id === TL.SECTION) section = x.lig_id;
        else if (lignes.some((y) => y.lig_parent_id === null && y.lig_tyl_id === TL.SECTION)) {
          this.message(texte('bibliotheque_btp.appel.poste_section'), 'avertissement');
          return;
        }
      }
      const id = ed.insererPoste({ cle, section }, valeurs);
      ed.grille?.selectionner(id);
    }
    this.message(`${codeAppel(e, bib)} – ${e.libelle ?? ''} ${texte('bibliotheque_btp.appel.poste_insere', { niveau: cle })}`.slice(0, 120));
  }

  /** Contenu à insérer pour un élément (format du presse-papiers) : article, ouvrage ou ensemble. */
  contenuElement(e, bib) {
    const ed = this.editeur();
    if (e.type === 'OUVRAGE') return contenuOuvrage(e, bib, { famille: familleDe(ed) });
    if (e.type === 'ENSEMBLE') return contenuEnsemble(e, bib, { famille: familleDe(ed) });
    if (e.type === 'TEXTE') return contenuTexte(ed, e, bib);
    const ligne = { ...ed.nouvelleLigne(1, TL.ELEMENT, ed.saisie.document.ent_id), ...valeursArticle(e, bib, {}, familleDe(ed), typeDe(ed)), lig_qte: 1 };
    return { racines: [1], lignes: [ligne], metres: [], variables: [] };
  }

  /**
   * Éléments glissés depuis la fenêtre de la bibliothèque (un ou plusieurs, dans l'ordre de la liste), déposés avant
   * ou après une ligne (même niveau) ou dans une ligne (composante d'un ouvrage, fin d'une tranche) : une seule étape
   * d'annulation. Les éléments doivent venir de la même société (même base).
   */
  async deposer(donnees, refId, position) {
    try {
      const liste = Array.isArray(donnees) ? donnees : [donnees];
      if (liste.some((d) => d.societe && d.societe !== location.host)) {
        this.message(texte('bibliotheque_btp.appel.autre_societe'), 'avertissement');
        return;
      }
      const ed = this.editeur();
      const bib = await this.bibDocument();
      const tous = await Promise.all(liste.map((d) => this.fournisseur.element(d.id)));
      // Postes de pied : ajoutés dans le pied (portée de la ligne de dépôt), à part du contenu inséré.
      for (const e of tous.filter((x) => x.type === 'POSTE_PIED')) this.deployerPoste(refId, e, bib);
      const elements = tous.filter((x) => x.type !== 'POSTE_PIED');
      if (!elements.length) return;
      // Contenus renumérotés à la suite (identifiants temporaires distincts), puis réunis.
      const total = { racines: [], lignes: [], metres: [], variables: [] };
      let suivant = -1;
      const ignores = [];
      for (const e of elements) {
        const contenu = this.contenuElement(e, bib);
        if (!contenu) { ignores.push(e.code); continue; }
        const copie = ed.pressePapiers.renumeroter(contenu, suivant);
        for (const l of copie.lignes) l.lig_origine_id = null;
        for (const k of Object.keys(total)) total[k].push(...(copie[k] ?? []));
        const ids = [...copie.lignes.map((l) => l.lig_id), ...(copie.metres ?? []).map((m) => m.mtr_id),
          ...(copie.variables ?? []).map((v) => v.var_id)];
        suivant = Math.min(suivant, ...ids) - 1;
      }
      if (ignores.length) this.message(texte('bibliotheque_btp.appel.ignores', { codes: ignores.join(', ') }), 'avertissement');
      if (!total.racines.length) return;
      const libelle = elements.length > 1 ? texte('bibliotheque_btp.appel.glisses', { nombre: elements.length }) : texte('bibliotheque_btp.appel.glisse', { code: elements[0].code });
      const id = ed.insererContenu(total, refId, libelle, { position });
      if (id !== null) {
        this.message(elements.length > 1 ? texte('bibliotheque_btp.appel.inseres', { nombre: total.racines.length }) : texte('bibliotheque_btp.appel.insere', { element: `${codeAppel(elements[0], bib)} – ${elements[0].libelle ?? ''}` }).slice(0, 120));
      }
    } catch (x) {
      this.message(x.message ?? String(x), 'erreur');
    }
  }


  /**
   * Reprend les prix et les données techniques de la bibliothèque (articles) pour les lignes choisies ; quantités et
   * libellés conservés. Ouvrage d'une vente : mode de calcul et coefficients de la bibliothèque, composantes gardées.
   */
  async actualiser(ids) {
    const ed = this.editeur();
    // Ouvrage : ses composantes liées à la bibliothèque sont actualisées avec lui (B1226A-G2 : avant, seuls mode et
    // coefficients changeaient, le prix restait celui des anciennes composantes).
    const demandes = new Set(ids);
    for (let n = -1; n !== demandes.size;) {
      n = demandes.size;
      for (const l of ed.saisie.lignes) if (l.lig_parent_id !== null && l.lig_parent_id !== undefined && demandes.has(l.lig_parent_id)) demandes.add(l.lig_id);
    }
    ids = [...demandes];
    const lignes = ed.saisie.lignes.filter((l) => ids.includes(l.lig_id) && l.lig_art_id
      && (l.lig_tyl_id === TL.ELEMENT || (l.lig_tyl_id === TL.OUVRAGE && estVente(familleDe(ed)))));
    if (!lignes.length) { this.message(texte('bibliotheque_btp.appel.sans_article'), 'avertissement'); return; }
    const elements = new Map();
    for (const l of lignes) {
      try { elements.set(l.lig_id, await this.fournisseur.element(l.lig_art_id)); } catch { /* élément supprimé */ }
    }
    ed.magasin.modifier((d) => {
      for (const [id, e] of elements) {
        const x = d.lignes.find((y) => y.lig_id === id);
        if (x.lig_tyl_id === TL.OUVRAGE) {
          Object.assign(x, { lig_mode_calcul_ouvrage: modeComposition(e.composition?.mode), lig_coef_fg: nombre(e.coef_fg ?? 1), lig_coef_benef: nombre(e.coef_benef ?? 1), lig_precision_pv: Math.max(x.lig_precision_pv ?? 2, precisionPv(e.pv)) });
          continue;
        }
        // Unité de la ligne gardée quand l'article la connaît (T1223a, lot 10).
        const { ratio: r, ...p } = prixArticle(e, familleDe(ed), x.lig_unt_code, typeDe(ed));
        // Précision du PV : jamais réduite (elle a pu être choisie sur la ligne).
        Object.assign(x, p, techniquesLigne(e), { lig_precision_pv: Math.max(x.lig_precision_pv ?? 2, p.lig_precision_pv), lig_proprietes: { ...(x.lig_proprietes ?? {}), element: lien(e, { unite: p.lig_unt_code, ratio: r }) } });
      }
    }, texte('bibliotheque_btp.appel.etape_prix'));
    this.message(texte('bibliotheque_btp.appel.actualisees', { nombre: elements.size }), 'succes');
  }

  /**
   * Validation d'un article provisoire : choix de la famille (levée du provisoire) ou fusion avec un article existant
   * (choisi par la recherche) ; true si l'article a été validé ou fusionné. Droit refusé : message du serveur.
   */
  async validerProvisoire(e) {
    try {
      const detail = await this.fournisseur.element(e.id);
      const familles = await this.fournisseur.familles(detail.bib_id);
      const famille = creerCombo({ options: familles.map((f) => ({ valeur: f.id, libelle: f.libelle, detail: f.code })), valeur: '', vide: false });
      const choix = await ouvrirDialogue({
        titre: texte('bibliotheque_btp.provisoire.titre', { code: e.code }),
        message: texte('bibliotheque_btp.provisoire.message'),
        boutons: [
          { libelle: texte('bibliotheque_btp.provisoire.valider'), principal: true, valeur: () => 'VALIDER' },
          { libelle: texte('bibliotheque_btp.provisoire.fusionner'), valeur: 'FUSIONNER' },
          { libelle: texte('commun.annuler'), valeur: null },
        ],
        construire: (d) => d.querySelector('.dialogue-corps').append(famille),
      });
      if (choix === 'VALIDER') {
        if (!famille.valeurCombo) { await alerter(texte('bibliotheque_btp.provisoire.famille_obligatoire')); return false; }
        await validerArticleProvisoire(this.fournisseur, e.id, Number(famille.valeurCombo));
        this.message(texte('bibliotheque_btp.provisoire.valide', { code: e.code }));
        return true;
      }
      if (choix === 'FUSIONNER') {
        const cible = await this.choisir('', { type: e.type });
        if (!cible || cible.id === e.id) return false;
        if (!(await confirmer(texte('bibliotheque_btp.provisoire.confirmer_fusion', { code: e.code, cible: cible.code })))) return false;
        await fusionnerArticleProvisoire(this.fournisseur, e.id, cible.id);
        this.message(texte('bibliotheque_btp.provisoire.fusionne', { code: e.code, cible: cible.code }));
        return true;
      }
    } catch (x) {
      this.message(x.message ?? String(x), 'erreur');
    }
    return false;
  }

  /**
   * Dialogue de recherche (tous types, toutes bibliothèques ; `type` présélectionné ; `memeCode` : seulement les
   * éléments dont le code est le texte cherché) ; résout avec l'élément choisi ou null.
   */
  choisir(cherche = '', { type = '', memeCode = false } = {}) {
    return new Promise((resoudre) => {
      const fond = document.createElement('dialog');
      fond.className = 'fiche-dialogue-fond dialogue-plein';
      fond.setAttribute('aria-label', texte('bibliotheque_btp.appel.titre'));
      fond.innerHTML = `<section class="fiche-dialogue element-recherche">
        <header><h2>${iconeHtml('bibliotheque_btp_page')} ${texteHtml('bibliotheque_btp.appel.titre')}</h2><button type="button" data-fermer title="${texteHtml('commun.fermer_echap')}">${iconeHtml('retirer')}</button></header>
        <div class="element-recherche-barre"><input type="search" placeholder="${texteHtml('bibliotheque_btp.appel.recherche')}" value="${echapper(cherche)}">
          <select data-type><option value="">${texteHtml('bibliotheque_btp.appel.types.tous')}</option>${['ARTICLE', 'OUVRAGE', 'ENSEMBLE', 'POSTE_PIED', 'TEXTE'].map((t) => `<option value="${t}">${texteHtml(`bibliotheque_btp.appel.types.${t}`)}</option>`).join('')}</select></div>
        <div class="element-resultats"></div>
        <p class="aide">${texteHtml('bibliotheque_btp.appel.aide')}</p></section>`;
      ouvrirModale(fond, () => fermer());
      fond.querySelector('[data-type]').value = type;
      const entree = fond.querySelector('input');
      const zone = fond.querySelector('.element-resultats');
      let resultats = [];
      let actif = 0;
      const fermer = (e) => { fond.remove(); resoudre(e ?? null); };
      const surligner = () => zone.querySelectorAll('tr[data-i]').forEach((tr) => tr.classList.toggle('actif', Number(tr.dataset.i) === actif));
      // Seule la dernière recherche demandée compte : une réponse plus lente ne remplace pas la suivante.
      let demande = 0;
      let enCours = null;
      let minuterie = null;
      const chercher = () => {
        clearTimeout(minuterie);
        minuterie = null;
        enCours = lire();
        return enCours;
      };
      const lire = async () => {
        demande += 1;
        const numero = demande;
        const lus = await this.fournisseur.rechercher({ recherche: entree.value, type: fond.querySelector('[data-type]').value || null });
        if (numero !== demande) { await enCours; return; }
        resultats = lus;
        // Même code dans plusieurs bibliothèques : tant que le texte cherché est ce code, seuls ses éléments sont listés.
        const cle = cherche.trim().toLocaleLowerCase('fr');
        if (memeCode && entree.value.trim().toLocaleLowerCase('fr') === cle) resultats = resultats.filter((e) => String(e.code ?? '').toLocaleLowerCase('fr') === cle);
        actif = 0;
        zone.innerHTML = resultats.length ? `<table class="bib-table"><thead><tr><th></th><th>${texteHtml('commun.code')}</th><th>${texteHtml('commun.libelle')}</th><th>${texteHtml('bibliotheque_btp.appel.colonnes.unite')}</th><th>${texteHtml('analyse_btp.valeurs.pa')}</th><th>${texteHtml('bibliotheque_btp.appel.colonnes.pv_net')}</th></tr></thead><tbody>
          ${resultats.map((e, i) => `<tr data-i="${i}"><td>${iconeHtml(['OUVRAGE', 'ENSEMBLE', 'POSTE_PIED', 'TEXTE'].includes(e.type) ? `bibliotheque_btp_${e.type}` : 'bibliotheque_btp_ARTICLE')}</td><td><b>${echapper(e.bib_code)}:${echapper(e.code)}</b> ${pastilleProvisoire(e)}${estProvisoire(e) ? ` <button type="button" class="discret" data-valider="${i}">${texteHtml('bibliotheque_btp.provisoire.valider')}</button>` : ''}</td><td>${echapper(e.libelle ?? '')}</td>
            <td>${echapper(e.unite_stock)}</td><td class="nombre">${prix(e.pa)}</td><td class="nombre">${prix(e.pv_net)}</td></tr>`).join('')}</tbody></table>`
          : `<p class="aide">${texteHtml('bibliotheque_btp.appel.aucun')}</p>`;
        surligner();
      };
      entree.addEventListener('input', () => { clearTimeout(minuterie); minuterie = setTimeout(chercher, 250); });
      fond.querySelector('[data-type]').addEventListener('change', chercher);
      fond.querySelector('[data-fermer]').addEventListener('click', () => fermer());
      zone.addEventListener('click', async (e) => {
        const bouton = e.target.closest('[data-valider]');
        if (!bouton) return;
        e.stopPropagation();
        if (await this.validerProvisoire(resultats[Number(bouton.dataset.valider)])) chercher();
      });
      zone.addEventListener('click', (e) => { const tr = e.target.closest('tr[data-i]'); if (tr) { actif = Number(tr.dataset.i); surligner(); } });
      zone.addEventListener('dblclick', (e) => { const tr = e.target.closest('tr[data-i]'); if (tr) fermer(resultats[Number(tr.dataset.i)]); });
      fond.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          actif = Math.min(Math.max(actif + (e.key === 'ArrowDown' ? 1 : -1), 0), Math.max(resultats.length - 1, 0));
          surligner();
          zone.querySelector('tr.actif')?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter' && !e.isComposing && !e.target.closest('button')) {
          e.preventDefault();
          // Entrée tapée avant la fin de la recherche : elle attend les résultats du texte affiché.
          Promise.resolve(minuterie ? chercher() : enCours).catch(() => {}).then(() => { if (fond.isConnected && resultats[actif]) fermer(resultats[actif]); });
        }
      });
      entree.focus();
      chercher();
    });
  }
}
