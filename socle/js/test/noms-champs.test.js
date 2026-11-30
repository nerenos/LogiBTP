import { describe, it, expect } from 'vitest';
import { nomChampTableau } from '../src/ui/noms-champs.js';

describe('noms des champs de tableau', () => {
  it('en-tête de colonne puis libellé de la ligne', () => {
    expect(nomChampTableau('Taux', 'Maçon')).toBe('Taux · Maçon');
  });
  it('l\'un ou l\'autre seul quand il manque, vide sans rien', () => {
    expect(nomChampTableau('Taux', '')).toBe('Taux');
    expect(nomChampTableau('', 'Maçon')).toBe('Maçon');
    expect(nomChampTableau('  ', null)).toBe('');
  });
  it('pas de répétition quand la ligne porte le même texte que l\'en-tête', () => {
    expect(nomChampTableau('Code', 'Code')).toBe('Code');
  });
});
