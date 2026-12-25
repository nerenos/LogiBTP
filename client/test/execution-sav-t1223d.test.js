import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/app/api.js', () => ({ api: {} }));
const { provenanceLigne } = await import('../src/app/documents/provenance.js');
const { tableauInterventions } = await import('../src/app/sav/interventions.js');
const { MENUS_METIER, elementsMenu } = await import('../src/app/navigation/menus.js');

describe('Provenance d\'une ligne (T1223d, Q10)', () => {
  const stock = new Set([7]);
  it('fourniture : stock si l\'article est géré en stock, sinon achat', () => {
    expect(provenanceLigne('MATERIAUX', 7, stock)).toBe('STOCK');
    expect(provenanceLigne('MATERIAUX', '7', stock)).toBe('STOCK');
    expect(provenanceLigne('MATERIAUX', 8, stock)).toBe('ACHAT');
    expect(provenanceLigne('MATERIAUX', null, stock)).toBe('ACHAT');
  });
  it('sans le module Stock, rien n\'est affirmé sur une fourniture', () => expect(provenanceLigne('MATERIAUX', 7, null)).toBe(null));
  it('sous-traitance, location, atelier ; rien pour la main-d\'œuvre et les ouvrages', () => {
    expect(['SOUS_TRAITANCE', 'ENGIN', 'FABRICATION', 'MO', 'VENTE', undefined].map((r) => provenanceLigne(r, 7, stock)))
      .toEqual(['SOUS_TRAITANCE', 'LOCATION', 'ATELIER', null, null, null]);
  });
});

describe('SAV (T1223d, Q8)', () => {
  const execution = MENUS_METIER.find((m) => m.code === 'execution');
  const app = (actifs) => ({ moduleActif: (c) => actifs.includes(c), acces: () => true, peut: () => true, estAdmin: () => true });
  it('groupe « SAV » du menu Exécution : interventions puis équipements', () => {
    const e = elementsMenu(app(['execution', 'sav']), execution);
    const i = e.findIndex((x) => x.separateur && x.libelle === 'SAV');
    expect(e.slice(i + 1, i + 3).map((x) => x.code)).toEqual(['ordres-sav', 'sav-equipements']);
  });
  it('équipements installés gardés sans le module Exécution', () => {
    expect(elementsMenu(app(['sav']), execution).map((x) => x.code)).toEqual(['sav-equipements']);
  });
  it('intervention demandée sans compte rendu', () => {
    expect(tableauInterventions([{ ent_id: 4, numero: 'TS1', objet: 'Fuite', le: '2026-12-01', terminee: null }])).toMatch(/01\/12\/2026.*TS1.*Demandée/s);
  });
});
