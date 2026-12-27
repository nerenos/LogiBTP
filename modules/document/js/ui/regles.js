import { CFG_LIGNES as C, ancetres, descendants, parId } from '@logibtp/socle/ui';
import { TL, estChiffree, estPied, accepteEnfants, estTranche } from '../src/index.js';

/** Clé de lig_proprietes : coefficients d'un élément de la bibliothèque avant son entrée dans un ouvrage. */
const COEFS_HORS_OUVRAGE = 'coefs_hors_ouvrage';

/**
 * Règles de saisie des lignes de document : héritages obligatoires et TVA (sections 4, 11 et 14).
 * Classe mère : une spécialisation ajoute ses champs hérités et ses propagations (champsHeritesOuvrage,
 * apresModification).
 */
export class ReglesDocument {
  /** Champs qu'une composante reprend de son ouvrage. */
  get champsHeritesOuvrage() { return ['lig_coef_remise']; }

  ouvrageAncetre(lignes, id) { return ancetres(C, lignes, id).find((a) => a.lig_tyl_id === TL.OUVRAGE) ?? null; }
  titreAncetre(lignes, id) { return ancetres(C, lignes, id).find((a) => a.lig_tyl_id === TL.TITRE) ?? null; }
  estLigneDePrix(lignes, l) { return estChiffree(l) && !this.ouvrageAncetre(lignes, l.lig_id); }

  /**
   * Taux par défaut d'une nouvelle ligne de prix : titre le plus proche, sinon taux du document (`ent_tva_id`), sinon
   * taux par défaut du paramétrage, sinon le premier.
   */
  tauxParDefaut(lignes, id, tauxTva, document = null) {
    for (const t of ancetres(C, lignes, id)) if (t.lig_tyl_id === TL.TITRE && t.lig_tva_id) return t.lig_tva_id;
    if (document?.ent_tva_id && tauxTva?.some((t) => t.ttv_id === document.ent_tva_id)) return document.ent_tva_id;
    return (tauxTva?.find((t) => t.ttv_defaut) ?? tauxTva?.[0])?.ttv_id ?? null;
  }

  /**
   * Après insertion ou déplacement : une ligne entrée dans un ouvrage devient composante
   * (TVA à NULL, hérite du type de prix, de l'impression et des champs hérités de l'ouvrage) ;
   * sortie d'un ouvrage, elle redevient ligne de prix avec le taux du titre le plus proche.
   */
  appliquerContexte(brouillon, id, tauxTva) {
    const lignes = brouillon.lignes;
    const index = parId(C, lignes);
    const l = index.get(id);
    if (!l) return;
    const ouvrage = this.ouvrageAncetre(lignes, id);
    const parent = index.get(l.lig_parent_id);
    const cibles = [l, ...[...descendants(C, lignes, id)].map((d) => index.get(d))];
    if (parent && (parent.lig_type_prix ?? 'V') !== 'V') for (const c of cibles) c.lig_type_prix = parent.lig_type_prix;
    if (parent?.lig_is_non_editee) for (const c of cibles) c.lig_is_non_editee = true;
    this.#garderOuRendreCoefs(l, cibles, ouvrage);
    if (ouvrage) {
      for (const c of cibles) {
        if (estChiffree(c)) { c.lig_tva_id = null; c.lig_taux_tva = null; c.lig_qte_type ??= 'R'; }
        for (const k of this.champsHeritesOuvrage) c[k] = ouvrage[k] ?? 1;
      }
    } else if (estChiffree(l)) {
      l.lig_tva_id ??= this.tauxParDefaut(lignes, id, tauxTva, brouillon.document);
      l.lig_taux_tva = null;
      for (const c of cibles) if (c !== l && estChiffree(c)) { c.lig_tva_id = null; c.lig_taux_tva = null; }
    }
    // Tranche insérée (ensemble de la bibliothèque, collage) : ses lignes de prix sans taux prennent le taux par défaut.
    if (estTranche(l)) {
      for (const c of cibles) {
        if (c !== l && !c.lig_tva_id && this.estLigneDePrix(lignes, c)) c.lig_tva_id = this.tauxParDefaut(lignes, c.lig_id, tauxTva, brouillon.document);
      }
    }
  }

  /**
   * Un élément de la bibliothèque entré dans un ouvrage en prend les coefficients ; les siens (et ceux de son contenu)
   * sont gardés sur la ligne et rendus à sa sortie : un même ouvrage garde le même prix (T1223d, S7-3).
   */
  #garderOuRendreCoefs(l, cibles, ouvrage) {
    if (ouvrage) {
      if (!l.lig_art_id || l.lig_proprietes?.[COEFS_HORS_OUVRAGE]) return;
      for (const c of cibles) {
        if (estChiffree(c)) c.lig_proprietes = { ...(c.lig_proprietes ?? {}), [COEFS_HORS_OUVRAGE]: Object.fromEntries(this.champsHeritesOuvrage.map((k) => [k, c[k] ?? 1])) };
      }
      return;
    }
    if (!l.lig_proprietes?.[COEFS_HORS_OUVRAGE]) return;
    for (const c of cibles) {
      const { [COEFS_HORS_OUVRAGE]: gardes, ...reste } = c.lig_proprietes ?? {};
      if (gardes) Object.assign(c, gardes, { lig_proprietes: reste });
    }
  }

  /** Propagations après la modification d'un champ, dans la même étape d'annulation. */
  apresModification(brouillon, id, champ) {
    const lignes = brouillon.lignes;
    const index = parId(C, lignes);
    const l = index.get(id);
    if (!l) return;
    const desc = () => [...descendants(C, lignes, id)].map((d) => index.get(d));
    if (champ === 'lig_type_prix') for (const d of desc()) d.lig_type_prix = l.lig_type_prix;
    // Frais annexes : jamais imprimés (le moteur le force aussi).
    if (l.lig_type_prix === 'F' && (champ === 'lig_type_prix' || champ === 'lig_is_non_editee')) l.lig_is_non_editee = true;
    if (champ === 'lig_type_prix' && l.lig_type_prix === 'F') for (const d of desc()) d.lig_is_non_editee = true;
    if (champ === 'lig_is_non_editee') for (const d of desc()) d.lig_is_non_editee = l.lig_is_non_editee;
    if (l.lig_tyl_id === TL.OUVRAGE && this.champsHeritesOuvrage.includes(champ)) for (const d of desc()) d[champ] = l[champ];
    if (champ === 'lig_tva_id') l.lig_taux_tva = null;
    // Taux d'un titre : imposé à toute sa descendance (sous-titres et lignes de prix).
    if (champ === 'lig_tva_id' && l.lig_tyl_id === TL.TITRE && l.lig_tva_id) this.appliquerTauxTitre(brouillon, id);
    if (champ === 'lig_numerotation') l.lig_num_manuelle = !!l.lig_numerotation;
  }

  /** Le taux du titre écrase celui de ses sous-titres et de toutes ses lignes de prix descendantes. */
  appliquerTauxTitre(brouillon, titreId) {
    const lignes = brouillon.lignes;
    const index = parId(C, lignes);
    const t = index.get(titreId);
    // Titre sans taux : rien à imposer (B1226B : le réappliquer effaçait la TVA de ses lignes).
    if (!t?.lig_tva_id) return;
    for (const d of descendants(C, lignes, titreId)) {
      const x = index.get(d);
      if (x.lig_tyl_id === TL.TITRE || this.estLigneDePrix(lignes, x)) { x.lig_tva_id = t.lig_tva_id; x.lig_taux_tva = null; }
    }
  }

  /** Le taux du document (`ent_tva_id`, sinon celui du paramétrage) écrase celui de tous les titres et de toutes les lignes de prix. */
  appliquerTauxDocument(brouillon, taux) {
    if (!taux) return;
    for (const x of brouillon.lignes) {
      if (x.lig_tyl_id === TL.TITRE || this.estLigneDePrix(brouillon.lignes, x)) { x.lig_tva_id = taux; x.lig_taux_tva = null; }
    }
  }

  /** Marqueur visuel d'hétérogénéité de TVA d'un titre, calculé à chaque rendu. */
  heterogeneiteTva(lignes, titre, libelleTaux) {
    const index = parId(C, lignes);
    const compte = new Map();
    for (const d of descendants(C, lignes, titre.lig_id)) {
      const x = index.get(d);
      if (!this.estLigneDePrix(lignes, x)) continue;
      compte.set(x.lig_tva_id, (compte.get(x.lig_tva_id) ?? 0) + 1);
    }
    const heterogene = [...compte.keys()].some((k) => k !== titre.lig_tva_id);
    const detail = [...compte].map(([k, n]) => `${libelleTaux(k)} : ${n} ligne${n > 1 ? 's' : ''}`).join(', ');
    return { heterogene, detail };
  }

  /** Contrôle de dépôt : type accepté comme parent, pied en fin de document, pas dans son propre sous-arbre. */
  depotAutorise(lignes, ids, cible, position) {
    const index = parId(C, lignes);
    const deplaces = ids.map((i) => index.get(i));
    if (!cible) return true;
    for (const id of ids) {
      if (id === cible.lig_id || descendants(C, lignes, id).has(cible.lig_id)) return false;
    }
    const parent = position === 'enfant' ? cible : index.get(cible.lig_parent_id) ?? null;
    const pied = deplaces.some(estPied);
    if (pied) {
      if (parent) return false;
      if (!estPied(cible) && position !== 'apres') return false;
      return true;
    }
    if (parent && !accepteEnfants(parent)) return false;
    // Une section reste à la racine.
    if (parent && deplaces.some((l) => l?.lig_tyl_id === TL.SECTION)) return false;
    if (!parent && estPied(cible) && position !== 'avant') return false;
    if (!parent && estPied(cible)) {
      const racine = lignes.filter((l) => !l.lig_parent_id).sort((a, b) => a.lig_ordre - b.lig_ordre);
      const i = racine.findIndex((x) => x.lig_id === cible.lig_id);
      if (i > 0 && estPied(racine[i - 1])) return false;
    }
    return true;
  }
}
