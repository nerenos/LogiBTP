import { describe, it, expect } from 'vitest';
import { appliquerReponse } from '../src/app/documents/reponse.js';

// Lignes système du serveur reprises dans l'éditeur après un enregistrement (T1223d, S10-1).
describe('réponse de l\'enregistrement : lignes système du pied', () => {
  const tva = { lig_id: 3, lig_parent_id: null, lig_tyl_id: 8, lig_ordre: 2 };
  const prix = (o = {}) => ({ lig_id: 1, lig_parent_id: null, lig_tyl_id: 3, lig_ordre: 1, lig_libelle_html: 'Saisi', ...o });
  const acompte = (o = {}) => ({ lig_id: 9, lig_parent_id: null, lig_ordre: 4, lig_libelle_html: 'Déduction', lig_pied_valeur: '800', lig_pied_sens: -1, lig_proprietes: { poste_marche: 'A1' }, ...o });
  const appliquer = (lignes, serveur, options) => {
    const d = { document: { ent_id: 7 }, lignes, metres: [], variables: [], ventilations: [] };
    appliquerReponse(d, { document: { document: { ent_id: 7 }, lignes: serveur }, correspondance_lignes: {} }, options);
    return d.lignes;
  };

  it('déduction ajoutée, puis mise à jour ; la saisie des autres lignes est gardée', () => {
    expect(appliquer([prix(), tva], [prix({ lig_libelle_html: 'Serveur' }), tva, acompte()])).toMatchObject([{ lig_libelle_html: 'Saisi' }, { lig_id: 3 }, { lig_id: 9, lig_pied_valeur: '800' }]);
    expect(appliquer([prix(), acompte()], [prix(), acompte({ lig_pied_valeur: '1200' })])[1].lig_pied_valeur).toBe('1200');
  });

  it('déduction retirée par le serveur ; ligne inconnue du client jamais ajoutée', () => {
    expect(appliquer([prix(), acompte()], [prix()])).toHaveLength(1);
    expect(appliquer([acompte()], [prix(), acompte()]).map((l) => l.lig_id)).toEqual([9]);
  });

  it('correspondance rendue pour les lignes et les métrés (B1226B-M4)', () => {
    const d = { document: { ent_id: 7 }, lignes: [prix({ lig_id: -2, lig_mtr_id: -5 })], metres: [{ mtr_id: -5, mtr_lig_id: -2 }], variables: [], ventilations: [] };
    const map = appliquerReponse(d, { document: { document: { ent_id: 7 }, lignes: [] }, correspondance_lignes: { '-2': 12 }, correspondances: { metres: { '-5': 30 } } });
    expect([map(-2), map(4), map(null), map.metre(-5), map.metre(null)]).toEqual([12, 4, null, 30, null]);
    expect(d.metres[0]).toEqual({ mtr_id: 30, mtr_lig_id: 12 });
  });

  it('saisie continuée depuis l\'envoi : lignes inchangées', () => {
    expect(appliquer([prix()], [prix(), acompte()], { identiteSeule: true })).toHaveLength(1);
  });
});
