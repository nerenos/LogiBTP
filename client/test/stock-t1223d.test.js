import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/app/api.js', () => ({ api: {} }));
const { depotOuvert, garderDepot } = await import('../src/app/stock/depot-habituel.js');
const { sommeOuVide } = await import('../src/app/stock/etat-valorise.js');
const { questionValidation } = await import('../src/app/stock/inventaires.js');

const lieux = [{ id: 1, depot: false }, { id: 2, depot: true }, { id: 3, depot: true }];

describe('Dépôt gardé sur le poste (T1223d, D13)', () => {
  beforeEach(() => {
    const m = new Map();
    vi.stubGlobal('localStorage', { getItem: (c) => m.get(c) ?? null, setItem: (c, v) => m.set(c, v) });
  });
  it('premier dépôt, puis le dernier choisi, jamais un chantier', () => {
    expect(depotOuvert(lieux)).toBe(2);
    garderDepot(lieux, 3);
    garderDepot(lieux, 1);
    expect(depotOuvert(lieux)).toBe(3);
  });
  it('dépôt disparu : le premier ; aucun dépôt : null', () => {
    garderDepot(lieux, 3);
    expect(depotOuvert(lieux.slice(0, 2))).toBe(2);
    expect(depotOuvert([lieux[0]])).toBe(null);
  });
});

describe('Stock valorisé (T1223d, D7)', () => {
  it('sans valeur : rien, au lieu de 0', () => {
    expect(sommeOuVide([null, undefined])).toBe(null);
    expect(sommeOuVide(['1.10', null, 2.2])).toBe(3.3);
    expect(sommeOuVide([0])).toBe(0);
  });
});

describe('Validation d\'un inventaire (T1223d, D6)', () => {
  it('dit le nombre d\'articles, celui des écarts et leur valeur', () => {
    const q = questionValidation({ articles: [{ ecart: '2' }, { ecart: '0' }, { ecart: '-1.5' }], valeur_ecarts: '-1234.5' });
    expect(q).toContain('3 articles');
    expect(q).toContain('2 articles en écart');
    expect(q.replace(/\s/g, ' ')).toContain('-1 234,50 €');
  });
});
