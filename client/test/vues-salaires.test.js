import './preparation.js';
import { describe, it, expect } from 'vitest';
import { VUES_LISTE, SOURCES_LISTE } from '../src/app/vues-liste.js';

// T1231a, M10 (Q1 = a) : aucun salaire affiché à l'ouverture de la liste des salariés.
describe('Vues livrées des salariés', () => {
  const vues = VUES_LISTE.filter((v) => v.definition.source?.vue === 'salaries');

  it('aucune colonne de salaire, même masquée, ni calcul qui en lit un', () => {
    expect(vues.map((v) => v.vli_id)).toEqual(expect.arrayContaining([2, 4]));
    for (const v of vues) expect(JSON.stringify(v.definition)).not.toMatch(/salaire/i);
  });

  it('la colonne reste proposée par la source (ajout volontaire, soumis au droit)', () => {
    expect(SOURCES_LISTE.salaries.colonnes.map(([c]) => c)).toContain('salaire_brut');
  });
});
