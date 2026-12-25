import { describe, it, expect } from 'vitest';
import { chantiersDuClient, clientDuChantier } from '../src/app/sav/chantiers-client.js';
import { heuresSaisies, ajouterPiece, piecesEnvoyees } from '../src/app/terrain/pieces-sav.js';

describe("Bon d'intervention SAV : temps et pièces (T1223d, Q19)", () => {
  it('temps en heures, en heures et minutes ou en minutes', () => {
    expect(heuresSaisies('')).toBeNull();
    expect(heuresSaisies('1,5')).toBe('1.5');
    expect(heuresSaisies('1h30')).toBe('1.5');
    expect(heuresSaisies('2 h')).toBe('2');
    expect(heuresSaisies('45 min')).toBe('0.75');
    for (const t of ['0', '-1', 'une heure']) expect(heuresSaisies(t)).toBeUndefined();
  });

  it('même article du même dépôt : quantités réunies', () => {
    const a = { article: 1, lieu: 5, quantite: '0.1', code: 'A' };
    let l = ajouterPiece([], a);
    l = ajouterPiece(l, { ...a, quantite: '0.2' });
    l = ajouterPiece(l, { ...a, lieu: 6 });
    expect(piecesEnvoyees(l)).toEqual([{ article: 1, quantite: '0.3', lieu: 5 }, { article: 1, quantite: '0.1', lieu: 6 }]);
  });

  it("fiche équipement : chantiers ouverts du client, le chantier retenu gardé", () => {
    const chantiers = [
      { id: 2, code: 'B', tiers_id: 14, statut: 'OUVERT' }, { id: 1, code: 'A', tiers_id: 14, statut: 'OUVERT' },
      { id: 3, code: 'C', tiers_id: 14, statut: 'CLOS' }, { id: 4, code: 'D', tiers_id: 15, statut: 'OUVERT' }, { id: 5, code: 'E', tiers_id: null, statut: 'OUVERT' },
    ];
    expect(chantiersDuClient(chantiers, 14).map((c) => c.id)).toEqual([1, 2]);
    expect(chantiersDuClient(chantiers, null).map((c) => c.id)).toEqual([1, 2, 4]);
    expect(chantiersDuClient(chantiers, 14, 3).map((c) => c.id)).toEqual([1, 2, 3]);
  });

  it('client du chantier repris sur un équipement sans client (T1225a, N3)', () => {
    const chantiers = [{ id: 1, tiers_id: 14, tiers_nom: 'Dupont' }, { id: 2, tiers_id: null }];
    expect(clientDuChantier(chantiers, '1')).toEqual({ id: 14, nom: 'Dupont' });
    expect(clientDuChantier(chantiers, 2)).toBeNull();
    expect(clientDuChantier(chantiers, '')).toBeNull();
  });
});
