import { describe, it, expect, vi, beforeEach } from 'vitest';
import { texte } from '@logibtp/socle/dictionnaire';

vi.mock('@logibtp/socle/ui', async (original) => ({ ...await original(), confirmer: vi.fn(async () => true) }));
vi.mock('../src/app/api.js', () => ({ api: { avertissements: vi.fn(async () => []) } }));

const { confirmer } = await import('@logibtp/socle/ui');
const { api } = await import('../src/app/api.js');
const { confirmerAvertissements, resumeValidationAchat } = await import('../src/app/documents/avertissements.js');
const { EditeurDevisBtp } = await import('../src/app/editeur-btp.js');
const { resumeReceptions, excedentReception, receptionControlee } = await import('../src/app/documents/receptions.js');
const { choisirLignes } = await import('../src/app/documents/transformation.js');

beforeEach(() => { vi.clearAllMocks(); });

// Campagne T1223a, lot 11.
describe('reçu d\'une commande fournisseur', () => {
  const editeur = () => {
    const e = Object.create(EditeurDevisBtp.prototype);
    e.grille = { definirColonnes: vi.fn() };
    e.colonnesAffichees = () => [];
    return e;
  };
  it('reçu et reste par ligne lus à l\'étape réception ; lignes à recevoir comptées', () => {
    const e = editeur();
    const n = e.definirReceptions([
      { lig_id: 1, etapes: [{ etape: 'RECEPTION', transforme: 40, reste: 20 }, { etape: 'FACTURATION', transforme: 0, reste: 60 }] },
      { lig_id: 2, etapes: [{ etape: 'RECEPTION', transforme: 120, reste: -80 }] },
      { lig_id: 3, etapes: [{ etape: 'FACTURATION', transforme: 0, reste: 5 }] },
    ]);
    expect(n).toBe(1);
    expect([...e.receptions]).toEqual([[1, { recu: 40, reste: 20 }], [2, { recu: 120, reste: -80 }]]);
    expect(e.grille.definirColonnes).toHaveBeenCalled();
  });
});

describe('confirmation de la validation d\'un achat', () => {
  const resume = (o = {}) => resumeValidationAchat({ famille: 'A', code: 'A_COMMANDE', tiers: 'Point P', totalHt: '1234.5', ...o });
  it('commande fournisseur : fournisseur, montant HT et effet ; vente : rien', () => {
    const r = resume();
    expect(r[0]).toBe(texte('documents_btp.avertissements.achat.tiers', { tiers: 'Point P' }));
    expect(r[1].replace(/[\u00a0\u202f]/g, ' ')).toContain('1 234,50');
    expect(r[2]).toBe(texte('documents_btp.avertissements.achat.effet_A_COMMANDE'));
    expect(resume({ code: 'A_AVOIR' })[2]).toBe(texte('documents_btp.avertissements.achat.effet'));
    expect(resume({ tiers: '' })[0]).toContain(texte('documents_btp.avertissements.achat.sans_tiers'));
    expect(resume({ famille: 'V' })).toBeNull();
  });
  it('la fenêtre s\'ouvre toujours, même sans avertissement ni marge', async () => {
    expect(await confirmerAvertissements(1, 'VALIDER', 'Valider', { resume: resume() })).toBe(true);
    expect(confirmer).toHaveBeenCalledTimes(1);
    expect(confirmer.mock.calls[0][1].html).toContain('Point P');
    expect(await confirmerAvertissements(1, 'VALIDER', 'Valider', {})).toBe(true);
    expect(confirmer).toHaveBeenCalledTimes(1);
    api.avertissements.mockRejectedValueOnce(new Error('hors ligne'));
    await confirmerAvertissements(1, 'VALIDER', 'Valider', { resume: resume() });
    expect(confirmer).toHaveBeenCalledTimes(2);
  });
});
