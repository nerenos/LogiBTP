// Brouillon du compte rendu SAV sur l'appareil (T1225a, N18).
import { describe, it, expect, beforeEach } from 'vitest';
import { lireBrouillonSav, ecrireBrouillonSav, effacerBrouillonSav } from '../src/app/terrain/brouillon-sav.js';

describe('brouillon du compte rendu SAV', () => {
  beforeEach(() => {
    const m = new Map();
    globalThis.localStorage = { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  });

  it('gardé, relu par adresse, effacé après l\'enregistrement', () => {
    ecrireBrouillonSav('/terrain/sav/1965', { champs: { constat: 'Fuite', heures: '1h30' }, cases: { terminee: true }, pieces: [{ article: 7, quantite: '2' }] });
    const b = lireBrouillonSav('/terrain/sav/1965');
    expect(b).toMatchObject({ champs: { constat: 'Fuite', heures: '1h30' }, cases: { terminee: true }, pieces: [{ article: 7 }] });
    expect(lireBrouillonSav('/terrain/sav/1')).toBeNull();
    effacerBrouillonSav('/terrain/sav/1965');
    expect(lireBrouillonSav('/terrain/sav/1965')).toBeNull();
  });

  it('saisie vide : rien de gardé', () => {
    ecrireBrouillonSav('/terrain/sav/2', { champs: { constat: ' ', nom: 'M. Dupont', qualite: 'Client' }, pieces: [] });
    expect(lireBrouillonSav('/terrain/sav/2')).toBeNull();
  });
});
