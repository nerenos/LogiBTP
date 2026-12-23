import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/app/api.js', () => ({ api: {} }));
const { repartirDepuisPiece } = await import('../src/app/pages/reglements.js');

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
