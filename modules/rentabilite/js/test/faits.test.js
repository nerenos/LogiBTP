import { describe, it, expect } from 'vitest';
import { arbreFaits, niveauxFaits, NIVEAU_FAITS, SOURCE_FAIT } from '../src/index.js';

const F = (id, { nat = null, ent = null, source = SOURCE_FAIT.DOCUMENT, pa = 10, libelle = '', indicateur = 'DEBOURSE' } = {}) => ({
  afa_id: id, afa_nat_id: nat, afa_ent_id: ent, afa_source_type: source, afa_montant_pa: pa, afa_montant_pr: pa, afa_montant_pv: 0, afa_heures: null,
  afa_libelle: libelle, afa_indicateur: indicateur,
});
const PIECES = {
  1: { type: 'A_FACTURE', type_libelle: 'Facture fournisseur', numero: 'FF1', tiers: 'Point P' },
  2: { type: 'A_FACTURE', type_libelle: 'Facture fournisseur', numero: 'FF2', tiers: 'Leroy' },
  3: { type: 'ST_FACTURE', type_libelle: 'Facture de sous-traitance', numero: 'FS1', tiers: 'Élec Plus', annulee: true },
};
const FAITS = [
  F(1, { nat: 2, ent: 1 }), F(2, { nat: 2, ent: 2, pa: 5 }), F(3, { nat: 3, ent: 1 }), F(4, { nat: 3, ent: 3 }),
  F(5, { nat: 3, source: SOURCE_FAIT.POINTAGE, libelle: 'Jean Dupont', pa: 7 }),
];
const tiers = (f, p) => p?.tiers || (f.afa_source_type === SOURCE_FAIT.POINTAGE ? f.afa_libelle : '');

describe('Parcours hiérarchique des faits', () => {
  it('niveaux : inconnus retirés, doublons ignorés, manquants ajoutés à la fin', () => {
    const n = niveauxFaits([{ code: 'TIERS', actif: false }, { code: 'XX' }, { code: 'TIERS' }, { code: 'NATURE' }]);
    expect(n.map((x) => x.code)).toEqual([NIVEAU_FAITS.TIERS, NIVEAU_FAITS.NATURE, NIVEAU_FAITS.TYPE, NIVEAU_FAITS.PIECE, NIVEAU_FAITS.FACTURE]);
    expect(n[0].actif).toBe(false);
    // Par défaut, tout est montré sauf la facture (à cocher).
    expect(niveauxFaits(null).filter((x) => !x.actif).map((x) => x.code)).toEqual([NIVEAU_FAITS.FACTURE]);
  });

  it('niveau Facture : parts de réception groupées par facture, « Sans facture » en dernier', () => {
    const pieces = { 10: { type: 'A_RECEPTION', type_libelle: 'Réception', numero: 'BR1' }, 11: { type: 'A_FACTURE', type_libelle: 'Facture fournisseur', numero: 'FA1' } };
    const faits = [
      { ...F(1, { ent: 10, pa: 80 }), afa_facture_ent_id: 11 }, { ...F(2, { ent: 10, pa: 20 }), afa_facture_ent_id: null },
      { ...F(3, { ent: 11, pa: 3 }), afa_facture_ent_id: null },
    ];
    const a = arbreFaits(faits, pieces, { niveaux: [{ code: NIVEAU_FAITS.FACTURE, actif: true }, { code: NIVEAU_FAITS.NATURE, actif: false },
      { code: NIVEAU_FAITS.TYPE, actif: false }, { code: NIVEAU_FAITS.TIERS, actif: false }, { code: NIVEAU_FAITS.PIECE, actif: false }] });
    expect(a.niveaux).toEqual([NIVEAU_FAITS.FACTURE]);
    expect(a.enfants.map((n) => [n.libelle, n.totaux.pa.toString(), n.entId])).toEqual([['Facture fournisseur FA1', '80', 11], ['Sans facture', '23', undefined]]);
    expect(a.total.pa.toString()).toBe('103');
  });

  it('nature › type › tiers › pièce, totaux par étape, pièce annulée masquée', () => {
    const a = arbreFaits(FAITS, PIECES, { tiers, libelleNature: (id) => `N${id}` });
    expect(a.masques).toBe(1);
    expect(a.niveaux).toEqual(['NATURE', 'TYPE', 'TIERS', 'PIECE']);
    expect(a.enfants.map((n) => n.libelle)).toEqual(['N2', 'N3']);
    expect(a.enfants[0].totaux.pa.toString()).toBe('15');
    const n3 = a.enfants[1];
    expect(n3.enfants.map((n) => n.libelle)).toEqual(['Facture fournisseur', 'Pointages']);
    expect(n3.enfants[1].enfants[0].libelle).toBe('Jean Dupont');
    const piece = n3.enfants[0].enfants[0].enfants[0];
    expect(piece).toMatchObject({ niveau: 'PIECE', libelle: 'Facture fournisseur FF1', entId: 1 });
    expect(piece.faits.map((f) => f.afa_id)).toEqual([3]);
    expect(a.total.pa.toString()).toBe('32');
  });

  it('étapes passées ou réordonnées ; nature passée quand une seule nature', () => {
    const a = arbreFaits(FAITS, PIECES, { tiers, niveaux: [{ code: 'TIERS', actif: true }, { code: 'NATURE', actif: false }, { code: 'TYPE', actif: false }, { code: 'PIECE', actif: false }] });
    expect(a.niveaux).toEqual(['TIERS']);
    expect(a.enfants.map((n) => n.libelle)).toEqual(['Jean Dupont', 'Leroy', 'Point P']);
    expect(a.enfants[2].faits.length).toBe(2);
    const une = arbreFaits(FAITS.filter((f) => f.afa_nat_id === 2), PIECES, { tiers });
    expect(une.niveaux).toEqual(['TYPE', 'TIERS', 'PIECE']);
    const aucune = arbreFaits(FAITS, PIECES, { tiers, annulees: true, niveaux: Object.values(NIVEAU_FAITS).map((code) => ({ code, actif: false })) });
    expect(aucune.enfants).toEqual([]);
    expect(aucune.faits.length).toBe(5);
  });

  it('sans tiers en dernier ; un total par indicateur quand le chiffre en mêle plusieurs', () => {
    const faits = [F(1, { ent: 1 }), F(2, { source: SOURCE_FAIT.TACHE, indicateur: 'ENGAGE' })];
    const a = arbreFaits(faits, PIECES, { tiers, niveaux: [{ code: 'TIERS', actif: true }] });
    expect(a.enfants.map((n) => n.libelle)).toEqual(['Point P', 'Sans tiers']);
    expect(a.parIndicateur.map((x) => x.indicateur)).toEqual(['DEBOURSE', 'ENGAGE']);
  });
});
