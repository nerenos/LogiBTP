// Module Rentabilité : parcours hiérarchique des faits d'un chiffre (page des faits). Les faits se regroupent selon des
// niveaux choisis et ordonnés par l'utilisateur (nature, type de pièce, tiers, pièce, facture qui a repris le fait), puis
// le détail des lignes ; un niveau peut être passé. Sans métier : l'application dit comment lire la nature, le tiers et le nom d'une pièce.
import { Dz } from '@logibtp/socle';
import { texte } from '@logibtp/socle/dictionnaire';
import { NIVEAU_FAITS } from './codes.js';

/** Niveaux proposés par défaut, dans cet ordre, tous montrés sauf la facture (à cocher : reprise des réceptions par les factures). */
const CACHES_PAR_DEFAUT = new Set([NIVEAU_FAITS.FACTURE]);
export const NIVEAUX_FAITS_DEFAUT = Object.freeze(Object.values(NIVEAU_FAITS).map((code) => Object.freeze({ code, actif: !CACHES_PAR_DEFAUT.has(code) })));

/**
 * Niveaux enregistrés rendus utilisables : codes inconnus retirés, niveaux absents ajoutés à la fin (comme par défaut), chacun
 * une seule fois. niveaux : [{ code, actif }] (préférence du navigateur) ou rien.
 */
export function niveauxFaits(niveaux) {
  const connus = new Set(Object.values(NIVEAU_FAITS));
  const vus = new Set();
  const r = [];
  for (const n of Array.isArray(niveaux) ? niveaux : []) {
    if (!n || !connus.has(n.code) || vus.has(n.code)) continue;
    vus.add(n.code);
    r.push({ code: n.code, actif: n.actif !== false });
  }
  for (const n of NIVEAUX_FAITS_DEFAUT) if (!vus.has(n.code)) r.push({ ...n });
  return r;
}

const somme = (l, champ) => l.reduce((s, f) => (f[champ] === null || f[champ] === undefined ? s : s.plus(Dz(f[champ]))), Dz(0));
const totaux = (l) => ({ pa: somme(l, 'afa_montant_pa'), pr: somme(l, 'afa_montant_pr'), pv: somme(l, 'afa_montant_pv'), heures: somme(l, 'afa_heures') });

/**
 * Arbre des faits. faits : lignes `rentabilite_fait` ; pieces : { [ent_id]: { type, type_libelle, numero, indice, tiers,
 * annulee } } (pièces des faits et factures `afa_facture_ent_id`) ; options : niveaux ([{ code, actif }] dans l'ordre
 * voulu), annulees (montrer les pièces annulées), libelleNature(id), tiers(fait, piece) → nom ou vide, nomPiece(piece, source). Le niveau Nature est passé quand tous
 * les faits ont la même nature (chiffre déjà filtré sur une nature). Rend { niveaux (codes appliqués), enfants, total,
 * parIndicateur, masques } ; un nœud : { niveau, cle, libelle, totaux, enfants } ; une feuille (dernier niveau) porte
 * aussi ses faits ; sans niveau, les faits sont à la racine (`faits`).
 */
export function arbreFaits(faits, pieces, { niveaux, annulees = false, libelleNature = (id) => String(id ?? ''), tiers = (f, p) => p?.tiers ?? '',
  nomPiece = (p, source) => (p ? [p.type_libelle ?? p.type, p.numero].filter(Boolean).join(' ') : texte(`rentabilite.sources.${source}`)) } = {}) {
  let masques = 0;
  const lus = [];
  for (const f of faits) {
    const piece = f.afa_ent_id ? pieces[f.afa_ent_id] ?? null : null;
    if (piece?.annulee && !annulees) { masques += 1; continue; }
    lus.push({ f, piece });
  }
  const natures = new Set(lus.map(({ f }) => f.afa_nat_id ?? null));
  const actifs = niveauxFaits(niveaux).filter((n) => n.actif && !(n.code === NIVEAU_FAITS.NATURE && natures.size <= 1)).map((n) => n.code);
  // Clé, libellé et rang de tri d'un fait à un niveau ; « sans » (non ventilé, sans tiers) toujours en dernier.
  const lire = {
    [NIVEAU_FAITS.NATURE]: ({ f }) => {
      const id = f.afa_nat_id ?? null;
      return { cle: `n${id ?? 0}`, libelle: id === null ? texte('rentabilite.detail.non_ventile') : libelleNature(id), dernier: id === null };
    },
    [NIVEAU_FAITS.TYPE]: ({ f, piece }) => (piece
      ? { cle: `t${piece.type}`, libelle: piece.type_libelle ?? piece.type, dernier: false }
      : { cle: `s${f.afa_source_type}`, libelle: texte(`rentabilite.sources.${f.afa_source_type}`), dernier: false }),
    [NIVEAU_FAITS.TIERS]: ({ f, piece }) => {
      const nom = tiers(f, piece) || '';
      return { cle: `i${nom}`, libelle: nom || texte('rentabilite.faits.sans_tiers'), dernier: !nom };
    },
    [NIVEAU_FAITS.PIECE]: ({ f, piece }) => {
      const nom = nomPiece(piece, f.afa_source_type);
      return piece
        ? { cle: `p${f.afa_ent_id}`, libelle: `${nom}${piece.indice ? ` (${piece.indice})` : ''}`, dernier: false, piece, entId: f.afa_ent_id }
        : { cle: `s${f.afa_source_type}`, libelle: nom, dernier: false };
    },
    // Facture qui a repris le fait (part d'une réception facturée) ; sans : « Sans facture », en dernier.
    [NIVEAU_FAITS.FACTURE]: ({ f }) => {
      const id = f.afa_facture_ent_id ?? null;
      const facture = id ? pieces[id] ?? null : null;
      if (!id) return { cle: 'f0', libelle: texte('rentabilite.faits.sans_facture'), dernier: true };
      const nom = facture ? `${nomPiece(facture)}${facture.indice ? ` (${facture.indice})` : ''}` : `#${id}`;
      return { cle: `f${id}`, libelle: nom, dernier: false, piece: facture, entId: facture ? id : null };
    },
  };
  const grouper = (l, rang, prefixe) => {
    const code = actifs[rang];
    const groupes = new Map();
    for (const x of l) {
      const g = lire[code](x);
      if (!groupes.has(g.cle)) groupes.set(g.cle, { ...g, membres: [] });
      groupes.get(g.cle).membres.push(x);
    }
    return [...groupes.values()]
      .sort((a, b) => (a.dernier - b.dernier) || a.libelle.localeCompare(b.libelle, 'fr', { numeric: true }))
      .map(({ membres, ...g }) => {
        const cle = `${prefixe}/${g.cle}`;
        const feuille = rang === actifs.length - 1;
        return { ...g, niveau: code, cle, totaux: totaux(membres.map((m) => m.f)),
          enfants: feuille ? [] : grouper(membres, rang + 1, cle), faits: feuille ? membres.map((m) => m.f) : null };
      });
  };
  const retenus = lus.map(({ f }) => f);
  const indicateurs = [...new Set(retenus.map((f) => f.afa_indicateur))];
  return {
    niveaux: actifs,
    enfants: actifs.length ? grouper(lus, 0, '') : [],
    faits: actifs.length ? null : retenus,
    total: totaux(retenus),
    // Plusieurs indicateurs (reste à dépenser, à facturer) : un total par indicateur, la somme seule n'aurait pas de sens.
    parIndicateur: indicateurs.length > 1 ? indicateurs.map((i) => ({ indicateur: i, totaux: totaux(retenus.filter((f) => f.afa_indicateur === i)) })) : [],
    masques,
  };
}
