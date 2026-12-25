import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';

// Presse-papiers des lignes : contenu gardé quand la page est rechargée, lignes collées sans ligne parente (T1223d, S7-1).

const stockage = () => {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
};
const saisie = () => ({ lignes: [
  { lig_id: 1, lig_parent_id: null, lig_ordre: 1, lig_origine_id: 50 },
  { lig_id: 2, lig_parent_id: 1, lig_ordre: 1, lig_origine_id: null },
] });
/** Nouvelle exécution du module, comme après un rechargement de la page. */
const charger = async () => {
  vi.resetModules();
  return new (await import('../ui/presse-papiers.js')).PressePapiers();
};

describe('presse-papiers des lignes', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', stockage());
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('refusé')), readText: () => Promise.reject(new Error('refusé')) } });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('presse-papiers système refusé : contenu retrouvé après un rechargement, dans un autre document', async () => {
    const pp = await charger();
    await pp.ecrire(pp.extraire(saisie(), [1], { entId: 5, coupe: false }));
    const lu = await (await charger()).lire();
    expect(lu).toMatchObject({ source_ent_id: 5, racines: [1] });
    expect(lu.lignes).toHaveLength(2);
  });

  it('couper déjà collé : le contenu relu est une copie', async () => {
    const pp = await charger();
    await pp.ecrire(pp.extraire(saisie(), [1], { entId: 5, coupe: true }));
    pp.oublierCoupe();
    expect((await (await charger()).lire()).coupe).toBe(false);
  });

  it('rien de copié : aucun contenu', async () => {
    expect(await (await charger()).lire()).toBeNull();
  });

  it('lignes collées sans ligne parente, liens internes suivis', async () => {
    const pp = await charger();
    const copie = pp.renumeroter(pp.extraire(saisie(), [1], { entId: 5, coupe: false }), -10);
    expect(copie.lignes.map((l) => l.lig_origine_id)).toEqual([null, null]);
    expect(copie.lignes[1].lig_parent_id).toBe(copie.racines[0]);
  });
});
