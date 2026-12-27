import { describe, it, expect, vi, beforeEach } from 'vitest';
import { texte } from '@logibtp/socle/dictionnaire';

vi.mock('@logibtp/socle/ui', async (original) => ({ ...await original(), confirmer: vi.fn(async () => true) }));
vi.mock('../src/app/api.js', () => ({ api: { avertissements: vi.fn(async () => []) } }));

const { confirmer } = await import('@logibtp/socle/ui');
const { api } = await import('../src/app/api.js');
const { confirmerAvertissements, resumeValidationAchat, nomTiersAchat } = await import('../src/app/documents/avertissements.js');
const { EditeurDevisBtp } = await import('../src/app/editeur-btp.js');
const { resumeReceptions, engagement, excedentReception, receptionControlee } = await import('../src/app/documents/receptions.js');
const { actionsSolde, soldable, solderCommande } = await import('../src/app/documents/solde-commande.js');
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

// Campagne B1226B, N7 et M24.
describe('retour en brouillon et commande soldée', () => {
  const net = (t) => t.replace(/[\u00a0\u202f]/g, ' ');
  it('retour en brouillon : le reçu ne baisse pas, la quantité est signalée à part', () => {
    const suivi = [{ lig_id: 1, numerotation: '1', qte: 10, etapes: [{ etape: 'RECEPTION', transforme: 8, solde: 0, reliquat: 2, brouillons: -2 }] }];
    const e = Object.create(EditeurDevisBtp.prototype);
    e.colonnesAffichees = () => [];
    expect(e.definirReceptions(suivi)).toBe(0);
    expect(e.receptions.get(1)).toEqual({ recu: '10', reste: '0', brouillon: '-2', reliquat: 2 });
    const r = resumeReceptions(suivi, []);
    expect(r.titre).toBe(texte('document_btp.page.receptions.tout_recu'));
    expect(r.detail).toContain('en brouillon');
  });
  it('ligne soldée : montant engagé réduit, plus de « Tout est reçu »', () => {
    const suivi = [{ lig_id: 1, numerotation: '1', qte: 10, solde_manuel: { date: '2026-12-26', utilisateur: 'marie', motif: 'arrêté' }, etapes: [{ etape: 'RECEPTION', transforme: 8, solde: 2, reliquat: 0 }] }];
    const lignes = [{ lig_id: 1, lig_montant_ht: '745.00' }];
    const e = engagement(suivi, lignes);
    expect([e.solde.toString(), e.engage.toString()]).toEqual(['149', '596']);
    const r = resumeReceptions(suivi, lignes);
    expect(r.titre).toContain('pas entièrement reçue');
    expect(net(r.visibles.at(-1))).toContain('596,00');
    expect(engagement([{ ...suivi[0], etapes: [{ etape: 'RECEPTION', transforme: 10, solde: 0, reliquat: 0 }] }], lignes)).toBeNull();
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
  // T1223d, S8-1 : demandes d'une consultation (tiers sans intervenant), identifiants en texte.
  it('nom du fournisseur : intervenant du tiers, sinon intervenant fournisseur, sinon annuaire', async () => {
    const lire = vi.fn(async () => 'Tableaux Bruno');
    const x = (fonction, per_id, tiers) => ({ fonction, per_id, tiers });
    expect(await nomTiersAchat({ ent_tiers_id: '5', ent_intervenants: [x('CLIENT', 1, 'Mairie'), x('FOURNISSEUR', 5, 'Point P')] }, lire)).toBe('Point P');
    expect(await nomTiersAchat({ ent_tiers_id: null, ent_intervenants: [x('CLIENT', 1, 'Mairie'), x('SOUS_TRAITANT', 8, 'Martin Plomberie')] }, lire)).toBe('Martin Plomberie');
    expect(lire).not.toHaveBeenCalled();
    expect(await nomTiersAchat({ ent_tiers_id: 9, ent_intervenants: [x('CLIENT', 1, 'Mairie')] }, lire)).toBe('Tableaux Bruno');
    expect(await nomTiersAchat({ ent_tiers_id: 9 }, async () => { throw new Error('hors ligne'); })).toBe('');
  });
  it('chantier et TTC rappelés s\'ils sont connus', () => {
    const r = resume({ chantier: 'CH-2 · École', totalTtc: '1481.4' });
    expect(r[1]).toContain('CH-2 · École');
    expect(r[3].replace(/[\u00a0\u202f]/g, ' ')).toContain('1 481,40');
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

// Campagne T1223d, S8-2.
describe('solde à la main d\'une commande fournisseur', () => {
  const solde = { date: '2026-12-24T10:00:00Z', utilisateur: 'marie', motif: 'Article arrêté' };
  const suivi = [
    { lig_id: 1, numerotation: '1', qte: 10, solde_manuel: null, etapes: [{ etape: 'RECEPTION', transforme: 6, reliquat: 4 }] },
    { lig_id: 2, numerotation: '2', qte: 5, solde_manuel: solde, etapes: [{ etape: 'RECEPTION', transforme: 2, reliquat: 0 }] },
  ];
  it('ligne soldée : comptée et expliquée dans le résumé du reçu', () => {
    const r = resumeReceptions(suivi, []);
    expect(r.visibles.at(-1)).toContain('1');
    expect(r.detail).toContain('Article arrêté');
    expect(r.detail).toContain('marie');
  });
  it('actions de la ligne : solder ce qui reste, annuler un solde à la main', () => {
    expect(actionsSolde({ recu: 6, reste: 4, solde: null })).toEqual({ solder: true, annuler: false });
    expect(actionsSolde({ recu: 2, reste: 0, solde })).toEqual({ solder: false, annuler: true });
    expect(actionsSolde(undefined)).toEqual({ solder: false, annuler: false });
  });
  it('commande validée en vigueur et droit MODIFIER seulement', () => {
    const def = (code, droits = ['MODIFIER']) => ({ type: { tyd_code: code }, droits });
    const document = { ent_verrouille: true };
    expect(soldable({ definition: def('A_COMMANDE'), document, statut: 'ENVOYE' })).toBe(true);
    expect(soldable({ definition: def('A_COMMANDE', []), document, statut: 'ENVOYE' })).toBe(false);
    expect(soldable({ definition: def('A_COMMANDE'), document, statut: 'ANNULE' })).toBe(false);
    expect(soldable({ definition: def('V_COMMANDE'), document, statut: 'ENVOYE' })).toBe(false);
    expect(soldable({ definition: def('A_COMMANDE'), document: { ent_verrouille: false }, statut: 'BROUILLON' })).toBe(false);
  });
  it('motif demandé, rien d\'envoyé s\'il manque', async () => {
    const solder = vi.fn(async () => []);
    expect(await solderCommande(7, 2, { demander: async () => null, solder })).toBe(false);
    expect(solder).not.toHaveBeenCalled();
    expect(await solderCommande(7, null, { demander: async () => ' Fin de chantier ', solder })).toBe(true);
    expect(solder).toHaveBeenCalledWith(7, null, 'Fin de chantier');
  });
});
