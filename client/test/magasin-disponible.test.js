import { describe, it, expect } from 'vitest';
import { depotsTries, disponiblesParArticle, disponibleLigne } from '../src/app/stock/magasin.js';

// Comptoir du magasin (campagne T1223c, lot 16) : dépôts triés par code, disponible du dépôt sur les lignes de sortie.
describe('comptoir du magasin', () => {
  it('propose les dépôts seuls, triés par code', () => {
    const lieux = [{ code: 'INT-DEPOT', depot: true }, { code: 'CH-2026-010', depot: true }, { code: 'CH-2026-9', depot: true }, { code: 'CH-A', depot: false }];
    expect(depotsTries(lieux).map((l) => l.code)).toEqual(['CH-2026-9', 'CH-2026-010', 'INT-DEPOT']);
  });
  it('affiche le stock du dépôt et signale une quantité supérieure', () => {
    const dispos = disponiblesParArticle({ lignes: [{ ele_id: 7, quantite: 40, precision: 2 }] });
    expect(disponibleLigne(dispos, { ele: 7, quantite: '10' })).toEqual({ texte: expect.stringMatching(/^40,00$/), insuffisant: false });
    expect(disponibleLigne(dispos, { ele: 7, quantite: '41' }).insuffisant).toBe(true);
  });
  it('vaut zéro pour un article absent de l’état, et un tiret sans état', () => {
    expect(disponibleLigne(disponiblesParArticle({ lignes: [] }), { ele: 7, quantite: '1' })).toEqual({ texte: '0', insuffisant: true });
    expect(disponibleLigne(null, { ele: 7, quantite: '1' })).toEqual({ texte: '—', insuffisant: false });
  });
});
