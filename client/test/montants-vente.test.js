import { describe, it, expect } from 'vitest';
import { montantsVenteMasques } from '../src/app/documents/montants-vente.js';
import { margeAffichee } from '../src/app/documents/marge-affichee.js';
import { Application } from '../src/app/application.js';

const app = (lignes) => Object.assign(Object.create(Application.prototype), { droits: { total: false, lignes } });
const LIRE = { CONSULTER: 'TOUT' };

describe('Droit « montants de vente » (B1228A-M3)', () => {
  it('pièces de vente et ordres masqués, achats et stock lisibles', () => {
    const magasinier = app({ documents: LIRE });
    expect(['V', 'E', 'A', 'T', 'S'].filter((f) => montantsVenteMasques(magasinier, { tyd_famille: f }))).toEqual(['V', 'E']);
    expect(montantsVenteMasques(app({ montants_vente: LIRE }), { tyd_famille: 'V' })).toBe(false);
  });

  it('droits inconnus : rien de masqué (le serveur reste seul juge)', () => {
    expect(montantsVenteMasques(Object.assign(app({}), { droits: null }), { tyd_famille: 'V' })).toBe(false);
  });

  it('relances et rentabilité fermées sans ce droit, même à qui a leur propre droit', () => {
    const sans = app({ relances: LIRE, rentabilite: LIRE });
    expect([sans.acces('relances'), sans.acces('rentabilite'), sans.peut('relances', 'CONSULTER')]).toEqual([false, false, false]);
    const avec = app({ relances: LIRE, montants_vente: LIRE });
    expect([avec.acces('relances'), avec.peut('relances', 'CONSULTER')]).toEqual([true, true]);
  });

  it('aucune marge sur une pièce aux montants masqués', () => {
    expect(margeAffichee({ montantsMasques: true })).toBe(null);
  });
});
