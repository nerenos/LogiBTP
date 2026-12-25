import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/app/api.js', () => ({ api: {} }));
const { EditeurDevisBtp } = await import('../src/app/editeur-btp.js');

/** Éditeur réduit à ce que lit le dernier prix négocié. */
function editeur(charger) {
  const e = Object.create(EditeurDevisBtp.prototype);
  const lignes = [{ lig_id: 1, lig_pa: '10', lig_coef_remise: '0.9', lig_pv_fixe: true }];
  Object.assign(e, { tiersPa: () => 7, idElementLie: (l) => l.article ?? null, chargerDernierPrix: charger });
  e.magasin = { modifier: (f) => f({ lignes }) };
  return { e, lignes };
}
const prix = { ent_id: 3, numero: 'CF1', date: '2026-01-02', unite: 'u', prix: 0.0648 };

// Méthodes privées inaccessibles sur un objet sans constructeur : les règles se testent par « Reprendre » et le libellé.
describe('Dernier prix négocié (T1223d, Q11)', () => {
  it('« Reprendre » : prix net, sans remise ni PV fixe, à la précision du prix', () => {
    const { e, lignes } = editeur();
    e.reprendreDernierPrix(1, prix);
    expect(lignes[0]).toMatchObject({ lig_pa: 0.0648, lig_coef_fg: 1, lig_coef_benef: 1, lig_coef_remise: 1, lig_pv_fixe: false, lig_precision_pv: 4 });
  });
  it('libellé : prix, unité, pièce et date', () => {
    const { e } = editeur();
    expect(e.libelleDernierPrix(prix)).toMatch(/0,0648 \/ u \(CF1 du 02\/01\/2026\)/);
  });
});
