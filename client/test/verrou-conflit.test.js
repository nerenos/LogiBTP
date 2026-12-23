import { describe, it, expect, vi } from 'vitest';

const { verrouARecharger } = await import('../src/app/pages/document.js');

// Campagne T1223a, lot 13 (Q25).
describe('verrou repris après une lecture seule', () => {
  const base = { avant: { utilisateur: 'BRUNO' }, reponse: { ok: true }, attente: null, versionLocale: 3 };
  it('version du serveur plus récente : rechargement', async () => {
    expect(await verrouARecharger({ ...base, lireVersion: async () => 4 })).toBe(true);
  });
  it('même version, verrou refusé, pas de lecture seule avant, saisie gardée sur le poste : pas de rechargement', async () => {
    const lireVersion = vi.fn(async () => 4);
    expect(await verrouARecharger({ ...base, lireVersion: async () => 3 })).toBe(false);
    expect(await verrouARecharger({ ...base, reponse: { ok: false }, lireVersion })).toBe(false);
    expect(await verrouARecharger({ ...base, reponse: null, lireVersion })).toBe(false);
    expect(await verrouARecharger({ ...base, avant: null, lireVersion })).toBe(false);
    expect(await verrouARecharger({ ...base, attente: { etat: 'ATTENTE' }, lireVersion })).toBe(false);
    expect(lireVersion).not.toHaveBeenCalled();
  });
  it('version illisible : pas de rechargement', async () => {
    expect(await verrouARecharger({ ...base, lireVersion: async () => { throw new Error('hors ligne'); } })).toBe(false);
  });
});
