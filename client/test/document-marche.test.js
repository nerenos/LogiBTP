import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/app/structure/selection.js', () => ({ choisirRattachement: vi.fn() }));

const { choisirRattachement } = await import('../src/app/structure/selection.js');
const { creerDepuisMarche, marchesFacturables } = await import('../src/app/structure/document-marche.js');
const { TYPE_DOCUMENT } = await import('../src/app/codes.js');

// « Nouvelle situation » depuis le menu (campagne T1223d, Q20) : le marché d'abord, jamais de pièce vide.
const refs = {
  marches: [{ id: 1, sens: 'V' }, { id: 2 }, { id: 3, sens: 'ST' }, { id: 4, sens: 'V' }],
  marche_documents: [{ mar_id: 1, ent_id: 10 }, { mar_id: 2, ent_id: 11 }, { mar_id: 3, ent_id: 12 }],
};
const documentMarche = vi.fn(async () => ({ document: { ent_id: 77 } }));
const app = { services: async () => ({ structure: { referentiels: async () => refs, documentMarche } }) };
const situation = { code: TYPE_DOCUMENT.V_SITUATION, libelle: 'Situation' };

beforeEach(() => vi.clearAllMocks());

describe('document créé depuis un marché choisi', () => {
  it('marchés proposés : de vente, avec une commande', () => {
    expect(marchesFacturables(refs).map((m) => m.id)).toEqual([1, 2]);
  });
  it('marché choisi : situation créée depuis lui', async () => {
    choisirRattachement.mockResolvedValue({ id: 2 });
    expect(await creerDepuisMarche(app, situation)).toEqual({ ent_id: 77 });
    expect(documentMarche).toHaveBeenCalledWith(2, 'V_SITUATION');
  });
  it.each([['abandon', undefined], ['sans marché', { id: null }]])('%s : rien n\'est créé', async (_, choix) => {
    choisirRattachement.mockResolvedValue(choix);
    expect(await creerDepuisMarche(app, situation)).toBeNull();
    expect(documentMarche).not.toHaveBeenCalled();
  });
  it('marché de l\'adresse : rien n\'est demandé', async () => {
    await creerDepuisMarche(app, { ...situation, marche: 1 });
    expect(choisirRattachement).not.toHaveBeenCalled();
    expect(documentMarche).toHaveBeenCalledWith(1, 'V_SITUATION');
  });
});
