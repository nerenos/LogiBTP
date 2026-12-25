import { FournisseurBibliothequeApi } from '@logibtp/bibliotheque';
import { arr6, D, S } from '@logibtp/socle';
import { calculerDocument, TL } from '../../calcul/index.js';
import { ENTETES } from '../api.js';
import { DEFINITION_DEMO } from '../demo.js';
import { texte } from '@logibtp/socle/dictionnaire';
import { pastille } from '../pastilles.js';

// Bibliothèque du cœur : fournisseur (API), calcul des ouvrages par le moteur de devis BTP
// (composition : lignes, métrés, variables), colonnes de la liste dérivées des fiches.

/** Entête minimale du document de calcul d'une composition d'ouvrage. */
export const documentComposition = (mode = 'V') => ({
  // ent_modele COMPOSITION : vue de colonnes propre à la composition (mémorisée à part de celle des devis).
  ent_id: 0, ent_tyd_id: 1, ent_numero: 'OUVRAGE', ent_objet: 'Composition', ent_std_id: 1, ent_tiers_id: 1, ent_mode_calcul_ouvrage: mode, ent_modele: 'COMPOSITION',
  ent_precision_montant: 2, ent_version: 1, ent_num_format: { separateur: '.', niveaux: [{ style: '1' }, { style: '1' }, { style: '1' }] }, ent_proprietes: {},
});

/** Ligne racine (ouvrage) d'une composition. */
export const racineComposition = (lignes) => lignes.find((l) => l.lig_parent_id === null && l.lig_tyl_id === TL.OUVRAGE) ?? null;

/** Ligne racine (tranche) d'un ensemble : structure de lignes vendues, en option ou en variante. */
export const racineEnsemble = (lignes) => lignes.find((l) => l.lig_parent_id === null && l.lig_tyl_id === TL.TITRE) ?? null;

/**
 * Composantes d'un ouvrage que son prix ne compte pas (T1223d, S7-7) : `horsOuvrage`, lignes saisies au même niveau que la
 * ligne de l'ouvrage au lieu de dessous ; `vide`, aucune ligne sous l'ouvrage. Une ligne vierge ne compte pas.
 */
export function controlerComposition(composition) {
  const lignes = composition?.lignes ?? [];
  const racine = racineComposition(lignes);
  if (!racine) return { horsOuvrage: 0, vide: false };
  const saisie = (l) => Boolean(l.lig_code || l.lig_libelle_html || Number(l.lig_pa) || Number(l.lig_pv));
  return {
    horsOuvrage: lignes.filter((l) => l !== racine && l.lig_parent_id === null && saisie(l)).length,
    vide: !lignes.some((l) => l.lig_parent_id === racine.lig_id && saisie(l)),
  };
}

/** Élément composé (ouvrage ou ensemble) : son prix vient de sa composition. */
export const estCompose = (type) => type === 'OUVRAGE' || type === 'ENSEMBLE';

/**
 * Prix d'un ouvrage par unité : la racine (quantité 1, coefficients de l'élément en mode déboursé) est calculée par le
 * moteur de devis ; PA = montant PA de la racine, PR et PV unitaires, PV net = PV × remise. PV fixe de l'ouvrage : imposé à
 * la racine (ventilé sur la composition selon son mode, gardé tel quel en bordereau B), coefficient de bénéfice déduit
 * (PV / PR). Même calcul côté serveur (ElementsBibliotheque.CalculerOuvrage, MoteurDevisBtp).
 */
export function calculerOuvrage(composition, { coef_fg = 1, coef_benef = 1, coef_remise = 1, pv_fixe = false, pv = null } = {}) {
  const lignes = composition?.lignes ?? [];
  if (!racineComposition(lignes)) return racineEnsemble(lignes) ? calculerEnsemble(composition) : { pa: null, pr: null, pv: null, pv_net: null, resultat: null };
  const fixe = (pv_fixe === true || pv_fixe === 'true') && D(pv) !== null;
  const prixFixe = fixe ? { lig_pv_fixe: true, lig_pv: Number(pv) } : { lig_pv_fixe: false };
  const entree = {
    document: documentComposition(composition.mode),
    lignes: lignes.map((l) => (l === racineComposition(lignes) ? { ...l, lig_qte: 1, lig_coef_fg: Number(coef_fg), lig_coef_benef: Number(coef_benef), ...prixFixe } : l)),
    taux_tva: DEFINITION_DEMO.taux_tva, entites: {}, options: {},
    metres: composition.metres ?? [], variables: composition.variables ?? [],
  };
  const resultat = calculerDocument(entree);
  const r = racineComposition(resultat.lignes);
  const prix = D(r.lig_pv);
  const pr = arr6(D(r.lig_pr) ?? D(0));
  return {
    pa: S(arr6(D(r.lig_montant_pa) ?? D(0))), pr: S(pr), pv: S(arr6(prix ?? D(0))),
    pv_net: S(arr6((prix ?? D(0)).times(D(coef_remise) ?? D(1)))), resultat,
    ...(fixe && !pr.isZero() ? { coef_benef: S(arr6(D(prix ?? 0).div(pr))) } : {}),
  };
}

/**
 * Prix d'un ensemble : totaux de sa tranche racine calculés par le moteur de devis (lignes vendues seulement : options,
 * variantes et lignes pour mémoire hors total), pour une unité si la tranche a une quantité ; chaque ligne garde ses
 * coefficients. Même calcul côté serveur
 * (ElementsBibliotheque.CalculerOuvrage).
 */
export function calculerEnsemble(composition) {
  const lignes = composition?.lignes ?? [];
  if (!racineEnsemble(lignes)) return { pa: null, pr: null, pv: null, pv_net: null, resultat: null };
  const resultat = calculerDocument({
    document: documentComposition(composition.mode), lignes, taux_tva: DEFINITION_DEMO.taux_tva, entites: {}, options: {},
    metres: composition.metres ?? [], variables: composition.variables ?? [],
  });
  const r = racineEnsemble(resultat.lignes);
  // Tranche à quantité (saisie ou métré) : prix pour une unité de l'ensemble.
  const q = D(r.lig_qte_totale);
  const unite = (v) => S(arr6(q === null || q.isZero() ? D(v) ?? D(0) : (D(v) ?? D(0)).div(q)));
  const pv = unite(r.lig_montant_ht);
  return { pa: unite(r.lig_montant_pa), pr: unite(r.lig_montant_pr), pv, pv_net: pv, resultat };
}

export const creerFournisseurBibliotheque = () => new FournisseurBibliothequeApi({ base: '/api/bibliotheque', entetes: ENTETES });

/** Article provisoire (créé par un agent ou un outil, en attente de validation ou de fusion). */
export const estProvisoire = (e) => e?.provisoire === true;

/** Pastille « provisoire » d'un élément (chaîne vide pour un élément validé). */
export const pastilleProvisoire = (e) => (estProvisoire(e) ? pastille(texte('bibliotheque_btp.provisoire.pastille'), 'attention', { titre: texte('bibliotheque_btp.provisoire.aide') }) : '');

/** Validation : lève le provisoire, famille choisie ici (famille de la bibliothèque de l'article). */
export const validerArticleProvisoire = (fournisseur, id, famId) => fournisseur.validerProvisoire(id, { fam_id: famId });

/** Fusion dans un article existant : les références de l'application sont reportées sur la cible. */
export const fusionnerArticleProvisoire = (fournisseur, id, cibleId) => fournisseur.fusionnerProvisoire(id, { cible_id: cibleId });
