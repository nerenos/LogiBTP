// Pastille de marque du Magasin (T1225a, N6) : les articles en dotation du même code sont retenus.
import { describe, it, expect } from 'vitest';
import { articleDeMarque } from '../src/app/stock/magasin.js';

describe('pastille de marque du Magasin', () => {
  it('article marqué ou en dotation du même code', () => {
    expect(articleDeMarque({ marques: [], dotation: 'EPI' }, 'EPI')).toBe(true);
    expect(articleDeMarque({ marques: ['EPI'], dotation: null }, 'EPI')).toBe(true);
    expect(articleDeMarque({ marques: [], dotation: 'OUTILLAGE' }, 'EPI')).toBe(false);
    expect(articleDeMarque({ marques: [] }, null)).toBe(true);
  });
});
