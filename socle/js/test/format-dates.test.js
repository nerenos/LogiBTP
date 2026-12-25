import { describe, expect, it } from 'vitest';
import { formatJour, formatJourHeure, formatDate, formatNombre } from '../src/ui/format.js';

const espaces = (t) => t.replace(/[\u00a0\u202f]/g, ' ');

describe('Formateurs de dates et de montants', () => {
  it('jour civil, sans décalage de fuseau', () => {
    expect(formatJour('2026-12-25')).toBe('25/12/2026');
    expect(formatJour('2026-12-25T23:30:00Z')).toBe('25/12/2026');
    expect(formatJour('2026-12-25', { longueur: 'court' })).toBe('25/12');
    expect(formatJour('2026-12-25', { longueur: 'semaine' })).toBe('ven. 25/12');
    expect(formatDate('2026-12-25')).toBe('25/12/2026');
  });

  it('jour et heure d’un instant local', () => {
    expect(formatJourHeure('2026-12-25T07:30')).toBe('25/12 07:30');
    expect(formatJourHeure('2026-12-25T07:30:00', { longueur: 'complet' })).toBe('25/12/2026 07:30');
  });

  it('valeur vide ou illisible', () => {
    expect(formatJour(null)).toBe('');
    expect(formatJour('', { vide: '—' })).toBe('—');
    expect(formatJour('jamais')).toBe('jamais');
    expect(formatJourHeure(undefined)).toBe('');
  });

  it('montant avec séparateur de milliers et virgule', () => {
    expect(espaces(formatNombre('1036.5'))).toBe('1 036,50');
    expect(espaces(formatNombre(142000))).toBe('142 000,00');
  });
});
