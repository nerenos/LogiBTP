// Alerte de quantité au-delà du reste, à l'ouverture comme à l'enregistrement (T1231a, M15).
import { describe, it, expect, vi } from 'vitest';
import { AVERTISSEMENT_DOCUMENT } from '@logibtp/document';

vi.mock('../src/app/api.js', () => ({ api: {} }));
const { depassementsServeur } = await import('../src/app/documents/avertissements.js');

describe('avertissements du serveur gardés dans les notifications', () => {
  const depassement = { lig_id: 3, code: AVERTISSEMENT_DOCUMENT.QUANTITE_DEPASSEE, message: 'au-delà du reste' };

  it('la quantité au-delà du reste, pas les avertissements que le moteur recalcule', () => {
    expect(depassementsServeur([{ lig_id: 1, code: 'PV_FIXE_VIDE' }, depassement])).toEqual([depassement]);
  });

  it('pièce sans alerte (champ absent) : rien, les alertes de la pièce précédente sont remplacées', () => {
    expect(depassementsServeur(undefined)).toEqual([]);
  });
});
