import { TL } from '@logibtp/document';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { texte } from '@logibtp/socle/dictionnaire';
import { formatNombre } from '@logibtp/socle/ui';

vi.mock('@logibtp/socle/ui', async (original) => ({ ...await original(), confirmer: vi.fn(async () => true) }));
vi.mock('../src/app/api.js', () => ({ api: { avertissements: vi.fn(async () => []) } }));

const { confirmer } = await import('@logibtp/socle/ui');
const { acompteDeduit, confirmerAvertissements, resumeValidationAvancement } = await import('../src/app/documents/avertissements.js');

beforeEach(() => { vi.clearAllMocks(); });

const t = (cle, params) => texte(`documents_btp.avertissements.avancement.${cle}`, params);
const n = (v) => formatNombre(v, 2);

// Campagne T1223c, lot 8.
describe('rappel de la validation d\'une pièce d\'avancement', () => {
  it('situation : marché, numéro provisoire, cumul, déjà facturé, reste, retenue à la facture', () => {
    expect(resumeValidationAvancement({
      code: 'V_SITUATION', marche: 'M-1 · Gros œuvre', retenuePct: 5,
      document: { ent_total_ht: '15516.01' }, situation: { precedent: '12191.01', periode: '3325.00' },
    })).toEqual([
      t('marche', { marche: 'M-1 · Gros œuvre' }), t('numero_provisoire'), t('cumul', { montant: n('15516.01') }),
      t('deja_facture', { montant: n('12191.01') }), t('reste', { montant: n('3325.00') }), t('retenue_situation', { taux: n(5) }),
    ]);
  });

  it('facture d\'avancement : période, TVA, TTC, retenue et net à payer', () => {
    const document = { ent_total_ht: '6649.64', ent_total_tva: '1329.93', ent_total_ttc: '7979.57', ent_net_a_payer: '7580.59' };
    expect(resumeValidationAvancement({ code: 'V_FACTURE_AVT', document, retenuePct: 5, retenue: '398.98' })).toEqual([
      t('periode', { montant: n('6649.64') }), t('tva', { montant: n('1329.93') }), t('ttc', { montant: n('7979.57') }),
      t('retenue_taux', { taux: n(5), montant: n('398.98') }), t('net', { montant: n('7580.59') }),
    ]);
    // Sans retenue : pas de ligne.
    expect(resumeValidationAvancement({ code: 'V_FACTURE_AVT', document, retenue: '0' })).toHaveLength(4);
  });

  // T1223d, S10-1 : l'acompte est au pied du brouillon, le net annoncé est celui de la pièce validée.
  it('facture d\'avancement : acompte déduit rappelé avant le net', () => {
    const lignes = [
      { lig_montant_ht: '4000' }, { lig_montant_ht: '-240', lig_proprietes: { poste_marche: 'R' } },
      { lig_montant_ht: '-800', lig_proprietes: { poste_marche: 'A12' } },
    ];
    expect(acompteDeduit(lignes)).toBe('800');
    const document = { ent_total_ht: '4000', ent_total_tva: '800', ent_total_ttc: '4800', ent_net_a_payer: '3760' };
    expect(resumeValidationAvancement({ code: 'V_FACTURE_AVT', document, retenue: '240', acompte: acompteDeduit(lignes) }).slice(-2))
      .toEqual([t('acompte', { montant: n('800') }), t('net', { montant: n('3760') })]);
  });

  // B1226B-M12 : acompte déduit en HT, la période s'affiche avant sa déduction ; client rappelé.
  it('facture d\'avancement : période avant acompte, acompte HT, HT de la facture', () => {
    const lignes = [{ lig_tyl_id: 5, lig_montant_ht: '-800', lig_proprietes: { poste_marche: 'A12' } }, { lig_tyl_id: TL.PIED_TTC, lig_montant_ht: '-10', lig_proprietes: { poste_marche: 'A13' } }];
    expect(acompteDeduit(lignes, { horsTaxe: true })).toBe('800');
    const document = { ent_total_ht: '3200', ent_total_tva: '640', ent_total_ttc: '3840', ent_net_a_payer: '3840' };
    expect(resumeValidationAvancement({ code: 'V_FACTURE_AVT', client: 'Mairie', document, acompte: '800', acompteHt: '800' })).toEqual([
      t('client', { client: 'Mairie' }), t('periode', { montant: n('4000') }), t('acompte', { montant: n('800') }), t('ht_net', { montant: n('3200') }),
      t('tva', { montant: n('640') }), t('ttc', { montant: n('3840') }), t('net', { montant: n('3840') }),
    ]);
  });

  it('autre type : pas de rappel', () => {
    expect(resumeValidationAvancement({ code: 'V_FACTURE', document: {} })).toBeNull();
    expect(resumeValidationAvancement({ code: 'A_COMMANDE', document: {} })).toBeNull();
  });

  it('la fenêtre s\'ouvre même sans avertissement ; le message de validation nomme le statut', async () => {
    await confirmerAvertissements(1, 'VALIDER', 'Valider', { resume: resumeValidationAvancement({ code: 'V_SITUATION', document: { ent_total_ht: 1 }, rang: 2 }) });
    expect(confirmer).toHaveBeenCalledOnce();
    expect(confirmer.mock.calls[0][1].html).toContain(t('numero', { rang: 2 }));
    expect(texte('document_btp.page.valide', { numero: 'CF-1', statut: 'Envoyé' })).toContain('CF-1 · Envoyé');
  });
});
