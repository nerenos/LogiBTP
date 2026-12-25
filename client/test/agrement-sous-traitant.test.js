import { describe, it, expect } from 'vitest';
import { texte } from '@logibtp/socle/dictionnaire';
import { agrementSousTraitant } from '../src/app/fiches/fiche-structure.js';

// Marché de sous-traitance (campagne T1223d, S9-4) : montant agréé par le maître d'ouvrage (DC4).
describe('montant agréé (DC4)', () => {
  const lu = (agree, facture) => agrementSousTraitant(agree, facture).replace(/[\u00a0\u202f]|&nbsp;/g, ' ');
  it('vide : signalé', () => {
    for (const vide of [null, undefined, '']) expect(lu(vide, 9660)).toContain('class="avertissement"');
  });
  it('reste agréé, puis dépassement', () => {
    expect(lu('13800', 9660)).toContain('4 140,00');
    expect(lu('9000', 9660)).toContain('class="ligne erreur"');
    expect(lu('9000', 9660)).toContain('660,00');
    expect(texte('fiches_btp.structure.gestion.agrement_depasse')).toContain('Dépassé');
  });
});
