import { texte, texteHtml, icone, iconeHtml } from '@logibtp/socle/dictionnaire';
import { CFG_LIGNES as C, parId, ancetres, descendants, formatDate, formatNombre, formatLibre, lireNombre, echapper, ouvrirDialogue, confirmer, alerter } from '@logibtp/socle/ui';
import {
  EditeurDocument, ReglesDocument, PressePapiers, correspondance, modifierColonne, insererColonnes,
} from '@logibtp/document/ui';
import { estFamilleAchat, FAMILLE_DOCUMENT } from '@logibtp/document';
import { provenanceLigne } from './documents/provenance.js';
import { ETAPE_TRANSFORMATION } from './codes.js';
import { texteSolde } from './documents/solde-commande.js';
import { recuValide } from './documents/receptions.js';
import { DictionnaireMetre } from '@logibtp/metre/ui';
import { scriptDepuisDefinitions } from '@logibtp/metre';
import { calculerDocument, TL, estChiffree, natureObligatoire } from '../calcul/index.js';
import { FONCTIONS_BTP } from '../calcul/fonctions-btp.js';
import { paPoseParMoteur } from '../calcul/marge.js';
import { compteLigne, libelleCompte, relationTiers, tvaAutoliqueeParDefaut } from './comptes.js';
import { fraisRecus, bilanTranche } from './frais-annexes.js';
import { unitesArticle, conversionUnite, precisionPv } from './bibliotheque/appel.js';
import { aideQuantiteTitre } from './documents/aides-lignes.js';
import { ecartPa, SENS_ECART_PA } from './bibliotheque/ecart-pa.js';

// Spécialisation BTP de l'éditeur du module Document : moteur de devis BTP, colonnes de déboursé, PV fixe,
// lignes d'écart d'arrondi calculées, métrés et variables (module Métré). L'éditeur sert aussi d'hôte au
// panneau de métré (interface décrite dans PanneauMetre).

/** Règles BTP : coefficients hérités de l'ouvrage, exclusivité des blocages de prix, quantité saisie. */
export class ReglesBtp extends ReglesDocument {
  /** Fournie par l'éditeur : taux autoliqué des pièces d'achat d'un fournisseur intracommunautaire (null : aucun). */
  tvaAutoliquee = () => null;

  /** Titre puis taux du document d'abord (choix explicites), sinon taux autoliqué du fournisseur intracommunautaire. */
  tauxParDefaut(lignes, id, tauxTva, document = null) {
    const explicite = ancetres(C, lignes, id).find((t) => t.lig_tyl_id === TL.TITRE && t.lig_tva_id)?.lig_tva_id
      ?? (document?.ent_tva_id && tauxTva?.some((t) => t.ttv_id === document.ent_tva_id) ? document.ent_tva_id : null);
    return explicite ?? this.tvaAutoliquee() ?? super.tauxParDefaut(lignes, id, tauxTva, document);
  }

  get champsHeritesOuvrage() { return ['lig_coef_fg', 'lig_coef_benef', ...super.champsHeritesOuvrage]; }

  /** Le prorata reste sur les lignes vendues : une ligne entrée dans un ouvrage (et son contenu) repasse à 1. */
  appliquerContexte(brouillon, id, tauxTva) {
    super.appliquerContexte(brouillon, id, tauxTva);
    const lignes = brouillon.lignes;
    if (!this.ouvrageAncetre(lignes, id)) return;
    const ids = new Set([id, ...descendants(C, lignes, id)]);
    for (const l of lignes) if (ids.has(l.lig_id)) l.lig_coef_prorata = 1;
  }

  apresModification(brouillon, id, champ) {
    super.apresModification(brouillon, id, champ);
    const l = brouillon.lignes.find((x) => x.lig_id === id);
    if (!l) return;
    if (champ === 'lig_pv_fixe' && l.lig_pv_fixe) l.lig_pv_affiche_fixe = false;
    if (champ === 'lig_pv_affiche_fixe' && l.lig_pv_affiche_fixe) l.lig_pv_fixe = false;
    if (champ === 'lig_qte' && l.lig_qte_source === 'M') l.lig_qte_source = 'S';
  }
}

/**
 * Presse-papiers BTP : les métrés (scripts), les variables et les clés de ventilation des frais annexes suivent les
 * lignes copiées. Une clé est recréée sur la copie comme si elle avait été saisie sur la nouvelle ligne : clé de ligne
 * d'une ligne copiée (sa tranche de frais copiée avec elle, ou la même tranche quand on colle dans le même document sous la même tranche
 * parente),
 * clé d'élément ou de nature d'une tranche de frais copiée (ses clés de ligne vers des lignes non copiées sont perdues).
 */
export class PressePapiersBtp extends PressePapiers {
  extraireComplements(saisie, garder) {
    const metres = saisie.metres.filter((m) => garder.has(m.mtr_lig_id));
    const mids = new Set(metres.map((m) => m.mtr_id));
    return {
      metres,
      variables: saisie.variables.filter((v) => (v.var_lig_id !== null && garder.has(v.var_lig_id)) || (v.var_mtr_id !== null && mids.has(v.var_mtr_id))),
      ventilations: (saisie.ventilations ?? []).filter((k) => garder.has(k.vfr_source_lig_id) || (k.vfr_cible === 'LIGNE' && garder.has(k.vfr_lig_id))),
    };
  }

  renumeroterComplements(contenu, lignes, lig, compteur) {
    const metres = contenu.metres ?? [], variables = contenu.variables ?? [];
    const mtr = new Map();
    for (const m of metres) mtr.set(m.mtr_id, compteur.suivant());
    const vars = variables.map(() => compteur.suivant());
    contenu.lignes.forEach((source, i) => { lignes[i].lig_mtr_id = correspondance(mtr, source.lig_mtr_id); });
    return {
      metres: metres.map((m) => ({ ...structuredClone(m), mtr_id: mtr.get(m.mtr_id), mtr_lig_id: lig.get(m.mtr_lig_id) })),
      variables: variables.map((v, i) => ({
        ...structuredClone(v), var_id: vars[i], var_lig_id: correspondance(lig, v.var_lig_id), var_mtr_id: correspondance(mtr, v.var_mtr_id),
      })),
      ventilations: (contenu.ventilations ?? [])
        .filter((k) => k.vfr_cible !== 'LIGNE' || lig.has(k.vfr_lig_id))
        .map((k) => ({
          ...structuredClone(k), vfr_id: compteur.suivant(),
          vfr_source_lig_id: lig.has(k.vfr_source_lig_id) ? lig.get(k.vfr_source_lig_id) : k.vfr_source_lig_id,
          vfr_lig_id: k.vfr_cible === 'LIGNE' ? lig.get(k.vfr_lig_id) : null,
          // Tranche de frais restée dans le document d'origine : la clé ne vaut que si l'on colle dans ce document.
          _source_externe: !lig.has(k.vfr_source_lig_id),
        })),
      source_ent_id: contenu.source_ent_id ?? null,
    };
  }

  insererComplements(d, copie) {
    d.metres.push(...copie.metres);
    d.variables.push(...copie.variables.map((v) => ({ ...v, var_ent_id: d.document.ent_id })));
  }

  /**
   * Clés de ventilation, une fois les lignes placées : une clé vers une tranche de frais restée dans le document ne
   * suit la ligne que si l'on colle dans ce document et sous la même tranche parente (portée de la tranche de frais) ;
   * ailleurs la ligne revient au prorata (décision du 31/10/2026).
   */
  apresPlacement(d, copie) {
    const memeDocument = (copie.source_ent_id ?? null) === (d.document.ent_id ?? null);
    const index = parId(C, d.lignes);
    const dansPortee = (k) => {
      const source = index.get(k.vfr_source_lig_id);
      if (!memeDocument || !source) return false;
      if (k.vfr_cible !== 'LIGNE') return true;
      const portee = source.lig_parent_id ?? null;
      return portee === null || ancetres(C, d.lignes, k.vfr_lig_id).some((a) => a.lig_id === portee);
    };
    const cles = (copie.ventilations ?? [])
      .filter((k) => !k._source_externe || dansPortee(k))
      .map(({ _source_externe, ...k }) => ({ ...k, vfr_ent_id: d.document.ent_id ?? null }));
    if (cles.length) (d.ventilations ??= []).push(...cles);
  }
}

/**
 * Dictionnaire BTP : règles de portée du moteur — $$ document, $ titre (et titres englobants), @@ ouvrage
 * (et ouvrages englobants), @ ligne courante ; seules les variables définies avant la ligne sont lisibles.
 */
export class DictionnaireBtp extends DictionnaireMetre {
  /** Fonctions BTP des scripts (celles du moteur) : complétion, dictionnaire et contrôle de l'éditeur. */
  fonctions() { return FONCTIONS_BTP; }

  entrees(ligId, options = {}) {
    const lignes = this.hote.saisie.lignes;
    this.index = parId(C, lignes);
    this.rang = new Map(this.hote.resultat.lignes.map((l, i) => [l.lig_id, i]));
    // Métré du document (sans ligne) : variables $$ et données de l'entête.
    if (ligId === null) {
      this.titres = new Set();
      this.ouvrages = new Set();
      return super.entrees(null, options);
    }
    const ligne = this.index.get(ligId);
    if (!ligne) return [];
    const chaine = [ligne, ...ancetres(C, lignes, ligId)];
    this.titres = new Set(chaine.filter((x) => x.lig_tyl_id === TL.TITRE).map((x) => x.lig_id));
    this.ouvrages = new Set(chaine.filter((x) => x.lig_tyl_id === TL.OUVRAGE).map((x) => x.lig_id));
    return super.entrees(ligId, options);
  }

  #contexte(proprietaire, type) {
    if (!proprietaire) return null;
    if (proprietaire.lig_tyl_id === type) return proprietaire.lig_id;
    return ancetres(C, this.hote.saisie.lignes, proprietaire.lig_id).find((a) => a.lig_tyl_id === type)?.lig_id ?? null;
  }

  accessible(portee, proprietaireId, ligId) {
    if (ligId === null) return portee === '$$';
    const proprietaire = proprietaireId === null ? null : this.index.get(proprietaireId);
    if (proprietaire && (this.rang.get(proprietaire.lig_id) ?? Infinity) > (this.rang.get(ligId) ?? Infinity)) return false;
    switch (portee) {
      case '$$': return true;
      case '$': return this.titres.has(this.#contexte(proprietaire, TL.TITRE));
      case '@@': return this.ouvrages.has(this.#contexte(proprietaire, TL.OUVRAGE));
      case '@': return proprietaire?.lig_id === ligId;
      default: return false;
    }
  }

  donnees(ligId, { pourDefinition = false } = {}) {
    if (ligId === null) return this.donneesEntete();
    const ligne = this.index.get(ligId);
    const res = this.hote.resultat;
    // Données lisibles par un métré (avant la quantité vendue : ni prix calculés, ni quantités calculées).
    const cles = ['lig_qte', 'lig_unt_code', 'lig_code', 'lig_libelle_html', 'lig_pa', 'lig_coef_perte', 'lig_coef_fg', 'lig_coef_benef',
      'lig_coef_remise', 'lig_poids', 'lig_surface', 'lig_volume', 'lig_hauteur', 'lig_largeur', 'lig_epaisseur', 'lig_longueur'];
    if (pourDefinition) cles.push('lig_qte_vendue', 'lig_qte_totale');
    const liste = cles.map((col) => [col, texte(`document_btp.donnees.${col}`)]);
    const brut = (v) => (typeof v === 'string' && v.includes('<') ? v.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() : v);
    const entrees = liste.map(([col, lib]) => ({ valeur: `{{${col}}}`, libelle: lib, detail: brut(ligne[col]) ?? '', groupe: texte('document_btp.donnees.groupe_ligne') }));
    entrees.push(...this.donneesEntete());
    const parent = this.index.get(ligne.lig_parent_id);
    if (parent && estChiffree(parent)) {
      const pc = res.lignes.find((l) => l.lig_id === parent.lig_id);
      entrees.push({ valeur: `{{document_ligne[${parent.lig_id}].lig_qte_vendue}}`, libelle: texte('document_btp.donnees.qte_parent'), detail: pc?.lig_qte_vendue ?? '', groupe: texte('document_btp.donnees.groupe_ligne') });
    }
    // Pas de {{article.…}} : aucune table liée n'est fournie aux moteurs ; les données techniques de l'article sont
    // recopiées sur la ligne à l'appel ({{lig_poids}}, {{lig_longueur}}…).
    return entrees;
  }

  /** Données de l'entête lisibles par un métré (ligne ou document). */
  donneesEntete() {
    const doc = this.hote.saisie.document;
    return ['ent_numero', 'ent_date', 'ent_objet', 'ent_notre_reference', 'ent_reference_externe', 'ent_validite_jours',
      'ent_mode_calcul_ouvrage', 'ent_precision_montant'].map((col) => ({
      valeur: `{{document.${col}}}`, libelle: texte(`document_btp.donnees.${col}`), detail: doc?.[col] ?? '', groupe: texte('document_btp.donnees.groupe_entete'),
    }));
  }
}

/** Colonnes du reçu d'une commande fournisseur (T1223a, lot 11). */
const COLONNE_RECU = 'recu';
const COLONNE_A_RECEVOIR = 'a_recevoir';

/** Éditeur de devis BTP : spécialise EditeurDocument et sert d'hôte au panneau de métré. */
export class EditeurDevisBtp extends EditeurDocument {
  constructor(conteneur, { ouvrirMetre, ...options }) {
    // options.appelerCode / options.rechercher : appel de la bibliothèque (colonne Code, F3), fournis par l'hôte.
    super(conteneur, options);
    this.ouvrirMetreExterne = ouvrirMetre;
    // Icône d'écart de PA de la cellule PA : clic = mise à jour de la bibliothèque de la ligne (document), ou reprise du
    // prix de la bibliothèque sur la ligne quand l'hôte fournit surEcartPa (composition d'un ouvrage, B1226A-B1, Q1).
    this.grille.tbody.addEventListener('click', (e) => {
      const b = e.target.closest?.('[data-ecart-pa]');
      if (!b) return;
      e.stopPropagation();
      const ids = [Number(b.dataset.ecartPa)];
      Promise.resolve(this.surEcartPa ? this.surEcartPa(ids) : this.mettreAJourBibliotheque(ids)).catch((x) => this.surMessage?.(x.message));
    });
  }

  creerRegles() {
    const regles = new ReglesBtp();
    regles.tvaAutoliquee = () => this.tvaAutoliqueeDefaut();
    return regles;
  }

  /** Taux autoliqué par défaut des nouvelles lignes (fournisseur intracommunautaire, sous-traitant autoliquidé) ou null. */
  tvaAutoliqueeDefaut() {
    const r = this.reglesTiersAchat();
    return tvaAutoliqueeParDefaut({
      famille: this.definition?.type?.tyd_famille ?? 'V', tvaIntracom: !!r?.tva_intracom, stAutoliquidation: !!r?.st_autoliquidation, tauxTva: this.definition?.taux_tva ?? [],
    });
  }

  /**
   * Règles du tiers d'une pièce d'achat ou de sous-traitance (TVA autoliquidée, pièces en défaut), lues une fois par tiers
   * par `chargerReglesTiers(id)` posé par la page, prévenue par `surReglesTiers(id, regles)`. null : inconnues ou vente.
   */
  reglesTiersAchat() {
    const id = Number(this.saisie?.document?.ent_tiers_id) || null;
    if (!id || !this.chargerReglesTiers || relationTiers(this.definition?.type?.tyd_famille ?? 'V') === 'CLIENT') return null;
    this.reglesTiers ??= new Map();
    if (!this.reglesTiers.has(id)) {
      this.reglesTiers.set(id, null);
      Promise.resolve(this.chargerReglesTiers(id)).then((r) => {
        this.reglesTiers.set(id, r ?? null);
        if (r) this.surReglesTiers?.(id, r);
      }).catch(() => {});
    }
    return this.reglesTiers.get(id);
  }

  /**
   * Condition et mode de règlement du tiers choisi (B1228A-M7), lus une fois par tiers par `chargerReglementTiers(id, type)`
   * posé par la page, prévenue par `surReglementTiers()` ; null tant qu'ils sont inconnus.
   */
  reglementTiers() {
    const d = this.saisie?.document;
    const id = Number(d?.ent_tiers_id) || null;
    if (!id || !this.chargerReglementTiers || this.fige) return null;
    this.reglementsTiers ??= new Map();
    if (!this.reglementsTiers.has(id)) {
      this.reglementsTiers.set(id, null);
      Promise.resolve(this.chargerReglementTiers(id, d.ent_tyd_id)).then((r) => {
        this.reglementsTiers.set(id, r ?? null);
        if (r) this.surReglementTiers?.();
      }).catch(() => {});
    }
    return this.reglementsTiers.get(id);
  }

  /** Lignes de prix vendues dont la TVA n'est pas le taux autoliqué attendu du tiers ; [] sans autoliquidation. */
  lignesHorsAutoliquidation() {
    if (this.tvaAutoliqueeDefaut() === null) return [];
    const autoliques = new Set((this.definition?.taux_tva ?? []).filter((t) => t.ttv_categorie === 'A').map((t) => t.ttv_id));
    return this.saisie.lignes.filter((l) => estChiffree(l) && (l.lig_type_prix ?? 'V') === 'V' && !autoliques.has(Number(l.lig_tva_id)));
  }

  /** Taux autoliqué posé sur ces lignes, en une étape annulable. */
  autoliquiderLignes(lignes) {
    const taux = this.tvaAutoliqueeDefaut();
    const ids = new Set(lignes.map((l) => l.lig_id));
    this.magasin.modifier((b) => { for (const l of b.lignes) if (ids.has(l.lig_id)) l.lig_tva_id = taux; }, texte('document_btp.etapes.autoliquidation'));
  }
  creerPressePapiers() { return new PressePapiersBtp(); }
  calculer(entree) { return calculerDocument(entree); }

  entree(saisie) {
    return { ...super.entree(saisie), metres: saisie.metres, variables: saisie.variables, ventilations: saisie.ventilations ?? [] };
  }

  identifiants(saisie, resultat) {
    return [
      ...super.identifiants(saisie, resultat),
      ...saisie.metres.map((m) => m.mtr_id), ...saisie.variables.map((v) => v.var_id),
      ...(saisie.ventilations ?? []).map((k) => k.vfr_id),
    ];
  }

  nouvelleLigne(id, type, entId) {
    return {
      ...super.nouvelleLigne(id, type, entId),
      lig_qte_source: 'S', lig_coef_perte: 1, lig_pa: null, lig_coef_fg: 1, lig_coef_benef: 1, lig_coef_prorata: 1,
      lig_pv_fixe: false, lig_pv_affiche_fixe: false, lig_is_ecart_arrondi: false, lig_pied_is_fa: false,
    };
  }

  estLigneCalculee(l) { return !!l.lig_is_ecart_arrondi; }

  /**
   * Bon de livraison : les composantes d'un ouvrage ne se saisissent pas, elles suivent la quantité livrée de l'ouvrage
   * (CONCEPTION-ACHATS-MARCHES.md, Q23, 13.8).
   */
  saisissable(l) {
    if (!super.saisissable(l)) return false;
    if (!/_RECEPTION$/.test(this.definition.type?.tyd_code ?? '')) return true;
    const parent = l.lig_parent_id === null || l.lig_parent_id === undefined ? null : this.saisie.lignes.find((x) => x.lig_id === l.lig_parent_id);
    return parent?.lig_tyl_id !== TL.OUVRAGE;
  }

  /** Plan : part ventilée d'une tranche de frais annexes (ventilé / prévu). */
  complementTranche(ligne) {
    const b = bilanTranche(this.resultat, ligne.lig_id);
    if (!b || Number(b.prevu) === 0) return null;
    return texte('document_btp.editeur.ventile', { pct: formatLibre(Math.round(Number(b.ventile) / Number(b.prevu) * 1000) / 10, 1) });
  }

  libelleType(r) { return r.estCalculee ? texte('document_btp.editeur.ecart') : super.libelleType(r); }

  apresSuppression(d, supprimees) {
    const metres = new Set(d.metres.filter((x) => supprimees.has(x.mtr_lig_id)).map((x) => x.mtr_id));
    d.metres = d.metres.filter((x) => !metres.has(x.mtr_id));
    d.variables = d.variables.filter((v) => !supprimees.has(v.var_lig_id) && !metres.has(v.var_mtr_id));
  }

  /**
   * Date de livraison par défaut des lignes (lot 9, A24a) : livraison confirmée par l'accusé de réception, sinon livraison
   * prévue, sinon date de besoin (réservation) ; ↔ f_date_livraison_ligne (db/238) lue par la projection du stock.
   */
  dateLivraisonDefaut() {
    const d = this.saisie.document;
    return d.ent_arc_livraison ?? d.ent_date_livraison ?? d.ent_date_besoin ?? null;
  }

  /**
   * Reçu et reste à recevoir d'une commande fournisseur validée (T1223a, lot 11, Q19), d'après le suivi des
   * transformations (GET /documents/{id}/suivi, étape RECEPTION : transformé et reliquat) : pièces validées seulement, les
   * brouillons (réception ou retour en cours) sont signalés à part (B1226B-N7). Lecture seule, rien n'est écrit. Renvoie le nombre de lignes qui restent à recevoir.
   */
  definirReceptions(suivi) {
    this.receptions = new Map();
    for (const l of suivi ?? []) {
      const e = (l.etapes ?? []).find((x) => x.etape === ETAPE_TRANSFORMATION.RECEPTION);
      if (e) this.receptions.set(l.lig_id, { ...recuValide(e), ...(l.solde_manuel ? { solde: l.solde_manuel } : {}) });
    }
    this.grille?.definirColonnes(this.colonnesAffichees());
    return [...this.receptions.values()].filter((q) => Number(q.reste) > 0).length;
  }

  colonnesMasquees() {
    return [...super.colonnesMasquees(), ...(this.pieceStock || this.montantsMasques ? ['fg', 'benef', 'prorata', 'coef_fa', 'fa_recus'] : [])];
  }

  /** Colonnes Reçu et À recevoir ajoutées après la quantité quand la vue n'en a pas (comme le reste à solder). */
  colonnesAffichees() {
    const res = super.colonnesAffichees();
    const cles = [COLONNE_RECU, COLONNE_A_RECEVOIR];
    if (!this.receptions?.size || !this.vue?.colonnes?.length || res.some((c) => cles.includes(c.cle))) return res;
    const ajout = this.colonnes().filter((c) => cles.includes(c.cle)).map((c) => ({ ...c, largeur: null, arbre: false }));
    const i = res.findIndex((c) => c.cle === 'qte');
    res.splice(i < 0 ? res.length : i + 1, 0, ...ajout);
    return res;
  }

  colonnes() {
    const chiffree = (l) => this.saisissable(l) && estChiffree(l);
    const colonnes = super.colonnes();
    const qte = colonnes.find((c) => c.cle === 'qte');
    // Code en saisie : bouton d'ouverture de la fiche de l'élément de la bibliothèque référencé par la ligne (hôte : surOuvrirElement).
    if (colonnes.some((c) => c.cle === 'code')) {
      modifierColonne(colonnes, 'code', {
        boutonEdition: {
          disponible: (l) => Boolean(this.surOuvrirElement) && this.idElement(l) !== null,
          contenu: () => icone('document_btp_ouvrir_element'),
          libelle: () => (this.raccourciOuvrirElement?.()
            ? texte('document_btp.editeur.ouvrir_element.titre_raccourci', { raccourci: this.raccourciOuvrirElement() })
            : texte('document_btp.editeur.ouvrir_element.titre')),
          action: (l, e) => this.ouvrirElementLigne(l.lig_id, e),
        },
      });
    }
    // Quantité d'un Titre : elle n'est pas une quantité vendue, l'infobulle dit à quoi elle sert.
    modifierColonne(colonnes, 'qte', { titreCellule: (r) => aideQuantiteTitre(this, r) });
    // Unité : code dans la cellule, libellé en infobulle (T1223c, Q18).
    modifierColonne(colonnes, 'unite', {
      titreCellule: (r) => (this.definition.unites ?? []).find((u) => u.unt_code === r.calcule?.lig_unt_code)?.unt_libelle ?? '',
    });
    // Commande fournisseur validée : reçu et reste à recevoir par ligne (T1223a, lot 11), posés par definirReceptions.
    if (this.receptions?.size) {
      const qtes = (r) => (r.virtuelle ? null : this.receptions.get(r.item.lig_id) ?? null);
      const precision = (r) => r.calcule?.lig_precision_qte ?? 2;
      insererColonnes(colonnes, 'qte', [
        {
          cle: COLONNE_RECU, titre: texte('document_btp.colonnes.recu'), classe: 'col-nombre',
          valeur: (r) => {
            const q = qtes(r);
            if (!q) return '';
            const recu = formatNombre(q.recu, precision(r));
            return q.brouillon ? { html: `${echapper(recu)} <small class="aide">${texteHtml('document_btp.editeur.recu_brouillon', { quantite: formatNombre(q.brouillon, precision(r)) })}</small>` } : recu;
          },
          titreCellule: (r) => { const q = qtes(r); return !q ? '' : texte(q.brouillon ? 'document_btp.editeur.aide_recu_brouillon' : 'document_btp.editeur.aide_recu'); },
        },
        {
          cle: COLONNE_A_RECEVOIR, titre: texte('document_btp.colonnes.a_recevoir'), classe: 'col-nombre',
          valeur: (r) => {
            const q = qtes(r);
            if (!q) return '';
            if (q.solde) return { html: `<span class="solde-ferme">${texteHtml('document_btp.solde.marque')}</span>` };
            return Number(q.reste) < 0
              ? { html: `<span class="solde-excedent">${texteHtml('document_btp.editeur.excedent_recu', { quantite: formatNombre(-Number(q.reste), precision(r)) })}</span>` }
              : formatNombre(q.reste, precision(r));
          },
          titreCellule: (r) => { const q = qtes(r); return !q ? '' : q.solde ? texteSolde(q.solde) : texte('document_btp.editeur.aide_a_recevoir'); },
        },
      ]);
    }
    // Nature (comme les articles de la bibliothèque) : obligatoire sur les lignes de prix pour valider.
    const nature = (id) => (this.natures ?? []).find((n) => n.id === Number(id));
    const manquante = (r) => !r.virtuelle && natureObligatoire(r.item) && (r.item.lig_nat_id === null || r.item.lig_nat_id === undefined);
    insererColonnes(colonnes, 'qte', [{
      cle: 'nature', titre: texte('document_btp.colonnes.nature'), classe: 'col-nature', editeur: 'select', editable: chiffree,
      champ: () => 'lig_nat_id', lire: (l) => l.lig_nat_id ?? '',
      options: () => [{ valeur: '', libelle: '—' }, ...(this.natures ?? []).filter((n) => n.actif !== false).map((n) => ({ valeur: n.id, libelle: `${n.code} – ${n.libelle}` }))],
      valeur: (r) => {
        if (r.virtuelle || !estChiffree(r.item)) return '';
        const code = nature(r.item.lig_nat_id)?.code ?? (r.item.lig_nat_id ? `#${r.item.lig_nat_id}` : '');
        const p = this.provenance(r.item);
        return p ? { html: `${echapper(code)} <span class="provenance">${iconeHtml(`document_btp_provenance_${p.toLowerCase()}`)}</span>` } : code;
      },
      classeCellule: (r) => (manquante(r) ? 'manquant' : ''),
      titreCellule: (r) => {
        if (manquante(r)) return texte('document_btp.editeur.nature_obligatoire');
        const p = r.virtuelle || !r.item ? null : this.provenance(r.item);
        return [nature(r.item?.lig_nat_id)?.libelle, p ? texte(`document_btp.provenances.${p}`) : null].filter(Boolean).join(' · ');
      },
    }, {
      // Compte comptable : celui de la ligne, sinon le compte hérité (nature, tiers) souligné ; saisie libre proposant le plan de comptes.
      cle: 'compte', titre: texte('document_btp.colonnes.compte'), classe: 'col-compte', editeur: 'liste', editable: chiffree,
      champ: () => 'lig_cpt_code', lire: (l) => l.lig_cpt_code ?? '',
      suggestions: () => (this.comptes ?? []).filter((c) => c.actif !== false).map((c) => ({ valeur: c.code, libelle: c.libelle })),
      valeur: (r) => {
        const c = r.virtuelle ? null : this.compteLigne(r.item);
        if (!c) return '';
        return c.herite ? { html: `<u class="compte-herite">${echapper(c.code)}</u>` } : c.code;
      },
      titreCellule: (r) => {
        const c = r.virtuelle ? null : this.compteLigne(r.item);
        if (!c) return '';
        const lib = libelleCompte(c.code, this.comptes);
        return c.herite ? texte('document_btp.editeur.compte_herite', { libelle: lib, detail: c.detail }) : lib;
      },
    }]);
    // Chantier de la ligne (achats, db/248) : celui de la ligne, sinon celui de l'entête (souligné) ; facture de plusieurs
    // chantiers : entête vide, chantier par ligne (repris du document source).
    if (estFamilleAchat(this.definition.type?.tyd_famille)) {
      const chantier = (id) => (this.chantiers ?? []).find((c) => c.id === Number(id));
      insererColonnes(colonnes, 'qte', [{
        cle: 'chantier', titre: texte('document_btp.editeur.chantier.titre'), classe: 'col-chantier', editeur: 'select', editable: chiffree,
        champ: () => 'lig_cha_id', lire: (l) => l.lig_cha_id ?? '',
        options: () => [{ valeur: '', libelle: texte('document_btp.editeur.chantier.entete') }, ...(this.chantiers ?? []).map((c) => ({ valeur: c.id, libelle: `${c.code} – ${c.libelle ?? ''}` }))],
        valeur: (r) => {
          if (r.virtuelle || !estChiffree(r.item)) return '';
          if (r.item.lig_cha_id) return chantier(r.item.lig_cha_id)?.code ?? `#${r.item.lig_cha_id}`;
          const e = chantier(this.saisie.document.ent_chantier_id);
          return e ? { html: `<u class="compte-herite">${echapper(e.code)}</u>` } : '';
        },
        titreCellule: (r) => {
          if (r.virtuelle || !estChiffree(r.item)) return '';
          const c = chantier(r.item.lig_cha_id ?? this.saisie.document.ent_chantier_id);
          if (!c) return texte('document_btp.editeur.chantier.sans');
          return `${c.code} – ${c.libelle ?? ''}${r.item.lig_cha_id ? '' : ` ${texte('document_btp.editeur.chantier.herite')}`}`;
        },
      }]);
    }
    insererColonnes(colonnes, 'pv', [
      {
        cle: 'pa', titre: texte('document_btp.colonnes.pa'), classe: 'col-nombre', ...this.colonneNombre('lig_pa', (l) => chiffree(l) && !this.estCompose(l)),
        // PA posé par le moteur : la saisie s'ouvre sur une cellule vide.
        lire: (l) => (l.lig_pa === null || l.lig_pa === undefined || this.paNonSaisi(this.calculee(l)) ? '' : formatLibre(l.lig_pa)),
        valeur: (r) => this.valeurPa(r),
        titreCellule: (r) => this.titrePa(r),
      },
      {
        cle: 'fg', titre: texte('document_btp.colonnes.fg'), classe: 'col-coef', ...this.colonneNombre('lig_coef_fg', chiffree),
        valeur: (r) => (estChiffree(r.calcule) && !this.paNonSaisi(r.calcule) ? this.coefAffiche(r.calcule.lig_coef_fg, this.coefsDefaut?.fg) : ''),
        titreCellule: (r) => this.titrePaAbsent(r),
      },
      {
        cle: 'benef', titre: texte('document_btp.colonnes.benef'), classe: 'col-coef', ...this.colonneNombre('lig_coef_benef', chiffree),
        valeur: (r) => (estChiffree(r.calcule) && !this.paNonSaisi(r.calcule) ? this.coefAffiche(r.calcule.lig_coef_benef, this.coefsDefaut?.benef) : ''),
        titreCellule: (r) => this.titrePaAbsent(r),
      },
      {
        // Prorata : appliqué au prix affiché après les frais annexes, avant la remise (lignes de prix).
        cle: 'prorata', titre: texte('document_btp.colonnes.prorata'), classe: 'col-coef',
        ...this.colonneNombre('lig_coef_prorata', (l) => chiffree(l) && this.regles.estLigneDePrix(this.saisie.lignes, l)),
        valeur: (r) => (this.regles.estLigneDePrix(this.saisie.lignes, r.item) && Number(r.calcule.lig_coef_prorata ?? 1) !== 1
          ? this.coefAffiche(r.calcule.lig_coef_prorata, 1) : ''),
      },
      {
        // Frais annexes reçus (ventilation des tranches F) et coefficient qui en résulte.
        cle: 'coef_fa', titre: texte('document_btp.colonnes.coef_fa'), classe: 'col-coef',
        valeur: (r) => (!r.virtuelle && estChiffree(r.calcule) && Number(r.calcule.lig_coef_fa ?? 1) !== 1 ? this.coefAffiche(r.calcule.lig_coef_fa, 1) : ''),
        titreCellule: () => texte('document_btp.editeur.coef_fa'),
      },
      {
        cle: 'fa_recus', titre: texte('document_btp.colonnes.fa_recus'), classe: 'col-nombre',
        valeur: (r) => {
          const v = r.virtuelle ? null : fraisRecus(this.resultat, r.item.lig_id);
          return v ? formatNombre(v, this.saisie.document.ent_precision_montant ?? 2) : '';
        },
        titreCellule: () => texte('document_btp.editeur.fa_recus'),
      },
    ]);
    // Saisir un PV impose un prix fixe (avant frais annexes et remise) ; vider la cellule le retire.
    modifierColonne(colonnes, 'pv', {
      editable: chiffree,
      lire: (l) => (this.prixSaisiEnPa() && !l.lig_pv_fixe ? formatLibre(l.lig_pa ?? '') : l.lig_pv_fixe ? formatLibre(l.lig_pv) : ''),
      valeur: (r) => this.baseAffichee(r.calcule) ?? (estChiffree(r.calcule) ? `${r.item.lig_pv_fixe ? `${icone('verrou')} ` : r.calcule.lig_pv_fixe ? `${icone('document_btp_pv_impose')} ` : ''}${formatNombre(r.calcule.lig_pv, r.calcule.lig_precision_pv ?? 2)}`
        // Tranche à quantité : son prix pour une unité (colonne du module redéfinie ici).
        : this.qteTrancheAffichee(r.calcule) ? formatNombre(r.calcule.lig_pv, r.calcule.lig_precision_pv ?? 2) : ''),
      titreCellule: (r) => (!estChiffree(r.calcule) || this.baseAffichee(r.calcule) !== null ? ''
        : r.item.lig_pv_fixe ? texte('document_btp.editeur.pv_fixe', { icone: icone('verrou') })
          : r.calcule.lig_pv_fixe ? texte('document_btp.editeur.pv_impose', { icone: icone('document_btp_pv_impose') }) : ''),
    });
    // PV net saisi sur une ligne sans remise : PV affiché imposé (T1225a, N5) ; avant, la cellule ignorait la frappe.
    modifierColonne(colonnes, 'pvnet', {
      editeur: 'nombre', champ: () => 'lig_pv_affiche',
      editable: (l) => this.pvNetSaisissable(l),
      lire: (l) => (l.lig_pv_affiche_fixe ? formatLibre(l.lig_pv_affiche) : ''),
      valeur: (r) => (estChiffree(r.calcule) ? `${r.item.lig_pv_affiche_fixe ? `${icone('verrou')} ` : ''}${formatNombre(r.calcule.lig_pv_remise, r.calcule.lig_precision_pv ?? 2)}` : ''),
      titreCellule: (r) => (estChiffree(r.calcule) && r.item.lig_pv_affiche_fixe ? texte('document_btp.editeur.pv_affiche_fixe', { icone: icone('verrou') }) : ''),
    });
    // Achat et sous-traitance : le prix de la ligne est celui du fournisseur, pas un prix de vente (B1227A).
    if (this.prixSaisiEnPa()) {
      modifierColonne(colonnes, 'pv', { titre: texte('document_btp.colonnes.pu') });
      modifierColonne(colonnes, 'pvnet', { titre: texte('document_btp.colonnes.pu_net') });
    }
    // Frais annexes et coefficient de prorata réservés aux ventes (règle FRAIS_ANNEXES, P11).
    if (this.definition.regles && this.definition.regles.FRAIS_ANNEXES === false) {
      return colonnes.filter((c) => !['prorata', 'coef_fa', 'fa_recus'].includes(c.cle));
    }
    return colonnes;
  }

  // ---------------------------------------------------------------- écart de PA avec la bibliothèque (lot 9)

  /** Fournisseur de la pièce pour le tarif de référence : le tiers des documents d'achat (familles A et T), aucun en vente. */
  tiersPa() {
    return estFamilleAchat(this.definition.type?.tyd_famille) ? Number(this.saisie?.document?.ent_tiers_id) || null : null;
  }

  /** PA de référence lus (par élément), propres au fournisseur de la pièce : un autre fournisseur les relit. */
  #referencesPa() {
    const tiers = this.tiersPa();
    if (!this.refsPa || this.refsPa.tiers !== tiers) this.refsPa = { tiers, refs: new Map(), demandes: new Set(), minuterie: null };
    return this.refsPa;
  }

  /** Relecture des PA de référence des éléments donnés (après une mise à jour de la bibliothèque) ; la grille est redessinée. */
  oublierPaReferences(ids) {
    for (const id of ids) this.refsPa?.refs.delete(id);
    this.grille?.rendre();
  }

  /**
   * Écart de la ligne avec la bibliothèque, ou null (aucun écart, élément composé, unité sans conversion, lecture en
   * cours : la grille est alors redessinée à l'arrivée des PA de référence).
   */
  ecartLigne(l) {
    if (!this.chargerPaReferences || !l || l.virtuelle || !estChiffree(l)) return null;
    const id = this.idElementLie(l);
    if (id === null) return null;
    const refs = this.#referencesPa();
    if (!refs.refs.has(id)) {
      refs.refs.set(id, null);
      refs.demandes.add(id);
      refs.minuterie ??= setTimeout(() => { refs.lecture = this.#lirePaReferences(refs); }, 0);
      return null;
    }
    return ecartPa(l, this.elements?.get(id) ?? null, refs.refs.get(id));
  }

  async #lirePaReferences(refs) {
    const ids = [...refs.demandes];
    refs.demandes.clear();
    refs.minuterie = null;
    try {
      this.elements ??= new Map();
      const manquants = ids.filter((id) => !this.elements.get(id));
      // Lecture groupée si la page la fournit (un seul appel), sinon élément par élément.
      if (this.chargerElements && manquants.length) {
        const lus = new Map(((await this.chargerElements(manquants).catch(() => [])) ?? []).map((e) => [Number(e.id), e]));
        for (const id of manquants) this.elements.set(id, lus.get(id) ?? null);
      } else {
        await Promise.all(manquants.map(async (id) => {
          this.elements.set(id, (await Promise.resolve(this.chargerElement?.(id)).catch(() => null)) ?? null);
        }));
      }
      for (const x of await this.chargerPaReferences(ids, refs.tiers)) refs.refs.set(x.ele_id, x);
    } catch { /* PA de référence indisponibles : pas d'indicateur */ }
    if (refs === this.refsPa) this.grille?.rendre();
  }

  /** Cellule PA : le PA calculé, avec l'icône d'écart (plus cher / moins cher) ou le signe discret d'un ouvrage dont une composante est en écart. */
  valeurPa(r) {
    if (!estChiffree(r.calcule) || this.paNonSaisi(r.calcule)) return '';
    const nombre = formatNombre(r.calcule.lig_pa, 2);
    const ecart = this.ecartLigne(r.item);
    if (ecart) {
      const plus = ecart.sens === SENS_ECART_PA.PLUS_CHER;
      return { html: `<button type="button" class="ecart-pa ${plus ? 'plus-cher' : 'moins-cher'}" data-ecart-pa="${r.item.lig_id}" tabindex="-1" title="${echapper(this.titrePa(r))}">${echapper(icone(plus ? 'document_btp_ecart_pa_plus' : 'document_btp_ecart_pa_moins'))}</button>${echapper(nombre)}` };
    }
    if (this.composanteEnEcart(r.item)) return { html: `<span class="ecart-pa-ouvrage">${echapper(icone('document_btp_ecart_pa_ouvrage'))}</span>${echapper(nombre)}` };
    return nombre;
  }

  /**
   * Ligne calculée sans prix d'achat saisi (T1231a, M20, Q7 = a) : PA, FG et bénéfice, posés par le moteur, ne sont pas
   * montrés. Affichage seul : les valeurs enregistrées restent celles du moteur.
   */
  paNonSaisi(c) { return Boolean(c) && estChiffree(c) && !this.estCompose(c) && paPoseParMoteur(c); }

  titrePaAbsent(r) { return !r.virtuelle && this.paNonSaisi(r.calcule) ? texte('document_btp.editeur.pa_non_saisi') : ''; }

  /** Infobulle de la cellule PA : absence de prix d'achat, sinon prix de la bibliothèque et écart. */
  titrePa(r) {
    if (r.virtuelle) return '';
    if (this.paNonSaisi(r.calcule)) return this.titrePaAbsent(r);
    const ecart = this.ecartLigne(r.item);
    if (ecart) {
      const suffixe = this.surEcartPa ? '_reprendre' : '';
      return texte(`document_btp.editeur.ecart_pa.${ecart.sens === SENS_ECART_PA.PLUS_CHER ? 'plus_cher' : 'moins_cher'}${suffixe}`, {
        pa: formatNombre(ecart.pa_bibliotheque, 4), unite: r.item.lig_unt_code, ecart: formatNombre(ecart.ecart, 4),
        source: texte(`document_btp.editeur.ecart_pa.source_${ecart.reference.source}`),
      });
    }
    if (this.composanteEnEcart(r.item)) return texte('document_btp.editeur.ecart_pa.ouvrage');
    const dernier = this.prixNegocies?.get(this.#cleDernierPrix(r.item))?.prix;
    return dernier ? this.libelleDernierPrix(dernier) : '';
  }

  /** Provenance d'une ligne de vente (T1223d, Q10) : achat, stock, sous-traitance… ; null hors ventes ou sans objet. */
  provenance(l) {
    if (this.definition.type?.tyd_famille !== FAMILLE_DOCUMENT.VENTE || !l.lig_nat_id) return null;
    return provenanceLigne((this.natures ?? []).find((n) => n.id === Number(l.lig_nat_id))?.regroupement, this.idElementLie(l), this.articlesStock ?? null);
  }

  // ---------------------------------------------------------------- dernier prix négocié (T1223d, Q11)

  /** Fournisseur et article de la ligne d'achat ; null : pas une ligne d'achat liée à la bibliothèque. */
  #cleDernierPrix(l) {
    const tiers = this.tiersPa();
    const element = tiers && l ? this.idElementLie(l) : null;
    return element === null ? null : `${tiers}:${element}`;
  }

  /** { prix, delai } de la dernière commande du fournisseur pour l'article de la ligne, lu une fois ; null : rien à montrer. */
  async dernierPrix(l) {
    const cle = this.#cleDernierPrix(l);
    if (!cle || !this.chargerDernierPrix) return null;
    this.prixNegocies ??= new Map();
    if (!this.prixNegocies.has(cle)) this.prixNegocies.set(cle, await this.chargerDernierPrix(...cle.split(':').map(Number)).catch(() => null));
    return this.prixNegocies.get(cle);
  }

  libelleDernierPrix(p) {
    return texte('document_btp.editeur.dernier_prix.libelle', { prix: formatNombre(p.prix, precisionPv(p.prix)), unite: p.unite ?? '', numero: p.numero ?? `#${p.ent_id}`, date: formatDate(p.date) });
  }

  /** « Reprendre » : le dernier prix devient celui de la ligne (prix net : sans remise ni coefficient). */
  reprendreDernierPrix(ligId, p) {
    this.magasin.modifier((b) => {
      Object.assign(b.lignes.find((x) => x.lig_id === ligId), {
        lig_pa: p.prix, lig_coef_fg: 1, lig_coef_benef: 1, lig_coef_remise: 1, lig_pv_fixe: false, lig_precision_pv: precisionPv(p.prix),
      });
    }, texte('document_btp.editeur.dernier_prix.reprendre'));
  }

  /** Ouvrage (ligne composée) dont une composante liée à la bibliothèque est en écart. */
  composanteEnEcart(l) {
    if (!this.chargerPaReferences || !this.estCompose(l)) return false;
    return [...descendants(C, this.saisie.lignes, l.lig_id)].some((id) => this.ecartLigne(this.saisie.lignes.find((x) => x.lig_id === id)));
  }

  /** Nom du fournisseur de la pièce (tarif créé pour lui). */
  nomTiersPa() {
    const d = this.saisie?.document;
    return (d?.ent_intervenants ?? []).find((i) => Number(i.per_id) === Number(d?.ent_tiers_id))?.tiers ?? null;
  }

  /**
   * Mise à jour de la bibliothèque depuis les lignes données (clic sur l'icône : une ligne ; sélection : plusieurs) : plan
   * du serveur par simulation, fenêtre listant les éléments (PA fixe, tarif du fournisseur, nouveau tarif ou motif
   * d'absence), puis écriture et relecture des PA de référence. Retourne le nombre d'éléments mis à jour.
   */
  /**
   * Lignes à écart de PA avec la bibliothèque, partagées par sens (B1226A-M27, Q8) : { plusCher, moinsCher } (lig_id).
   * Références pas encore lues (validation aussitôt après la saisie) : attendues, sinon la question ne se posait pas
   * (B1226B-M27).
   */
  async lignesEcartPa() {
    const lignes = this.saisie?.lignes ?? [];
    for (const l of lignes) this.ecartLigne(l);
    const refs = this.refsPa;
    if (refs?.minuterie) {
      clearTimeout(refs.minuterie);
      refs.lecture = this.#lirePaReferences(refs);
    }
    await refs?.lecture;
    const r = { plusCher: [], moinsCher: [] };
    for (const l of lignes) {
      const e = this.ecartLigne(l);
      if (e) (e.sens === SENS_ECART_PA.PLUS_CHER ? r.plusCher : r.moinsCher).push(l.lig_id);
    }
    return r;
  }

  /**
   * Mise à jour du PA de la bibliothèque depuis les lignes. `demander` faux (facture plus chère que la bibliothèque, Q8) :
   * sans fenêtre, ni message s'il n'y a rien à faire.
   */
  async mettreAJourBibliotheque(ligIds, { demander = true, titre = texte('document_btp.editeur.ecart_pa.titre') } = {}) {
    const dans = new Set(ligIds);
    const vus = new Set();
    const items = [];
    for (const l of this.saisie.lignes.filter((x) => dans.has(x.lig_id))) {
      const ecart = this.ecartLigne(l);
      const id = this.idElementLie(l);
      if (!ecart || vus.has(id)) continue;
      vus.add(id);
      items.push({ l, id, ecart });
    }
    if (!items.length) { if (demander) await alerter(texte('document_btp.editeur.ecart_pa.aucun')); return 0; }
    const tiers = this.tiersPa();
    const fournisseur = tiers ? this.nomTiersPa() : null;
    const demandes = items.map((x) => ({ ele_id: x.id, pa: Number(x.ecart.pa_stock), tiers_id: tiers, fournisseur, empreinte: x.ecart.reference.empreinte ?? null }));
    const plan = new Map((await this.mettreAJourPa(demandes, true)).map((x) => [x.ele_id, x]));
    const aMettre = items.filter((x) => plan.get(x.id) && plan.get(x.id).action !== 'AUCUNE' && !plan.get(x.id).motif);
    const motif = (x) => texte(`document_btp.editeur.ecart_pa.motif_${plan.get(x.id)?.motif}`);
    const action = (x) => texte(`document_btp.editeur.ecart_pa.action_${plan.get(x.id).action}`, { fournisseur: fournisseur ?? '' });
    const lignes = items.map((x) => {
      const ok = aMettre.includes(x);
      return `<tr${ok ? '' : ' class="refus"'}><td>${echapper(`${x.l.lig_code ?? ''} ${x.l.lig_libelle_brut ?? ''}`.trim())}</td>
        <td class="nombre">${echapper(formatNombre(x.ecart.reference.pa, 4))}<br><small>${texteHtml(`document_btp.editeur.ecart_pa.source_${x.ecart.reference.source}`)}</small></td>
        <td class="nombre">${echapper(formatNombre(x.ecart.pa_stock, 4))}</td><td>${echapper(ok ? action(x) : motif(x))}</td></tr>`;
    }).join('');
    const tableau = `<table class="tableau-compact ecart-pa-liste"><thead><tr><th>${texteHtml('document_btp.editeur.ecart_pa.col_element')}</th>
      <th>${texteHtml('document_btp.editeur.ecart_pa.col_reference')}</th><th>${texteHtml('document_btp.editeur.ecart_pa.col_pa')}</th><th>${texteHtml('document_btp.editeur.ecart_pa.col_maj')}</th></tr></thead><tbody>${lignes}</tbody></table>`;
    if (!aMettre.length) { if (demander) await alerter('', { titre: texte('document_btp.editeur.ecart_pa.titre'), html: tableau }); return 0; }
    if (demander && !await confirmer('', { titre, html: tableau, ok: texte('document_btp.editeur.ecart_pa.ok') })) return 0;
    const faits = await this.mettreAJourPa(demandes.filter((d) => aMettre.some((x) => x.id === d.ele_id)), false);
    this.oublierPaReferences(items.map((x) => x.id));
    const ecrits = faits.filter((x) => x.ecrit).length;
    const refus = faits.filter((x) => !x.ecrit);
    if (ecrits) this.surMessage?.(texte('document_btp.editeur.ecart_pa.message', { n: ecrits }));
    if (refus.length) this.surMessage?.(`${texte('document_btp.editeur.ecart_pa.refus')} : ${refus.map((x) => `${items.find((i) => i.id === x.ele_id)?.l.lig_code ?? x.ele_id} (${texte(`document_btp.editeur.ecart_pa.motif_${x.motif}`)})`).join(', ')}`);
    return ecrits;
  }

  /** Action « Mettre à jour la bibliothèque » sur la sélection de la grille. */
  mettreAJourBibliothequeSelection() {
    return this.mettreAJourBibliotheque((this.grille?.selection ?? []).filter((id) => Number(id) > 0));
  }

  // ------------------------------------------------------------ unités de l'article (D2, D3)

  /** Identifiant de l'élément de la bibliothèque lié à la ligne (lien, sinon référence de provenance), ou null. */
  idElement(l) {
    const id = l?.lig_art_id ?? l?.lig_proprietes?.element?.id;
    return id === null || id === undefined || id === '' ? null : Number(id);
  }

  /**
   * Élément réellement lié à la ligne (lig_art_id, champ « ID article » du détail), ou null : seul ce lien porte l'écart
   * de PA et la mise à jour de la bibliothèque. La seule référence de provenance (lig_proprietes.element, composantes
   * d'ouvrages reprises avant le lien lig_art_id, lien effacé dans le détail) n'en donne pas.
   */
  idElementLie(l) {
    const id = l?.lig_art_id;
    return id === null || id === undefined || id === '' ? null : Number(id);
  }

  /**
   * Ouverture de la fiche de l'élément de la bibliothèque de la ligne (bouton de la cellule Code, menu contextuel,
   * raccourci) par l'hôte (surOuvrirElement(id, evenement)) ; ligne sans élément : message.
   */
  ouvrirElementLigne(ligId, evenement = null) {
    const l = this.saisie?.lignes.find((x) => x.lig_id === ligId);
    const id = this.idElement(l);
    if (id === null) { this.surMessage?.(texte('document_btp.editeur.ouvrir_element.aucun')); return false; }
    this.surOuvrirElement?.(id, evenement);
    return true;
  }

  /**
   * Élément lié à la ligne s'il est déjà lu (cache de la page), sinon null ; la lecture est lancée par
   * `chargerElement(id)` posé par la page (service de la bibliothèque). Un élément supprimé reste à null.
   */
  elementLigne(l, { charger = true } = {}) {
    const id = this.idElement(l);
    if (id === null || !this.chargerElement) return null;
    this.elements ??= new Map();
    if (!this.elements.has(id)) {
      if (!charger) return null;
      this.elements.set(id, null);
      this.lecturesElements ??= new Map();
      // Lecture en échec : oubliée, la prochaine demande relit l'élément.
      const lecture = Promise.resolve(this.chargerElement(id)).then(
        (e) => { this.elements.set(id, e ?? null); return e ?? null; },
        () => { this.elements.delete(id); return null; },
      ).finally(() => this.lecturesElements.delete(id));
      this.lecturesElements.set(id, lecture);
    }
    return this.elements.get(id);
  }

  /** Ligne courante : son élément est lu d'avance (liste des unités, conversion). */
  selectionChangee(id) {
    const l = this.saisie?.lignes.find((x) => x.lig_id === id);
    if (l) this.elementLigne(l);
  }

  /** Unités de l'article en tête (vente, stock, unités déclarées avec leur équivalence), puis les autres unités. */
  suggestionsUnites(ligne) {
    const autres = super.suggestionsUnites(ligne);
    const e = ligne ? this.elementLigne(ligne) : null;
    const unites = unitesArticle(e, this.definition.type?.tyd_famille ?? null, this.definition.type?.tyd_code ?? null);
    if (!unites.length) return autres;
    const libelles = new Map((this.definition.unites ?? []).map((u) => [u.unt_code, u.unt_libelle]));
    const article = texte('document_btp.editeur.unites.article');
    const tete = unites.map((u) => ({
      valeur: u.unite, groupe: article, libelle: libelles.get(u.unite) ?? u.unite,
      detail: u.role !== 'STOCK' && u.ratio ? texte('document_btp.editeur.unites.equivalence', { unite: u.unite, ratio: formatLibre(u.ratio.toString(), 6), stock: e.unite_stock })
        : texte(`document_btp.editeur.unites.role_${u.role.toLowerCase()}`),
    }));
    const codes = new Set(unites.map((u) => u.unite));
    const groupe = texte('document_btp.editeur.unites.autres');
    return [...tete, ...autres.filter((o) => !codes.has(o.valeur)).map((o) => ({ ...o, groupe }))];
  }

  /**
   * Unité changée sur une ligne liée à un article (D3) : avec une correspondance, la conversion du prix (et de la
   * quantité) est proposée ; le choix peut valoir pour tout le document (Q6). Une seule étape d'annulation. Sans
   * correspondance, l'unité change et un message le signale (T1223c, Q13). Article pas encore lu : lu avant de conclure
   * (la dernière unité demandée pour la ligne l'emporte). Renvoie true quand le changement est pris en charge ici.
   */
  changerUnite(id, unite) {
    const l = this.saisie.lignes.find((x) => x.lig_id === id);
    if (!l || this.fige || this.champVerrouille(l, 'lig_unt_code')) return false;
    this.unitesDemandees ??= new Map();
    this.unitesDemandees.delete(id);
    const avant = l.lig_unt_code;
    if (!avant || !unite || avant === unite) return false;
    const e = this.elementLigne(l);
    const lecture = e ? null : this.lecturesElements?.get(this.idElement(l));
    if (lecture) {
      const demande = {};
      this.unitesDemandees.set(id, demande);
      lecture.then((element) => {
        if (this.unitesDemandees.get(id) !== demande) return;
        this.unitesDemandees.delete(id);
        const x = this.saisie.lignes.find((y) => y.lig_id === id);
        if (!x || x.lig_unt_code !== avant) return;
        if (!element || !this.convertirUnite(x, element, unite)) super.modifierLigne(id, 'lig_unt_code', unite);
      });
      return true;
    }
    return e ? this.convertirUnite(l, e, unite) : false;
  }

  /**
   * Conversion proposée pour la ligne dont l'article est lu (true) ; sans correspondance, message avec accès à la fiche
   * de l'article et false : l'unité change sans toucher au prix.
   */
  convertirUnite(l, e, unite) {
    const id = l.lig_id;
    const conv = conversionUnite(e, l, l.lig_unt_code, unite);
    if (!conv) {
      if (unitesArticle(e).length) this.signalerSansConversion(l, e, unite);
      return false;
    }
    if (conv.pa === null && conv.pv === null) return false;
    const appliquer = (choix) => {
      if (choix === null || choix === undefined) return;
      this.magasin.modifier((d) => {
        const x = d.lignes.find((y) => y.lig_id === id);
        if (!x) return;
        x.lig_unt_code = unite;
        if (choix !== 'AUCUN') {
          if (conv.pa !== null) x.lig_pa = conv.pa;
          if (conv.pv !== null) x.lig_pv = conv.pv;
          if (choix === 'PRIX_QTE' && conv.qte !== null && x.lig_qte_source !== 'M') x.lig_qte = conv.qte;
          if (x.lig_proprietes?.element) x.lig_proprietes = { ...x.lig_proprietes, element: { ...x.lig_proprietes.element, unite, ratio: conv.ratio } };
        }
        this.regles.apresModification(d, id, 'lig_unt_code');
      }, texte('document_btp.etapes.unite_convertie'));
    };
    if (this.choixConversion) { appliquer(this.choixConversion); return true; }
    const pm = l.lig_precision_pv ?? 2;
    const prix = (avant, apres) => texte('document_btp.editeur.unites.prix', { avant: formatNombre(avant, pm), apres: formatNombre(apres, pm), unite_avant: l.lig_unt_code, unite_apres: unite });
    const lignes = [
      conv.pa !== null ? `<li>${texteHtml('document_btp.editeur.unites.pa')} ${echapper(prix(l.lig_pa, conv.pa))}</li>` : '',
      conv.pv !== null ? `<li>${texteHtml('document_btp.editeur.unites.pv_fixe')} ${echapper(prix(l.lig_pv, conv.pv))}</li>` : '',
    ].join('');
    const qteModifiable = conv.qte !== null && l.lig_qte_source !== 'M';
    const lire = (v) => (d) => {
      if (d.querySelector('[data-memoriser]')?.checked) this.choixConversion = v;
      return v;
    };
    ouvrirDialogue({
      titre: texte('document_btp.editeur.unites.titre'),
      html: `<p>${texteHtml('document_btp.editeur.unites.equivalence_titre', { apres: unite, facteur: formatLibre(conv.facteur.toString(), 6), avant: l.lig_unt_code })}</p>
        <ul>${lignes}</ul>
        ${qteModifiable ? `<p class="aide">${texteHtml('document_btp.editeur.unites.qte', { avant: formatLibre(l.lig_qte, 6), apres: formatLibre(conv.qte, 6), unite_avant: l.lig_unt_code, unite_apres: unite })}</p>` : ''}
        <label class="case"><input type="checkbox" data-memoriser> ${texteHtml('document_btp.editeur.unites.memoriser')}</label>`,
      boutons: [
        // Même quantité physique par défaut (T1223d, M4) : 3 m² deviennent 1 plaque, pas 3 plaques.
        ...(qteModifiable ? [{ libelle: texte('document_btp.editeur.unites.convertir_qte'), valeur: lire('PRIX_QTE'), principal: true }] : []),
        { libelle: texte('document_btp.editeur.unites.convertir'), valeur: lire('PRIX'), principal: !qteModifiable },
        { libelle: texte('document_btp.editeur.unites.aucun'), valeur: lire('AUCUN') },
      ],
      valeurAnnulation: null,
    }).then(appliquer).finally(() => this.grille.focus?.());
    return true;
  }

  /** Unité sans conversion connue pour l'article de la ligne (T1223c, Q13). */
  signalerSansConversion(l, e, unite) {
    const idElement = this.idElement(l);
    const article = e.code || String(e.libelle_html ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
    this.surMessage?.(texte('document_btp.editeur.unites.sans_conversion', { avant: l.lig_unt_code, apres: unite, article }), {
      niveau: 'avertissement',
      details: this.surOuvrirElement
        ? [{ libelle: null, message: texte('document_btp.editeur.unites.ouvrir_article'), aller: () => this.surOuvrirElement(idElement, null) }]
        : [],
    });
  }

  /**
   * Choix « ne plus demander pour ce document » de la conversion d'unité (Q6) : gardé dans le navigateur par document,
   * repris à la réouverture (PRIX, PRIX_QTE ou AUCUN).
   */
  get choixConversion() {
    const cle = this.#cleConversion();
    if (!cle) return this._choixConversion ?? null;
    try { return localStorage.getItem(cle) ?? this._choixConversion ?? null; } catch { return this._choixConversion ?? null; }
  }

  set choixConversion(choix) {
    this._choixConversion = choix;
    const cle = this.#cleConversion();
    if (!cle) return;
    try { if (choix) localStorage.setItem(cle, choix); else localStorage.removeItem(cle); } catch { /* stockage indisponible : mémoire seule */ }
  }

  #cleConversion() {
    const id = this.saisie?.document?.ent_groupe_id ?? this.saisie?.document?.ent_id;
    return id && Number(id) > 0 ? `logibtp.conversionUnite.${id}` : null;
  }

  /**
   * Compte comptable (grille ou détail) : code sans espaces, 20 caractères ; vide = compte hérité. Unité (détail de la
   * ligne) : même conversion du prix que dans la grille.
   */
  modifierLigne(id, champ, valeur) {
    if (champ === 'lig_unt_code') {
      const unite = String(valeur ?? '').trim().slice(0, 10) || null;
      if (this.changerUnite(id, unite)) return;
      valeur = unite;
    }
    if (champ === 'lig_pv_affiche') { this.imposerPvAffiche(id, valeur); return; }
    super.modifierLigne(id, champ, champ === 'lig_cpt_code' ? String(valeur ?? '').trim().slice(0, 20) || null : valeur);
  }

  /**
   * PV affiché saisi (panneau de détail ou colonne PV net d'une ligne sans remise) : il est imposé, sans cocher à part
   * « PV affiché fixe » ; le PV fixe, exclusif, est retiré ; vide : blocage retiré (T1225a, N5).
   */
  imposerPvAffiche(id, valeur) {
    const v = valeur === '' || valeur === undefined ? null : valeur;
    this.magasin.modifier((d) => {
      const x = d.lignes.find((y) => y.lig_id === id);
      x.lig_pv_affiche = v;
      x.lig_pv_affiche_fixe = v !== null;
      if (v !== null) x.lig_pv_fixe = false;
      this.regles.apresModification(d, id, 'lig_pv_affiche_fixe');
    }, texte('document_btp.etapes.pv_affiche_fixe'));
  }

  /** Pièce d'achat ou de sous-traitance : le prix saisi dans la colonne PV est le PA (T1225a, N14). */
  prixSaisiEnPa() { return estFamilleAchat(this.definition.type?.tyd_famille); }

  /** PV net saisissable : ligne de prix chiffrée sans remise ni prorata (PV net = PV affiché) (T1225a, N5). */
  pvNetSaisissable(l) {
    return this.saisissable(l) && estChiffree(l) && this.regles.estLigneDePrix(this.saisie.lignes, l)
      && Number(l.lig_coef_remise ?? 1) === 1 && Number(l.lig_coef_prorata ?? 1) === 1;
  }

  modifierCellule(id, champ, brut, colonne) {
    if (champ === 'lig_unt_code' || champ === 'lig_cpt_code') {
      this.modifierLigne(id, champ, brut);
      return true;
    }
    if (champ === 'lig_nat_id') {
      this.magasin.modifier((d) => { d.lignes.find((y) => y.lig_id === id).lig_nat_id = brut === '' || brut === null ? null : Number(brut); }, texte('document_btp.etapes.nature'));
      return true;
    }
    if (champ === 'lig_cha_id') {
      this.magasin.modifier((d) => { d.lignes.find((y) => y.lig_id === id).lig_cha_id = brut === '' || brut === null ? null : Number(brut); }, texte('document_btp.etapes.chantier_ligne'));
      return true;
    }
    if (champ === 'lig_pv_affiche') {
      const valeur = lireNombre(brut);
      if (valeur === undefined) { this.surMessage?.(texte('document_btp.editeur.nombre_invalide')); return false; }
      this.imposerPvAffiche(id, valeur);
      return true;
    }
    if (champ !== 'lig_pv') return super.modifierCellule(id, champ, brut, colonne);
    const valeur = lireNombre(brut);
    if (valeur === undefined) { this.surMessage?.(texte('document_btp.editeur.nombre_invalide')); return false; }
    // Achat et sous-traitance : le prix saisi est le prix d'achat (PV = PA, sans coefficients, comme une ligne reprise
    // de la bibliothèque) ; il reste comparable à la bibliothèque (T1225a, N14 : il devenait un PV fixe).
    const ligne = this.saisie.lignes.find((y) => y.lig_id === id);
    if (this.prixSaisiEnPa() && ligne && !this.estCompose(ligne)) {
      this.magasin.modifier((d) => {
        const x = d.lignes.find((y) => y.lig_id === id);
        Object.assign(x, { lig_pa: valeur, lig_coef_fg: '1', lig_coef_benef: '1', lig_pv_fixe: false });
        this.regles.apresModification(d, id, 'lig_pa');
      }, texte('document_btp.etapes.pa'));
      return true;
    }
    this.magasin.modifier((d) => {
      const x = d.lignes.find((y) => y.lig_id === id);
      x.lig_pv = valeur;
      x.lig_pv_fixe = valeur !== null;
      this.regles.apresModification(d, id, 'lig_pv_fixe');
    }, texte('document_btp.etapes.pv_fixe'));
    return true;
  }

  /**
   * Compte comptable de la ligne ({ code, herite, origine, detail } ou null) : règle de comptes.js, avec les natures,
   * les taux de TVA, le type du document et la règle de ventilation posée par la page (regleVentilation).
   */
  compteLigne(l) {
    return compteLigne(l, {
      natures: this.natures ?? [], typeDocument: this.definition.type?.tyd_code ?? null,
      tauxTva: this.definition.taux_tva ?? [], regle: this.regleVentilation ?? null, compteTiers: this.compteTiersDocument(),
    });
  }

  /**
   * Compte de produit ou de charge du tiers du document (relation selon la famille), lu une fois par tiers par
   * `chargerComptesTiers(id)` posé par la page ; la grille est redessinée à son arrivée. null : inconnu ou aucun.
   */
  compteTiersDocument() {
    const id = Number(this.saisie?.document?.ent_tiers_id) || null;
    if (!id || !this.chargerComptesTiers) return null;
    this.comptesTiers ??= new Map();
    if (!this.comptesTiers.has(id)) {
      this.comptesTiers.set(id, {});
      Promise.resolve(this.chargerComptesTiers(id)).then((c) => {
        this.comptesTiers.set(id, c ?? {});
        if (c && Object.values(c).some(Boolean)) this.grille?.rendre();
      }).catch(() => {});
    }
    return this.comptesTiers.get(id)?.[relationTiers(this.definition.type?.tyd_famille ?? 'V')] ?? null;
  }

  /** Variables de libellé : données génériques + variables de calcul et de métré. */
  variablesLibelle() {
    const calcul = new Set();
    for (const v of this.resultat.variables) calcul.add(`${v.var_portee}${v.var_nom}`);
    for (const m of this.saisie.metres) if (m.mtr_variable) calcul.add(m.mtr_variable.trim());
    return [...super.variablesLibelle(), ...[...calcul].sort().map((v) => ({ valeur: `{{${v}}}`, libelle: texte('document_btp.donnees.variable', { variable: `{{${v}}}` }) }))];
  }

  actions() {
    return { ...super.actions(), ouvrirMetre: (id) => this.creerMetre(id) };
  }

  // ---------------------------------------------------------------- hôte du panneau de métré

  metreDeLigne(ligId) {
    const l = this.saisie.lignes.find((x) => x.lig_id === ligId);
    return l && this.saisie.metres.some((m) => m.mtr_id === l.lig_mtr_id && m.mtr_lig_id === ligId) ? l.lig_mtr_id : null;
  }

  /** Métré du document (sans ligne), ou null. */
  metreDocument() {
    return this.saisie.metres.find((m) => m.mtr_lig_id === null || m.mtr_lig_id === undefined)?.mtr_id ?? null;
  }

  /** Crée le métré du document (une étape d'annulation) ; renvoie son ID (l'existant s'il y en a un). */
  creerMetreDocument() {
    const existant = this.metreDocument();
    if (existant !== null) return existant;
    const mtrId = this.magasin.prochainId();
    const script = `// ${texte('document_btp.editeur.metre_document_commentaire')}
`;
    this.magasin.modifier((d) => {
      d.metres.push({ mtr_id: mtrId, mtr_ent_id: d.document.ent_id ?? null, mtr_lig_id: null, mtr_libelle: null, mtr_unt_code: null, mtr_variable: null, mtr_resultat: null, mtr_script: script });
    }, texte('document_btp.etapes.creation_metre_document'));
    return mtrId;
  }

  /** Titre d'une ligne ; ligne null : le métré du document (notifications, panneau). */
  titreLigne(ligId) {
    return ligId === null || ligId === undefined ? texte('document_btp.editeur.metre_document') : super.titreLigne(ligId);
  }

  /** Section du document : son métré présente les variables du document ($$). */
  variablesDocumentSur(ligId) { return this.saisie.lignes.find((x) => x.lig_id === ligId)?.lig_tyl_id === TL.SECTION; }

  /** Tranche de frais annexes (type F sur la tranche ou une tranche englobante) : ni quantité ni métré. */
  estTrancheFrais(l) {
    return [l, ...ancetres(C, this.saisie.lignes, l.lig_id)].some((x) => (x.lig_type_prix ?? 'V') === 'F');
  }

  /** Lignes chiffrées (hors écart d'arrondi) et tranches (TITRE hors frais annexes). */
  peutAvoirMetre(ligId) {
    const l = this.saisie.lignes.find((x) => x.lig_id === ligId);
    if (!l) return false;
    if (l.lig_tyl_id === TL.TITRE) return !this.estTrancheFrais(l);
    return estChiffree(l) && !l.lig_is_ecart_arrondi;
  }

  /**
   * F4 : ouvre le métré de la ligne chiffrée ou de la tranche, en le créant au besoin (une seule étape d'annulation).
   * Tranche : ses définitions $ de la grille sont converties dans le script (déclarations et affectations dans leur
   * ordre, même calcul) puis retirées ; le script renvoie la quantité de la tranche (1 par défaut).
   */
  creerMetre(id) {
    const l = this.saisie.lignes.find((x) => x.lig_id === id);
    if (this.variablesDocumentSur(id)) { this.ouvrirMetreExterne?.(id, null); return; }
    if (!this.peutAvoirMetre(id)) { this.surMessage?.(texte('document_btp.editeur.metre_chiffrees')); return; }
    let mtrId = this.metreDeLigne(id);
    if (mtrId === null) {
      mtrId = this.magasin.prochainId();
      const qte = l.lig_qte !== null && l.lig_qte !== undefined && l.lig_qte !== '' ? String(l.lig_qte).replace(',', '.') : null;
      const tranche = l.lig_tyl_id === TL.TITRE;
      const definitions = tranche ? this.saisie.variables.filter((v) => v.var_lig_id === id && (v.var_mtr_id === null || v.var_mtr_id === undefined) && v.var_portee === '$') : [];
      // Script de départ : la quantité saisie (tranche : ses variables $ converties, quantité 1 par défaut).
      const script = tranche
        ? scriptDepuisDefinitions(definitions, { commentaire: texte('document_btp.editeur.metre_tranche_commentaire'), renvoyer: qte ?? '1' })
        : `// ${texte('document_btp.editeur.metre_commentaire')}\nRenvoyer ${qte ?? '0'}`;
      const retirees = new Set(definitions.map((v) => v.var_id));
      this.magasin.modifier((d) => {
        d.metres.push({ mtr_id: mtrId, mtr_lig_id: id, mtr_libelle: null, mtr_unt_code: l.lig_unt_code ?? null, mtr_variable: null, mtr_resultat: null, mtr_script: script });
        if (retirees.size) d.variables = d.variables.filter((v) => !retirees.has(v.var_id));
        const x = d.lignes.find((y) => y.lig_id === id);
        x.lig_mtr_id = mtrId;
        x.lig_qte_source = 'M';
      }, texte(tranche ? 'document_btp.etapes.creation_metre_tranche' : 'document_btp.etapes.creation_metre'));
    }
    this.ouvrirMetreExterne?.(id, mtrId);
  }
}
