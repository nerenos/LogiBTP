import { describe, it, expect } from 'vitest';
import { lireEcheances, formaterEcheances } from '../src/app/pages/parametres-documents.js';

describe('échéances des conditions de paiement en texte', () => {
  it('lit et réécrit net, fin de mois, jour fixe et fin de mois le N', () => {
    const lignes = lireEcheances('30% 0j; 20% 30j FM; 20% 30j le 10; 30% 30j FM le 15 LCR');
    expect(lignes).toEqual([
      { pct: expect.anything(), delai: 0, base: 'NET' },
      { pct: expect.anything(), delai: 30, base: 'FIN_MOIS' },
      { pct: expect.anything(), delai: 30, base: 'JOUR', jour: 10 },
      { pct: expect.anything(), delai: 30, base: 'FIN_MOIS_JOUR', jour: 15, mode: 'LCR' },
    ]);
    expect(formaterEcheances(lignes)).toBe('30% 0j; 20% 30j FM; 20% 30j le 10; 30% 30j FM le 15 LCR');
    expect(lireEcheances('100% FM le 15')).toBeNull();
  });

  it('lit et réécrit les échéances à la commande et à la réception', () => {
    const lignes = lireEcheances('30% à la commande; 60% 30j; 10% reception 15j vir');
    expect(lignes).toEqual([
      { pct: expect.anything(), delai: 0, base: 'COMMANDE' },
      { pct: expect.anything(), delai: 30, base: 'NET' },
      { pct: expect.anything(), delai: 15, base: 'RECEPTION', mode: 'VIR' },
    ]);
    expect(formaterEcheances(lignes)).toBe('30% commande; 60% 30j; 10% réception 15j VIR');
    expect(formaterEcheances(lireEcheances(formaterEcheances(lignes)))).toBe(formaterEcheances(lignes));
  });
});
