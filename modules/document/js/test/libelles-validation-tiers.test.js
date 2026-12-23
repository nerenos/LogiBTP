import { describe, it, expect } from 'vitest';
import { libelleValidationTiers } from '../src/index.js';

// Libellé de la validation du tiers selon la famille du type (T1223c, lot 4, Q17).
const libelles = (famille) => [libelleValidationTiers(famille, 'action', 'Générique'), libelleValidationTiers(famille, 'fait', 'Message générique')];

describe('libellés de la validation du tiers', () => {
  it('commande fournisseur et sous-traitance', () => {
    for (const famille of ['A', 'T']) expect(libelles(famille)).toEqual(['Confirmé par le fournisseur', 'Document confirmé par le fournisseur']);
  });

  it('devis : client', () => {
    expect(libelles('V')).toEqual(['Accepté par le client', 'Document accepté par le client']);
  });

  it('famille sans libellé propre ou inconnue : repli générique', () => {
    for (const famille of ['S', 'E', 'X', undefined]) expect(libelles(famille)).toEqual(['Générique', 'Message générique']);
  });
});
