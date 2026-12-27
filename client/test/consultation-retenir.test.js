import { describe, it, expect, vi, beforeEach } from 'vitest';
import { texte } from '@logibtp/socle/dictionnaire';

vi.mock('@logibtp/socle/ui', async (original) => ({ ...await original(), ouvrirDialogue: vi.fn(), confirmer: vi.fn(async () => true) }));
vi.mock('../src/app/documents/transformation.js', () => ({ transformerDocument: vi.fn() }));

const { ouvrirDialogue, confirmer } = await import('@logibtp/socle/ui');
const { transformerDocument } = await import('../src/app/documents/transformation.js');
const { api } = await import('../src/app/api.js');
const { PageComparatifConsultation, demandeRetenue } = await import('../src/app/pages/consultation.js');
const { demanderNouvelIndice } = await import('../src/app/documents/demande-validation.js');

const offre = { id: 1, type_code: 'A_DEVIS', numero: 'DP-1', tiers: 'Alpha', livraison: '2027-01-10', valide: false, terminal: false };
const docs = [offre, { ...offre, id: 2 }];

function page() {
  const p = Object.create(PageComparatifConsultation.prototype);
  p.app = { message: vi.fn(), erreur: vi.fn(), publier: vi.fn(), naviguer: vi.fn() };
  p.ouvrir = vi.fn(async () => {});
  return p;
}

beforeEach(() => vi.clearAllMocks());

describe('retenir une offre (B1226B-M22)', () => {
  it('livraison envoyée seulement si elle change, motif vide omis', () => {
    expect(demandeRetenue(offre, { motif: '', livraison: '2027-01-10' }, { cible_tyd_id: 3 })).toEqual({ transformation: { cible_tyd_id: 3 }, motif: null, livraison: null });
    expect(demandeRetenue(offre, { motif: 'Délai', livraison: '2027-01-20' }, {}).livraison).toBe('2027-01-20');
  });
  it('offre en brouillon : retenue en un appel, commande ouverte', async () => {
    ouvrirDialogue.mockResolvedValueOnce({ motif: 'Délai', livraison: '' });
    api.retenirConsultation = vi.fn(async () => ({ retenue: 1, non_retenues: 1, ent_id: 9, ent_numero: 'CF-9' }));
    transformerDocument.mockImplementationOnce(async ({ executer }) => ({ ...await executer({ cible_tyd_id: 3 }), libelle: 'Commande' }));
    const p = page();
    await p.retenir(offre, docs);
    expect(api.retenirConsultation).toHaveBeenCalledWith(1, { transformation: { cible_tyd_id: 3 }, motif: 'Délai', livraison: null });
    expect(p.app.naviguer).toHaveBeenCalled();
    expect(ouvrirDialogue.mock.calls[0][0].html).toContain(texte('sous_traitance_btp.comparatif.retenir_brouillon').slice(0, 30));
  });
  it('refus du serveur : la saisie revient à la réouverture', async () => {
    ouvrirDialogue.mockResolvedValueOnce({ motif: 'Moins cher', livraison: '2027-02-01' }).mockResolvedValueOnce(null);
    transformerDocument.mockRejectedValueOnce(new Error('refus'));
    const p = page();
    await p.retenir(offre, docs);
    expect(p.app.erreur).toHaveBeenCalled();
    await p.retenir(offre, docs);
    expect(ouvrirDialogue.mock.calls[1][0].html).toContain('value="Moins cher"');
    expect(ouvrirDialogue.mock.calls[1][0].html).toContain('value="2027-02-01"');
  });
});

describe('demande d\'un nouvel indice (B1226B-M7)', () => {
  const piece = { document: { ent_id: 5, ent_numero: 'DV-5' }, type: { tyd_libelle: 'Devis' }, totalHt: 100 };
  it('dit qui la traitera avant d\'ouvrir la note', async () => {
    api.demandeValidation = vi.fn(async () => ({ responsable: { id: 1, libelle: 'Léa Roux' }, destinataires: [{ id: 2, libelle: 'Paul Gay' }], en_cours: { id: 8, objet: 'Déjà demandé' } }));
    const app = { naviguer: vi.fn() };
    expect(await demanderNouvelIndice(app, piece)).toBe(true);
    expect(confirmer.mock.calls[0][0]).toContain('Léa Roux, Paul Gay');
    expect(confirmer.mock.calls[0][0]).toContain('Déjà demandé');
    expect(app.naviguer).toHaveBeenCalledTimes(1);
  });
  it('abandonnée : rien ne s\'ouvre', async () => {
    api.demandeValidation = vi.fn(async () => { throw new Error('hors ligne'); });
    confirmer.mockResolvedValueOnce(false);
    const app = { naviguer: vi.fn() };
    expect(await demanderNouvelIndice(app, piece)).toBe(false);
    expect(app.naviguer).not.toHaveBeenCalled();
  });
});
