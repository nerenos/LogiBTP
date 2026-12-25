import { describe, it, expect } from 'vitest';
import { lotEnStock, lotEnLigne } from '../src/app/stock/lots-ligne.js';

// Lots saisis dans l'unité de la ligne, gardés en unité de stock (campagne T1223d, S8-4).
describe('quantité d\'un lot dans l\'unité de la ligne', () => {
  it('3 palettes de 60 u : lot de 180 u, réaffiché 3', () => {
    expect(lotEnStock('3', 60)).toBe('180');
    expect(lotEnLigne('180', 60)).toBe('3');
  });
  it('arrondi à la précision du stock ; virgule acceptée ; vide et illisible', () => {
    expect(lotEnStock('1,5', 2.333, 1)).toBe('3.5');
    expect(lotEnStock('', 60)).toBeNull();
    expect(lotEnStock('abc', 60)).toBe('abc');
    expect(lotEnLigne(null, 60)).toBe('');
    expect(lotEnLigne('abc', 60)).toBe('abc');
  });
});
