import { describe, it, expect } from 'vitest';
import { correspond, valeurTri, comparerTri, triSuivant, texteCompteur } from '../src/ui/index.js';

const trier = (l, sens) => [...l].sort((a, b) => comparerTri(valeurTri(a), valeurTri(b), sens));

describe('Recherche, tri et compteur des tableaux maison (T1223d, Q2)', () => {
  it('recherche sans accent ni casse, mots dans tout ordre', () => {
    expect(correspond('CH-12 Résidence des Érables', 'erables ch-12')).toBe(true);
    expect(correspond('CH-12 Résidence', 'erables')).toBe(false);
    expect(correspond('CH-12', '  ')).toBe(true);
  });
  it('nombres, dates et textes dans leur ordre, vides en fin', () => {
    expect(trier(['1 200,50', '', '99,00', '-3,00'], 'asc')).toEqual(['-3,00', '99,00', '1 200,50', '']);
    expect(trier(['1 200,50', '', '99,00'], 'desc')).toEqual(['1 200,50', '99,00', '']);
    expect(trier(['02/01/2027', '25/12/2026 14:05', '25/12/2026'], 'asc')).toEqual(['25/12/2026', '25/12/2026 14:05', '02/01/2027']);
    expect(trier(['CH10', 'CH9', 'Élan', 'eau'], 'asc')).toEqual(['CH9', 'CH10', 'eau', 'Élan']);
    expect(trier(['12,5 %', '3,0 %'], 'asc')).toEqual(['3,0 %', '12,5 %']);
  });
  it('croissant, décroissant, puis ordre d’origine', () => {
    const un = triSuivant(null, 2);
    const deux = triSuivant(un, 2);
    expect([un, deux, triSuivant(deux, 2), triSuivant(un, 1)]).toEqual([{ colonne: 2, sens: 'asc' }, { colonne: 2, sens: 'desc' }, null, { colonne: 1, sens: 'asc' }]);
  });
  it('compteur', () => {
    expect([texteCompteur(1, 1), texteCompteur(12, 12), texteCompteur(3, 12)]).toEqual(['1 ligne', '12 lignes', '3 sur 12 lignes']);
  });
});
