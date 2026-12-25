import { describe, it, expect } from 'vitest';
import { positionInsertion, referenceAjout, parentEnfant, TL } from '../src/index.js';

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

describe('bouton « Ajouter une ligne »', () => {
  const lignes = [
    { lig_id: 1, lig_parent_id: null, lig_ordre: 1, lig_tyl_id: TL.TITRE }, { lig_id: 2, lig_parent_id: 1, lig_ordre: 1, lig_tyl_id: TL.ELEMENT },
    { lig_id: 4, lig_parent_id: null, lig_ordre: 3, lig_tyl_id: TL.PIED_HT }, { lig_id: 3, lig_parent_id: null, lig_ordre: 2, lig_tyl_id: TL.ELEMENT },
  ];
  it('après la ligne courante, dans la tranche courante', () => {
    expect(referenceAjout(lignes, 2)).toEqual({ ref: 2, position: 'apres', memeType: false });
    expect(referenceAjout(lignes, 1)).toEqual({ ref: 1, position: 'apres', memeType: true });
  });
  it('sans ligne courante ou dans le pied : à la fin, avant le pied ; document vide : à la racine', () => {
    expect(referenceAjout(lignes, null).ref).toBe(3);
    expect(referenceAjout(lignes, 4).ref).toBe(3);
    expect(referenceAjout([], null)).toEqual({ ref: null, position: 'apres', memeType: false });
  });
});

describe('Alt+Entrée après un titre validé par Entrée (T1223d, RT-1)', () => {
  const lignes = [
    { lig_id: 1, lig_parent_id: null, lig_tyl_id: TL.TITRE }, { lig_id: 2, lig_parent_id: null, lig_tyl_id: TL.ELEMENT },
    { lig_id: 3, lig_parent_id: null, lig_tyl_id: TL.TITRE }, { lig_id: 4, lig_parent_id: 3, lig_tyl_id: TL.ELEMENT }];
  it('l’enfant va sous le titre validé, pas à côté de la ligne du dessous', () => {
    expect(parentEnfant(lignes, 2, 1)).toBe(1);
    // Pied ou groupe calculé : ligne absente de la saisie.
    expect(parentEnfant(lignes, -99, 3)).toBe(3);
  });
  it('sinon la ligne courante : arrivée autrement, elle-même titre, déjà sous le titre, ou origine sans enfant possible', () => {
    expect([parentEnfant(lignes, 2, null), parentEnfant(lignes, 3, 1), parentEnfant(lignes, 4, 3), parentEnfant(lignes, 2, 4)]).toEqual([2, 3, 4, 2]);
  });
});
