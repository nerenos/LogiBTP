import { describe, it, expect } from 'vitest';
import { ERREUR_REGLEMENT } from '@logibtp/reglement';
import { enregistrerPaiement } from '../src/app/pages/reglements.js';

// Paiement d'un tiers bloqué (T1223d, S9-1) : motif demandé à qui peut forcer, refus sinon.
const refus = (forcable) => Object.assign(new Error('Paiement bloqué'), { code: ERREUR_REGLEMENT.PAIEMENT_BLOQUE, details: { motifs: ['Kbis (manquante)'], forcable } });
const serveur = (forcable) => {
  const envois = [];
  return { envois, enregistrer: async (r) => { envois.push(r); if (!r.motif_forcage) throw refus(forcable); } };
};

describe('règlement d’un tiers bloqué', () => {
  it('renvoie le règlement avec le motif saisi', async () => {
    const s = serveur(true);
    expect(await enregistrerPaiement({ montant: '100' }, { enregistrer: s.enregistrer, demander: async () => ' Accord du gérant ' })).toBe(true);
    expect(s.envois).toEqual([{ montant: '100' }, { montant: '100', motif_forcage: 'Accord du gérant' }]);
  });
  it('ne force rien si l’utilisateur renonce', async () => {
    const s = serveur(true);
    expect(await enregistrerPaiement({}, { enregistrer: s.enregistrer, demander: async () => null })).toBe(false);
    expect(s.envois).toHaveLength(1);
  });
  it('laisse remonter le refus sans le droit de forcer', async () => {
    let demande = false;
    await expect(enregistrerPaiement({}, { enregistrer: serveur(false).enregistrer, demander: async () => { demande = true; return 'x'; } })).rejects.toThrow('Paiement bloqué');
    expect(demande).toBe(false);
  });
});
