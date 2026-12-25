import { describe, it, expect, vi, beforeEach } from 'vitest';
import { texte } from '@logibtp/socle/dictionnaire';
import { TL } from '@logibtp/document';

vi.mock('@logibtp/socle/ui', async (original) => ({ ...await original(), confirmer: vi.fn(async () => true) }));
vi.mock('../src/app/api.js', () => ({ api: { definition: vi.fn(), document: vi.fn(), transformer: vi.fn(), avertissements: vi.fn(async () => []), structureReferentiels: vi.fn() } }));

const { api } = await import('../src/app/api.js');
const { chantiersDesLignes, montantLignesChoisies, transformerDocument } = await import('../src/app/documents/transformation.js');

beforeEach(() => { vi.clearAllMocks(); });

// Campagne T1223d, S8-3 : une demande de prix de deux chantiers donne une commande par chantier.
describe('lignes à transformer d\'une demande de prix', () => {
  const suivi = [
    { lig_id: 1, qte: 10, etapes: [{ etape: 'COMMANDE', reliquat: 10 }] },
    { lig_id: 2, qte: 4, etapes: [{ etape: 'COMMANDE', reliquat: 4 }] },
  ];
  const documentLignes = [{ lig_id: 1, lig_cha_id: 7, lig_montant_ht: '100' }, { lig_id: 2, lig_cha_id: null, lig_montant_ht: '60' }];

  it('montant HT des seules lignes choisies, au prorata de la quantité', () => {
    expect(montantLignesChoisies([{ lig_id: 1, qte: '5' }, { lig_id: 2, qte: '4' }], suivi, documentLignes).toString()).toBe('110');
    expect(montantLignesChoisies([{ lig_id: 2, qte: undefined }], suivi, documentLignes).toString()).toBe('0');
  });
  it('chantiers des lignes : proposés s\'il y en a plusieurs (ligne sans chantier : celui de l\'entête)', async () => {
    api.structureReferentiels.mockResolvedValue({ chantiers: [{ id: 7, code: 'CH-7', libelle: 'École' }] });
    const lignes = documentLignes.map((l) => ({ ...l, lig_tyl_id: TL.ELEMENT, lig_type_prix: 'V' }));
    expect(await chantiersDesLignes({ document: { ent_chantier_id: 8 }, lignes })).toEqual([{ id: 7, libelle: 'CH-7 – École' }, { id: 8, libelle: '#8' }]);
    expect(await chantiersDesLignes({ document: { ent_chantier_id: 7 }, lignes })).toEqual([]);
  });
});

describe('pièce non validée transformée depuis une liste (S9-2)', () => {
  const app = (droits) => ({ message: vi.fn(), naviguer: vi.fn(), moduleActif: () => true, peut: () => true, droits });
  it('sans le droit de valider : demande de validation proposée, rien n\'est transformé', async () => {
    const a = app();
    api.document.mockResolvedValue({ document: { ent_id: 5, ent_groupe_id: 5, ent_numero: 'AOS-1', ent_verrouille: false, ent_total_ht: '10' }, lignes: [] });
    const definition = { type: { tyd_code: 'T_AO', tyd_libelle: 'Appel d\'offres' }, droits: ['CREER'], transformations: [] };
    expect(await transformerDocument({ entId: 5, typeCode: 'T_AO', types: [], definition, app: a })).toBeNull();
    expect(a.naviguer).toHaveBeenCalledWith(expect.stringContaining('/crm/note/nouveau'), { nouvelleFenetre: true });
    expect(api.transformer).not.toHaveBeenCalled();
    definition.droits = ['VALIDER'];
    await transformerDocument({ entId: 5, typeCode: 'T_AO', types: [], definition, app: a });
    expect(a.message).toHaveBeenCalledWith(texte('document_btp.page.transformer_brouillon.valider'), 'avertissement');
  });
});
