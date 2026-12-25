// PV net saisi sur une ligne sans PA ni remise (T1225a, N5) : PV affiché imposé, sans cocher « PV affiché fixe ».

import { describe, it, expect } from 'vitest';

const { EditeurDevisBtp } = await import('../src/app/editeur-btp.js');

function editeur(ligne) {
  const ed = Object.create(EditeurDevisBtp.prototype);
  const messages = [];
  Object.assign(ed, {
    magasin: { saisie: { document: {}, lignes: [ligne] }, modifier: (f) => f(ed.magasin.saisie), lectureSeule: false },
    regles: { apresModification: () => {}, estLigneDePrix: () => true }, grille: {}, definition: { type: { tyd_famille: 'V' }, unites: [] },
    surMessage: (m) => messages.push(m), champVerrouille: () => false,
  });
  Object.defineProperty(ed, 'saisie', { get: () => ed.magasin.saisie });
  Object.defineProperty(ed, 'fige', { get: () => false });
  return { ed, messages };
}

describe('PV net saisi (T1225a, N5)', () => {
  it('saisie dans la colonne PV net : PV affiché imposé, PV fixe retiré', () => {
    const ligne = { lig_id: 1, lig_tyl_id: 3, lig_pv_fixe: true, lig_pv: '10' };
    const { ed } = editeur(ligne);
    expect(ed.modifierCellule(1, 'lig_pv_affiche', '500')).toBe(true);
    expect(ligne).toMatchObject({ lig_pv_affiche: '500', lig_pv_affiche_fixe: true, lig_pv_fixe: false });
    expect(ed.modifierCellule(1, 'lig_pv_affiche', '')).toBe(true);
    expect(ligne).toMatchObject({ lig_pv_affiche: null, lig_pv_affiche_fixe: false });
  });

  it('PV affiché saisi dans le panneau : imposé de même', () => {
    const ligne = { lig_id: 1, lig_tyl_id: 3 };
    const { ed } = editeur(ligne);
    ed.modifierLigne(1, 'lig_pv_affiche', '500');
    expect(ligne).toMatchObject({ lig_pv_affiche: '500', lig_pv_affiche_fixe: true });
  });

  it('nombre invalide : refusé avec un message', () => {
    const { ed, messages } = editeur({ lig_id: 1, lig_tyl_id: 3 });
    expect(ed.modifierCellule(1, 'lig_pv_affiche', 'abc')).toBe(false);
    expect(messages).toHaveLength(1);
  });

  it('colonne saisissable seulement sans remise ni prorata', () => {
    const { ed } = editeur({ lig_id: 1, lig_tyl_id: 3 });
    ed.saisissable = () => true;
    expect(ed.pvNetSaisissable({ lig_tyl_id: 3, lig_coef_remise: '1' })).toBe(true);
    expect(ed.pvNetSaisissable({ lig_tyl_id: 3, lig_coef_remise: '0.9' })).toBe(false);
    expect(ed.pvNetSaisissable({ lig_tyl_id: 3, lig_coef_prorata: '1.02' })).toBe(false);
  });
});

describe('prix saisi dans une pièce d\'achat (T1225a, N14)', () => {
  it('colonne PV d\'une commande fournisseur : PA saisi, sans coefficient ni PV fixe', () => {
    const ligne = { lig_id: 1, lig_tyl_id: 3, lig_pa: '6.42', lig_coef_fg: '1.1', lig_coef_benef: '1.2', lig_pv_fixe: false };
    const { ed } = editeur(ligne);
    ed.definition.type = { tyd_famille: 'A' };
    ed.estCompose = () => false;
    expect(ed.modifierCellule(1, 'lig_pv', '6,30')).toBe(true);
    expect(ligne).toMatchObject({ lig_coef_fg: '1', lig_coef_benef: '1', lig_pv_fixe: false });
    expect(Number(ligne.lig_pa)).toBe(6.3);
  });

  it('vente : PV fixe comme avant', () => {
    const ligne = { lig_id: 1, lig_tyl_id: 3, lig_pa: '6.42' };
    const { ed } = editeur(ligne);
    ed.estCompose = () => false;
    expect(ed.modifierCellule(1, 'lig_pv', '7')).toBe(true);
    expect(ligne).toMatchObject({ lig_pa: '6.42', lig_pv_fixe: true });
  });
});
