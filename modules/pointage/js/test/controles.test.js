import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { semainesDuMois, controlerSemaine, MESSAGES_POINTAGE, lireDuree, ecrireDuree, ecartPrevu, ecrireEcart, lundiDe, joursSemaine } from '../src/index.js';

// Jeu partagé avec ReglesPointage.cs (LogiBTP.Pointage.Tests).
const jeu = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/cas/01_controles.json'), 'utf8'));

describe('contrôles (jeu partagé)', () => {
  for (const c of jeu.cas) it(c.nom, () => expect(controlerSemaine({ parametres: c.parametres, pointages: c.pointages })).toEqual(c.attendu));
  it('chaque code a un libellé', () => { for (const c of jeu.cas.flatMap((x) => x.attendu)) expect(MESSAGES_POINTAGE[c.code]).toBeTruthy(); });
});

describe('durées et semaines', () => {
  it('lit les durées', () => {
    expect(['7:30', '7h30', '7h', '7,5', '7.25', '', '8', 'x', '7:75'].map(lireDuree)).toEqual([450, 450, 420, 450, 435, 0, 480, null, null]);
  });
  it('écrit les durées', () => expect([450, 0, 65].map(ecrireDuree)).toEqual(['7:30', '', '1:05']));
  it('écart au prévu', () => {
    expect([[480, 420], [390, 420], [420, 420], [0, 420], [120, 0], [480, null], [480, undefined]].map(([m, p]) => ecartPrevu(m, p))).toEqual([60, -30, 0, null, 120, null, null]);
    expect([60, -30, 0, null].map(ecrireEcart)).toEqual(['+1:00', '−0:30', '', '']);
  });
  it('lundi et jours', () => {
    expect(lundiDe('2026-10-25')).toBe('2026-10-19');
    expect(lundiDe('2026-10-19')).toBe('2026-10-19');
    expect(joursSemaine('2026-10-26')).toEqual(['2026-10-26', '2026-10-27', '2026-10-28', '2026-10-29', '2026-10-30', '2026-10-31', '2026-11-01']);
  });
});

describe('période d\'export proposée : le mois en semaines entières', () => {
  it.each([
    ['2026-12-25', '2026-11-30', '2027-01-03'],
    ['2027-01-05', '2026-11-30', '2027-01-03'],
    ['2027-01-12', '2027-01-04', '2027-01-31'],
    ['2026-03-31', '2026-03-02', '2026-03-29'],
  ])('%s : du %s au %s', (jour, du, au) => expect(semainesDuMois(jour)).toEqual({ du, au }));
});
