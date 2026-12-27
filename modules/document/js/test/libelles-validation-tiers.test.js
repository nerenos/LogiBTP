import { describe, it, expect } from 'vitest';
import { envoiDistinct, etatAffiche, libelleValidationTiers } from '../src/index.js';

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

describe('envoi distinct de la validation (B1227A, Q3)', () => {
  const type = (regles) => ({ regles: { ENVOI_DISTINCT: true, VALIDATION_TIERS: true, APPROBATION: false, ...regles } });
  const etats = (definition) => ['BROUILLON', 'APPROUVE', 'ENVOYE', 'VALIDE', 'PAYE'].map((c) => etatAffiche(definition, c));

  it('validé, envoyé, accepté : trois états', () => {
    expect(envoiDistinct(type())).toBe(true);
    expect(etats(type())).toEqual(['BROUILLON', 'VALIDE', 'ENVOYE', 'ACCEPTE', 'PAYE']);
  });

  it('pièce reçue, approbation interne ou règle absente : codes du cycle inchangés', () => {
    for (const d of [type({ VALIDATION_TIERS: false }), type({ APPROBATION: true }), type({ ENVOI_DISTINCT: false }), {}, null]) {
      expect(envoiDistinct(d)).toBe(false);
      expect(etats(d)).toEqual(['BROUILLON', 'APPROUVE', 'ENVOYE', 'VALIDE', 'PAYE']);
    }
  });
});
