import { describe, it, expect } from 'vitest';
import { marcheASolder } from '../src/app/fiches/fiche-structure.js';

// « Solder le marché » (campagne T1223d, Q13).
describe('marché à solder', () => {
  const m = { sens: 'V', statut: 'EN_COURS', reception: '2026-12-01', montant: '1000.00', facture: '1000.00' };
  it('en cours, réceptionné, entièrement facturé', () => {
    expect(marcheASolder(m)).toBe(true);
    expect(marcheASolder({ ...m, sens: null, facture: 1200 })).toBe(true);
  });
  it.each([['sous-traitance', { sens: 'ST' }], ['déjà soldé', { statut: 'SOLDE' }], ['sans réception', { reception: null }], ['reste à facturer', { facture: '999.99' }], ['sans montant', { montant: null, facture: 0 }]])('%s : non', (_, o) => {
    expect(marcheASolder({ ...m, ...o })).toBe(false);
  });
});
