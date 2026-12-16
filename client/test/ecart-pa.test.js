import { describe, it, expect } from 'vitest';
import { ecartPa, SENS_ECART_PA } from '../src/app/bibliotheque/ecart-pa.js';
import { EditeurDevisBtp } from '../src/app/editeur-btp.js';

// Écart de PA d'une ligne avec la bibliothèque (lot 9) : comparaison dans l'unité de la ligne.
describe('écart de PA avec la bibliothèque', () => {
  const element = { type: 'ARTICLE', unite_stock: 'm2', unite_vente: 'u', unites: [{ unite: 'u', formule: '2.5' }], donnees: {} };
  const reference = { ele_id: 1, pa: 10, source: 'PA_EFFECTIF', compose: false, empreinte: 'h' };
  const ligne = (pa, unite = 'm2') => ({ lig_pa: pa, lig_unt_code: unite });

  it('aucun écart : pas d\'indicateur', () => {
    expect(ecartPa(ligne(10), element, reference)).toBeNull();
  });

  it('plus cher et moins cher, tout écart', () => {
    expect(ecartPa(ligne(10.5), element, reference)).toMatchObject({ sens: SENS_ECART_PA.PLUS_CHER, pa_bibliotheque: '10', ecart: '0.5', pa_stock: '10.5' });
    expect(ecartPa(ligne(9.99), element, reference)).toMatchObject({ sens: SENS_ECART_PA.MOINS_CHER, ecart: '-0.01' });
  });

  it('comparaison dans l\'unité de la ligne, PA ramené à l\'unité de stock', () => {
    // 1 u = 2,5 m2 : la bibliothèque vaut 25 / u ; la ligne à 30 / u vaut 12 / m2.
    expect(ecartPa(ligne(30, 'u'), element, reference)).toMatchObject({ sens: SENS_ECART_PA.PLUS_CHER, pa_bibliotheque: '25', ecart: '5', pa_stock: '12' });
    expect(ecartPa(ligne(25, 'u'), element, reference)).toBeNull();
  });

  it('sans conversion possible, élément composé ou PA absent : pas d\'indicateur', () => {
    expect(ecartPa(ligne(30, 'pal'), element, reference)).toBeNull();
    expect(ecartPa(ligne(30, null), element, reference)).toBeNull();
    expect(ecartPa(ligne(30), element, { ...reference, compose: true })).toBeNull();
    expect(ecartPa(ligne(30), element, { ...reference, pa: null })).toBeNull();
    expect(ecartPa(ligne(null), element, reference)).toBeNull();
    expect(ecartPa(ligne(30), null, reference)).toBeNull();
  });

  it('arrondi de conversion sous le seuil : pas d\'écart', () => {
    expect(ecartPa(ligne(10.00001), element, reference)).toBeNull();
  });
});

// Seul le lien lig_art_id (« ID article ») porte l'écart de PA : la référence de provenance lig_proprietes.element
// (composantes d'ouvrages reprises avant le lien, lien effacé dans le détail) n'en donne pas, mais ouvre la fiche.
describe('écart de PA : ligne réellement liée à la bibliothèque', () => {
  const P = EditeurDevisBtp.prototype;
  const ligne = (champs) => ({ lig_id: 1, lig_tyl_id: 3, lig_pa: 12, lig_unt_code: 'u', ...champs });

  it('ligne liée (lig_art_id) : élément de l\'écart', () => {
    expect(P.idElementLie(ligne({ lig_art_id: 7 }))).toBe(7);
  });

  it('référence de provenance seule ou lien vide : pas de lien, donc pas d\'écart', () => {
    expect(P.idElementLie(ligne({ lig_proprietes: { element: { id: 7 } } }))).toBeNull();
    expect(P.idElementLie(ligne({ lig_art_id: '' }))).toBeNull();
    expect(P.idElement(ligne({ lig_proprietes: { element: { id: 7 } } }))).toBe(7);
    expect(P.idElement(ligne({ lig_art_id: '' }))).toBeNull();
  });

  it('fiche de l\'élément : ouverte par l\'hôte, message sans élément', () => {
    const ouverts = [];
    const messages = [];
    const ed = {
      saisie: { lignes: [ligne({ lig_id: 1, lig_proprietes: { element: { id: 7 } } }), ligne({ lig_id: 2 })] },
      idElement: P.idElement, surOuvrirElement: (id) => ouverts.push(id), surMessage: (m) => messages.push(m),
    };
    expect(P.ouvrirElementLigne.call(ed, 1)).toBe(true);
    expect(P.ouvrirElementLigne.call(ed, 2)).toBe(false);
    expect(ouverts).toEqual([7]);
    expect(messages).toHaveLength(1);
  });
});
