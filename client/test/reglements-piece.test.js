import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/app/api.js', () => ({ api: {} }));
const { repartirDepuisPiece } = await import('../src/app/pages/reglements.js');
const exigibilite = await import('../src/app/documents/exigibilite.js');

/** Échéance ouverte → { id, date, reste } (comme aRepartir de la page). */
const aRepartir = (e) => ({ id: e.id, date: e.date, reste: e.reste });
const echeances = [
  { id: 1, piece_id: 10, date: '2026-01-10', reste: '100' },
  { id: 2, piece_id: 20, date: '2026-02-10', reste: '300' },
  { id: 3, piece_id: 20, date: null, reste: '50' }, // retenue de garantie, sans date
  { id: 4, piece_id: 30, date: '2026-03-10', reste: '200' },
];
const servi = (r) => Object.fromEntries(r.pointages.map((p) => [p.id, String(p.montant)]));

describe('Répartir depuis une pièce (T1223a, lot 14)', () => {
  it('sert d\'abord la pièce, retenue comprise', () => {
    const r = repartirDepuisPiece('350', echeances, 20, aRepartir);
    expect(servi(r)).toEqual({ 2: '300', 3: '50' });
    expect(r.autresPieces).toBe(false);
  });
  it('puis les autres, la plus ancienne d\'abord, et le signale', () => {
    const r = repartirDepuisPiece('400', echeances, 20, aRepartir);
    expect(servi(r)).toEqual({ 2: '300', 3: '50', 1: '50' });
    expect(r.autresPieces).toBe(true);
  });
  it('sans pièce : la plus ancienne d\'abord', () => {
    const r = repartirDepuisPiece('150', echeances, null, aRepartir);
    expect(servi(r)).toEqual({ 1: '100', 2: '50' });
    expect(r.autresPieces).toBe(false);
  });
});

describe('Retenue de garantie non exigible (T1223c, lot 9)', () => {
  const facture = [
    { id: 1, piece_id: 26, nature: 'NORMALE', date: '2026-01-31', reste: '6390.45' },
    { id: 2, piece_id: 26, nature: 'RETENUE', date: null, date_piece: '2026-01-01', reste: '609.55', exigible_caution: 0 },
  ];
  const repartir = (montant, l = facture, piece = 26) => repartirDepuisPiece(montant, l, piece, exigibilite.aRepartir);

  it('n\'est jamais proposée, et le surplus est signalé', () => {
    const r = repartir('7000');
    expect(servi(r)).toEqual({ 1: '6390.45' });
    expect(r.retenueEcartee).toBe(true);
  });
  it('surplus servi sur une autre pièce, retenue signalée', () => {
    const r = repartir('7000', [...facture, { id: 3, piece_id: 30, nature: 'NORMALE', date: '2026-02-28', reste: '1000' }]);
    expect(servi(r)).toEqual({ 1: '6390.45', 3: '609.55' });
    expect(r.retenueEcartee).toBe(true);
  });
  it('rien à signaler quand le montant tient dans les échéances proposées', () => {
    expect(repartir('6000').retenueEcartee).toBe(false);
    expect(repartir('6000', facture, null).retenueEcartee).toBe(false);
    expect(repartir('7000', facture, null).retenueEcartee).toBe(true);
  });
  it('libérée ou cautionnée : proposée', () => {
    const liberee = repartir('7000', [facture[0], { ...facture[1], date: '2026-12-01' }]);
    expect(servi(liberee)).toEqual({ 1: '6390.45', 2: '609.55' });
    expect(liberee.retenueEcartee).toBe(false);
    expect(servi(repartir('7000', [facture[0], { ...facture[1], exigible_caution: '200' }]))).toEqual({ 1: '6390.45', 2: '200' });
  });
  it('montant non exigible : reste hors part cautionnée, nul une fois libérée', () => {
    expect(exigibilite.retenueNonExigible(facture)).toBe('609.55');
    expect(exigibilite.retenueNonExigible([{ ...facture[1], exigible_caution: '200' }])).toBe('409.55');
    expect(exigibilite.retenueNonExigible([{ ...facture[1], date: '2026-12-01' }])).toBe('0');
  });
});
