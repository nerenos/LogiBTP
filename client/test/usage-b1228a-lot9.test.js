import { describe, it, expect } from 'vitest';
import { joursChanges } from '../src/app/pages/parametres-calendriers.js';
import { typesSaisissables } from '../src/app/crm/crm.js';
import { themeActif, sansModulesInactifs } from '../src/app/pages/liste.js';

describe('fermetures : jours dont l\'état change', () => {
  const pont = { regle: 'DATE', date: '2031-05-02' };
  const paques = { regle: 'ANNUEL', jour: 1, mois: 5 };
  it('ajout et retrait, triés ; règles inchangées : aucun', () => {
    expect(joursChanges([paques], [paques, pont], '2031-01-01', '2031-12-31')).toEqual(['2031-05-02']);
    expect(joursChanges([pont, paques], [], '2031-01-01', '2031-12-31')).toEqual(['2031-05-01', '2031-05-02']);
    expect(joursChanges([paques], [paques], '2031-01-01', '2031-12-31')).toEqual([]);
  });
});

describe('types de note saisissables', () => {
  const types = [{ id: 1 }, { id: 2, srv_id: 7 }, { id: 3, actif: false }];
  const ids = (ctx, garde) => typesSaisissables({ types, ...ctx }, garde).map((t) => t.id);
  it('réservé à un service : ses membres et l\'administrateur ; le type déjà posé est gardé', () => {
    expect(ids({ services: [] })).toEqual([1]);
    expect(ids({ services: [{ id: 7 }] })).toEqual([1, 2]);
    expect(ids({ admin: true })).toEqual([1, 2]);
    expect(ids({ services: [] }, 2)).toEqual([1, 2]);
  });
});

describe('thèmes de liste des modules désactivés', () => {
  const app = { moduleActif: (m) => m !== 'sav' && m !== 'SAV' };
  it('masqués dans les thèmes et les vues ; le reste du fournisseur passe tel quel', async () => {
    const f = sansModulesInactifs({
      n: 3, themes: async () => [{ thl_code: 'sav_equipements' }, { thl_code: 'documents' }],
      vues: async () => [{ vli_theme: 'sav_equipements' }, { vli_theme: null }], compter() { return this.n; },
    }, app);
    expect(await f.themes()).toEqual([{ thl_code: 'documents' }]);
    expect(await f.vues()).toEqual([{ vli_theme: null }]);
    expect(f.compter()).toBe(3);
    expect(themeActif(app, 'sav_equipements')).toBe(false);
    expect(themeActif({}, 'sav_equipements')).toBe(true);
  });
});
