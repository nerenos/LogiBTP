import { describe, it, expect } from 'vitest';
import { ErreurApi } from '@logibtp/socle';
import { texte } from '@logibtp/socle/dictionnaire';

const { refusExplique } = await import('../src/app/pages/liste.js');

describe('liste sans le droit (T1223a, lot 9)', () => {
  const fournisseur = {
    n: 3,
    lot: async () => { throw new ErreurApi(403, 'ACCES_REFUSE', 'Droit refusé : documents/CONSULTER'); },
    segments: async () => { throw new Error('panne'); },
    vues() { return this.n; },
  };
  it('un refus 403 devient un texte du dictionnaire', async () => {
    await expect(refusExplique(fournisseur).lot()).rejects.toThrow(texte('pages_btp.liste.acces_refuse'));
  });
  it('les autres erreurs, les valeurs et les appels synchrones passent', async () => {
    const f = refusExplique(fournisseur);
    await expect(f.segments()).rejects.toThrow('panne');
    expect(f.n).toBe(3);
    expect(f.vues()).toBe(3);
  });
});
