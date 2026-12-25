import { describe, it, expect } from 'vitest';
import { ciblesHorsMarche } from '../src/app/documents/transformation.js';

// Commande d'un marché (campagne T1223d, S10-10) : les documents refusés par MARCHE_CREATION ne sont plus proposés.
const cibles = ['V_RECEPTION', 'V_SITUATION', 'V_FACTURE_AVT', 'V_FACTURE', 'A_COMMANDE'].map((code) => ({ code }));

describe('cibles de transformation d\'une commande de marché', () => {
  it('situation, BL et facture d\'avancement retirés', () => {
    expect(ciblesHorsMarche(cibles, { typeCode: 'V_COMMANDE', marche: 3 }).map((c) => c.code)).toEqual(['V_FACTURE', 'A_COMMANDE']);
  });
  it('commande sans marché ou autre type : tout reste proposé', () => {
    expect(ciblesHorsMarche(cibles, { typeCode: 'V_COMMANDE', marche: null })).toEqual(cibles);
    expect(ciblesHorsMarche(cibles, { typeCode: 'V_SITUATION', marche: 3 })).toEqual(cibles);
  });
});
