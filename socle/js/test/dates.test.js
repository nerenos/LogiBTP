import { describe, it, expect, vi, afterEach } from 'vitest';
import { dateLocale, aujourdhui, numeroJour, depuisNumero, ajouterJours, joursEntre, jourSemaine, ajouterMois, completerHeure, completerDateHeure, texteDateHeure, ajouterMinutes } from '../src/calcul/index.js';

describe('dates', () => {
  afterEach(() => vi.useRealTimers());

  it('date du jour dans le fuseau du poste, pas en UTC', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 28, 0, 30));
    expect(aujourdhui()).toBe('2026-10-28');
    expect(dateLocale(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });

  it('jours', () => {
    expect(depuisNumero(numeroJour('2026-03-29'))).toBe('2026-03-29');
    expect(ajouterJours('2026-03-28', 2)).toBe('2026-03-30');
    expect(ajouterJours('2026-01-01', -1)).toBe('2025-12-31');
    expect(joursEntre('2026-02-01', '2026-03-01')).toBe(28);
    expect(jourSemaine('2026-10-26')).toBe(1);
    expect(jourSemaine('2026-11-01')).toBe(7);
  });

  it('mois, fin de mois ramenée', () => {
    expect(ajouterMois('2026-01-31', 1)).toBe('2026-02-28');
    expect(ajouterMois('2024-02-29', 12)).toBe('2025-02-28');
    expect(ajouterMois('2026-03-15', -3)).toBe('2025-12-15');
  });
});

describe('saisie abrégée des dates (jeu socle/tests/dates_saisie.json)', async () => {
  const { readFileSync } = await import('node:fs');
  const { completerDate, texteDate } = await import('../src/calcul/index.js');
  const jeu = JSON.parse(readFileSync(new URL('../../tests/dates_saisie.json', import.meta.url), 'utf8'));
  for (const c of jeu.cas) {
    it(c.nom, () => expect(completerDate(c.saisie, jeu.reference)).toBe(c.attendu));
  }
  for (const c of jeu.avenir.cas) {
    it(`échéance : ${c.nom}`, () => expect(completerDate(c.saisie, jeu.avenir.reference, true)).toBe(c.attendu));
  }
  it('texte affiché', () => {
    expect(texteDate('2026-05-16')).toBe('16/05/2026');
    expect(texteDate('')).toBe('');
    expect(texteDate(null)).toBe('');
  });
});

describe('completerHeure et completerDateHeure (champs date et heure)', () => {
  it('complète une heure abrégée', () => {
    expect(completerHeure('8')).toBe('08:00');
    expect(completerHeure('8h')).toBe('08:00');
    expect(completerHeure('8h30')).toBe('08:30');
    expect(completerHeure('14:05')).toBe('14:05');
    expect(completerHeure('0830')).toBe('08:30');
    expect(completerHeure('')).toBe('');
    expect(completerHeure('25')).toBeNull();
    expect(completerHeure('8:7')).toBeNull();
  });
  it('complète une date et une heure abrégées', () => {
    const ref = '2026-11-30';
    expect(completerDateHeure('15/05 8h30', ref)).toBe('2026-05-15T08:30');
    expect(completerDateHeure('t 14h', ref)).toBe('2026-11-30T14:00');
    expect(completerDateHeure('+1 9:00', ref)).toBe('2026-12-01T09:00');
    expect(completerDateHeure('15', ref)).toBe('2026-11-15T00:00');
    expect(completerDateHeure('15', ref, '08:00')).toBe('2026-11-15T08:00');
    expect(completerDateHeure('2026-11-30T08:15:00', ref)).toBe('2026-11-30T08:15');
    expect(completerDateHeure('30/11/2026 08:15', ref)).toBe('2026-11-30T08:15');
    expect(completerDateHeure('', ref)).toBe('');
    expect(completerDateHeure('32/11 8h', ref)).toBeNull();
    expect(completerDateHeure('15/11 25h', ref)).toBeNull();
  });
  it('affiche et décale une date et heure', () => {
    expect(texteDateHeure('2026-11-30T08:15')).toBe('30/11/2026 08:15');
    expect(texteDateHeure('2026-11-30')).toBe('');
    expect(ajouterMinutes('2026-11-30T23:50', 15)).toBe('2026-12-01T00:05');
  });
});
