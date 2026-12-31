import { describe, it, expect } from 'vitest';
import { unitesMagasin, ajouterAuPanier, lignesEnvoi, quantiteStock, disponibleLigne, disponiblesParArticle, equivalence } from '../src/app/stock/magasin.js';

// Comptoir du magasin (campagne T1231a, M3) : quantité saisie dans une unité de l'article, mouvement en unité de stock.
describe('unités du comptoir du magasin', () => {
  const ba13 = { id: 7, code: 'BA13', libelle: 'Plaque', unite: 'm2', precision: 2, unites: [{ unite: 'pl', formule: '{{surface}}' }, { unite: 'kg', formule: '1 / {{poids}}' }], donnees: { surface: 3 } };
  const vis = { id: 8, code: 'VIS', libelle: 'Vis', unite: 'u', precision: 0, unites: [], donnees: {} };

  it('propose l’unité de stock d’abord, puis les seules unités convertibles', () => {
    expect(unitesMagasin(ba13).map((u) => [u.unite, u.ratio.toString()])).toEqual([['m2', '1'], ['pl', '3']]);
    expect(unitesMagasin(vis).map((u) => u.unite)).toEqual(['u']);
  });
  it('10 plaques de BA13 sortent 30 m2', () => {
    const panier = [];
    expect(ajouterAuPanier(panier, ba13, '10', 'pl')).toBe(true);
    expect(panier[0]).toMatchObject({ unite: 'pl', uniteStock: 'm2', quantite: '10' });
    expect(quantiteStock(panier[0]).toString()).toBe('30');
    expect(lignesEnvoi(panier)).toEqual([{ ele: 7, quantite: '30', rebut: false }]);
  });
  it('cumule la même unité sans erreur de virgule, garde deux lignes pour deux unités', () => {
    const panier = [];
    ajouterAuPanier(panier, ba13, '0.1', 'm2');
    ajouterAuPanier(panier, ba13, '0.2', 'm2');
    ajouterAuPanier(panier, ba13, '1', 'pl');
    expect(panier.map((l) => [l.unite, l.quantite])).toEqual([['m2', '0.3'], ['pl', '1']]);
    expect(lignesEnvoi(panier)).toEqual([{ ele: 7, quantite: '3.3', rebut: false }]);
    panier[1].rebut = true;
    expect(lignesEnvoi(panier, true)).toEqual([{ ele: 7, quantite: '0.3', rebut: false }, { ele: 7, quantite: '3', rebut: true }]);
  });
  it('compare au disponible le cumul de l’article en unité de stock', () => {
    const dispos = disponiblesParArticle({ lignes: [{ ele_id: 7, quantite: 40, precision: 2 }] });
    const panier = [];
    ajouterAuPanier(panier, ba13, '10', 'pl');
    expect(disponibleLigne(dispos, panier[0], panier).insuffisant).toBe(false);
    ajouterAuPanier(panier, ba13, '11', 'm2');
    expect(panier.map((l) => disponibleLigne(dispos, l, panier).insuffisant)).toEqual([true, true]);
  });
  it('arrondit la quantité convertie à la précision de l’unité de stock, comme le mouvement', () => {
    const plaque = { id: 9, code: 'BA13P', unite: 'pl', precision: 0, unites: [{ unite: 'm2', formule: '1 / 3' }], donnees: {} };
    const panier = [];
    expect(ajouterAuPanier(panier, plaque, '1', 'm2')).toBe(false);
    expect(ajouterAuPanier(panier, plaque, '10', 'm2')).toBe(true);
    expect(equivalence(panier[0])).toContain('3 pl');
    expect(equivalence(panier[0])).not.toContain(',');
    expect(lignesEnvoi(panier)).toEqual([{ ele: 9, quantite: '3', rebut: false }]);
  });
  it('refuse une quantité ou une unité inutilisable ; un article sans conversion reste en unité de stock', () => {
    const panier = [];
    for (const q of ['', '0', '-1', 'abc', null]) expect(ajouterAuPanier(panier, ba13, q, 'pl')).toBe(false);
    expect(ajouterAuPanier(panier, ba13, '1', 'kg')).toBe(false);
    expect(panier).toEqual([]);
    expect(ajouterAuPanier(panier, vis, '10')).toBe(true);
    expect(lignesEnvoi(panier)).toEqual([{ ele: 8, quantite: '10', rebut: false }]);
  });
});
