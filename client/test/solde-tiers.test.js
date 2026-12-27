import { describe, it, expect } from 'vitest';
import { soldeTiers, soldeNet, sommeARattacher } from '../src/app/annuaire/solde-tiers.js';

// Onglet « Solde » de la fiche tiers (campagne T1223d, S10-4) : dû, échu, retenues non exigibles, par pièce et au total.
const JOUR = '2026-12-24';
const e = (id, piece, reste, options = {}) => ({ id, piece_id: piece, piece: `SI-${piece}`, type: 'Facture', sens: 'E', nature: 'NORMALE', date: '2027-01-31', reste, exigible_caution: '0', ...options });

describe('solde d\'un tiers', () => {
  it('SCI Les Érables : dû 7 515,14, échu 2 116,00, retenues non exigibles 558,32', () => {
    const s = soldeTiers([
      e(1, 10, '2116.00', { date: '2026-12-01' }), e(2, 10, '92.00', { nature: 'RETENUE', date: null }),
      e(3, 11, '4840.82'), e(4, 11, '466.32', { nature: 'RETENUE', date: null }),
      e(5, 12, '80', { sens: 'D' }),
    ], 'E', JOUR);
    expect([s.du, s.echu, s.non_exigible]).toEqual(['7515.14', '2116', '558.32']);
    expect(s.pieces.map((p) => [p.id, p.du, p.echu, p.non_exigible])).toEqual([[10, '2208', '2116', '92'], [11, '5307.14', '0', '466.32']]);
  });

  it('un avoir se déduit, une échéance du jour n\'est pas échue, une part cautionnée l\'est à la date de la pièce', () => {
    const s = soldeTiers([
      e(1, 1, '100', { date: '2026-12-01' }), e(2, 2, '-30', { date: '2026-12-10' }), e(3, 3, '50', { date: JOUR }),
      e(4, 4, '20', { nature: 'RETENUE', date: null, date_piece: '2026-11-01', exigible_caution: '15' }),
    ], 'E', JOUR);
    expect([s.du, s.echu, s.non_exigible]).toEqual(['140', '85', '5']);
  });

  it('retenue libérée et échue : exigible', () => {
    const s = soldeTiers([e(1, 1, '20', { nature: 'RETENUE', date: '2026-12-01' })], 'E', JOUR);
    expect([s.du, s.echu, s.non_exigible]).toEqual(['20', '20', '0']);
  });

  it('rien à régler', () => expect(soldeTiers([], 'E', JOUR)).toEqual({ du: '0', echu: '0', non_exigible: '0', pieces: [] }));
});

describe('solde net des règlements non pointés (B1226B-N13)', () => {
  it('l\'encaissé non pointé se déduit du dû, dans son sens seulement', () => {
    const s = soldeTiers([e(1, 1, '12000.00')], 'E', JOUR);
    const r = [{ sens: 'E', non_pointe: '9853.55' }, { sens: 'E', non_pointe: '0' }, { sens: 'D', non_pointe: '50' }];
    expect(soldeNet(s, r, 'E')).toMatchObject({ du: '12000', non_pointe: '9853.55', net: '2146.45' });
  });
  it('avance sans pièce : solde négatif', () => expect(soldeNet(soldeTiers([], 'E', JOUR), [{ sens: 'E', non_pointe: '100' }], 'E')).toMatchObject({ non_pointe: '100', net: '-100' }));
});

describe('argent à rattacher (B1227A)', () => {
  const r = [{ sens: 'E', non_pointe: '7057.80' }, { sens: 'D', non_pointe: '50' }];
  it('signalé tant qu\'une échéance du même sens reste due', () => {
    expect(sommeARattacher([e(1, 1, '9853.55')], r, 'E')).toBe('7057.8');
    expect(sommeARattacher([e(1, 1, '9853.55')], r, 'D')).toBeNull();
  });
  it('rien à signaler : tout est pointé, ou plus rien n\'est dû (avance)', () => {
    expect(sommeARattacher([e(1, 1, '100')], [{ sens: 'E', non_pointe: '0' }], 'E')).toBeNull();
    expect(sommeARattacher([], r, 'E')).toBeNull();
  });
});
