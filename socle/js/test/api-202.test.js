import { describe, it, expect, afterEach, vi } from 'vitest';
import { appelApi, estTraitementAccepte } from '../src/api.js';

const reponse = (status, corps) => ({ ok: status < 400, status, statusText: '', text: async () => (corps === undefined ? '' : JSON.stringify(corps)) });

describe('appelApi : réponse 202', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('marque l\'instantané d\'un 202 sans changer son contenu', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reponse(202, { id: 7, code: 'x', etat: 'EN_ATTENTE' })));
    const r = await appelApi('/api/x', { methode: 'POST' });
    expect(estTraitementAccepte(r)).toBe(true);
    expect(r).toEqual({ id: 7, code: 'x', etat: 'EN_ATTENTE' });
    expect(Object.keys(r)).toEqual(['id', 'code', 'etat']);
  });

  it('ne marque pas un 200 ni une réponse vide', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reponse(200, { id: 7 })));
    expect(estTraitementAccepte(await appelApi('/api/x'))).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => reponse(202)));
    expect(estTraitementAccepte(await appelApi('/api/x'))).toBe(false);
  });

  it('lève toujours l\'erreur d\'un refus', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => reponse(409, { code: 'DOUBLON', title: 't' })));
    await expect(appelApi('/api/x')).rejects.toMatchObject({ statut: 409, code: 'DOUBLON' });
  });
});
