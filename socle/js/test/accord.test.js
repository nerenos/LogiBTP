import { describe, it, expect } from 'vitest';
import { accordNouveau, nouveau } from '../src/dictionnaire/index.js';

describe('Accord de « Nouveau » (T1223d, S12)', () => {
  const feminins = ['réservation', 'entrée', 'commande', 'intervention'];
  it('féminin, voyelle, masculin', () => {
    expect(accordNouveau('Réservation', feminins)).toBe('feminin');
    expect(accordNouveau('Entrée de stock', feminins)).toBe('feminin');
    expect(accordNouveau("Appel d'offres de sous-traitance", feminins)).toBe('voyelle');
    expect(accordNouveau('Écarts d’inventaire', feminins)).toBe('voyelle');
    expect(accordNouveau('Transfert de stock', feminins)).toBe('masculin');
  });
  it('libellé complet, initiale en minuscule et sigles gardés', () => {
    expect(nouveau('Situation de travaux')).toBe('Nouvelle situation de travaux');
    expect(nouveau('Ordre de fabrication')).toBe('Nouvel ordre de fabrication');
    expect(nouveau('BL fournisseur')).toBe('Nouveau BL fournisseur');
  });
});
