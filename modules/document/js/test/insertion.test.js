import { describe, it, expect } from 'vitest';
import { positionInsertion, TL } from '../src/index.js';

const ligne = (type) => ({ lig_tyl_id: type });
const suivante = (type, options) => positionInsertion(ligne(type), 'apres', { memeType: true, ...options });

describe('insertion d\'une ligne', () => {
  it('Tab en fin de ligne sur un Titre : Élément enfant', () => {
    expect(suivante(TL.TITRE)).toEqual({ type: TL.ELEMENT, position: 'enfant' });
  });

  it.each([
    ['Élément', TL.ELEMENT, TL.ELEMENT],
    ['Section', TL.SECTION, TL.SECTION],
    ['Ouvrage', TL.OUVRAGE, TL.OUVRAGE],
    ['Sous-total', TL.SOUS_TOTAL, TL.SOUS_TOTAL],
    ['Texte', TL.TEXTE, TL.TEXTE],
    ['pied HT', TL.PIED_HT, TL.PIED_HT],
    ['pied TTC', TL.PIED_TTC, TL.PIED_TTC],
    ['TVA', TL.TVA, TL.PIED_TTC],
  ])('Tab en fin de ligne sur %s : ligne au même niveau', (_, depart, type) => {
    expect(suivante(depart)).toEqual({ type, position: 'apres' });
  });

  it('les autres insertions depuis un Titre ne changent pas', () => {
    expect(positionInsertion(ligne(TL.TITRE), 'apres')).toEqual({ type: TL.TITRE, position: 'apres' });
    expect(positionInsertion(ligne(TL.TITRE), 'avant')).toEqual({ type: TL.TITRE, position: 'avant' });
    expect(positionInsertion(ligne(TL.TITRE), 'enfant')).toEqual({ type: TL.ELEMENT, position: 'enfant' });
  });

  it('insertion manuelle après un Sous-total ou un Texte : Élément ; enfant impossible : après', () => {
    expect(positionInsertion(ligne(TL.SOUS_TOTAL), 'apres').type).toBe(TL.ELEMENT);
    expect(positionInsertion(ligne(TL.TEXTE), 'avant').type).toBe(TL.ELEMENT);
    expect(positionInsertion(ligne(TL.ELEMENT), 'enfant')).toEqual({ type: TL.ELEMENT, position: 'apres' });
    expect(positionInsertion(undefined, 'apres')).toEqual({ type: TL.ELEMENT, position: 'apres' });
  });

  it('lignes limitées : Texte, sans changement de niveau depuis un Titre ; le pied reste du pied', () => {
    expect(suivante(TL.TITRE, { limitees: true })).toEqual({ type: TL.TEXTE, position: 'apres' });
    expect(suivante(TL.ELEMENT, { limitees: true })).toEqual({ type: TL.TEXTE, position: 'apres' });
    expect(positionInsertion(ligne(TL.TITRE), 'enfant', { limitees: true })).toEqual({ type: TL.TEXTE, position: 'enfant' });
    expect(positionInsertion(ligne(TL.OUVRAGE), 'enfant', { limitees: true })).toEqual({ type: TL.TEXTE, position: 'apres' });
    expect(suivante(TL.PIED_HT, { limitees: true })).toEqual({ type: TL.PIED_HT, position: 'apres' });
  });
});
