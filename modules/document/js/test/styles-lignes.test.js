import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classesLignes, stylesLignes, erreursStyle, erreursStylesDocument, fusionnerStylesParDefaut } from '../src/index.js';

// Jeu partagé avec StylesLignes.cs (LogiBTP.Documents.Tests).
const fichier = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/styles/01_styles_lignes.json');
const jeu = JSON.parse(fs.readFileSync(fichier, 'utf8'));

describe('styles des lignes (jeu partagé avec le C#)', () => {
  for (const c of jeu.cas) {
    it(c.nom, () => {
      expect(Object.fromEntries([...classesLignes(c.lignes)].map(([k, v]) => [String(k), v]))).toEqual(c.attendu.classes);
      expect(Object.fromEntries([...stylesLignes(c.lignes, c.contexte)].map(([k, v]) => [String(k), v]))).toEqual(c.attendu.styles);
    });
  }
  for (const v of jeu.validations) {
    it(`validation : ${v.nom}`, () => expect(v.document ? erreursStylesDocument(v.document) : erreursStyle(v.style)).toEqual(v.attendu));
  }
});

describe('styles du document enregistrés comme styles par défaut', () => {
  const parametres = [
    { classe: 'OUVRAGE', famille: null, type: null, valeur: { gras: true, couleur: '#ff0000' } },
    { classe: 'OUVRAGE', famille: 'V', type: null, valeur: { italique: true } },
    { classe: 'TEXTE', famille: null, type: null, valeur: { italique: true } },
  ];
  it('fusionne au niveau global, propriété par propriété, sans toucher aux autres niveaux', () => {
    const res = fusionnerStylesParDefaut(parametres, { OUVRAGE: { couleur: '#00FF00', fond: '--fond-x' }, TRANCHE_1: { souligne: true } });
    expect(res).toEqual([
      { classe: 'OUVRAGE', famille: null, type: null, valeur: { gras: true, couleur: '#00ff00', fond: '--fond-x' } },
      { classe: 'OUVRAGE', famille: 'V', type: null, valeur: { italique: true } },
      { classe: 'TEXTE', famille: null, type: null, valeur: { italique: true } },
      { classe: 'TRANCHE_1', famille: null, type: null, valeur: { souligne: true } },
    ]);
    expect(parametres[0].valeur).toEqual({ gras: true, couleur: '#ff0000' });
  });
  it('vise un type de document ; ignore les classes inconnues et les styles vides', () => {
    const res = fusionnerStylesParDefaut(parametres, { OUVRAGE: { barre: true }, INCONNUE: { gras: true }, TEXTE: { gras: null } }, { type: 'DEVIS' });
    expect(res.slice(3)).toEqual([{ classe: 'OUVRAGE', famille: null, type: 'DEVIS', valeur: { barre: true } }]);
  });
});
