import { describe, it, expect } from 'vitest';
import { accordNouveau } from '../src/app/accord.js';

describe('Accord de « Nouveau » (T1223d, S12)', () => {
  const feminins = ['réservation', 'entrée', 'commande', 'intervention'];
  it('féminin, voyelle, masculin', () => {
    expect(accordNouveau('Réservation', feminins)).toBe('feminin');
    expect(accordNouveau('Entrée de stock', feminins)).toBe('feminin');
    expect(accordNouveau("Appel d'offres de sous-traitance", feminins)).toBe('voyelle');
    expect(accordNouveau('Écarts d’inventaire', feminins)).toBe('voyelle');
    expect(accordNouveau('Transfert de stock', feminins)).toBe('masculin');
  });
});
