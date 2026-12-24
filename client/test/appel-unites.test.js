// Unité changée sur une ligne liée à un article (T1223c, lot 13) : conversion proposée, absence signalée, article lu
// avant de conclure, libellé de l'unité en infobulle.

import { describe, it, expect, vi, beforeEach } from 'vitest';

import { texte } from '@logibtp/socle/dictionnaire';

const dialogues = [];
vi.mock('@logibtp/socle/ui', async (original) => ({
  ...await original(),
  ouvrirDialogue: (o) => { dialogues.push(o); return Promise.resolve(null); },
}));

const { EditeurDevisBtp } = await import('../src/app/editeur-btp.js');

const ba13 = { id: 7, type: 'ARTICLE', code: 'BA13', unite_stock: 'm2', unite_achat: 'pl', unite_vente: 'm2', unites: [{ unite: 'pl', formule: '3' }], donnees: {} };

function editeur({ charger = async () => ba13, lu = true } = {}) {
  const ligne = { lig_id: 1, lig_tyl_id: 3, lig_art_id: 7, lig_unt_code: 'm2', lig_pa: 4, lig_qte: 30 };
  const ed = Object.create(EditeurDevisBtp.prototype);
  const messages = [];
  Object.assign(ed, {
    magasin: { saisie: { document: {}, lignes: [ligne] }, modifier: (f) => f(ed.magasin.saisie), lectureSeule: false },
    regles: { apresModification: () => {} }, grille: {}, definition: { type: { tyd_famille: 'V' }, unites: [] },
    chargerElement: charger, surMessage: (m, o) => messages.push([m, o]), surOuvrirElement: vi.fn(),
    champVerrouille: () => false,
  });
  Object.defineProperty(ed, 'saisie', { get: () => ed.magasin.saisie });
  Object.defineProperty(ed, 'fige', { get: () => false });
  Object.defineProperty(ed, 'choixConversion', { value: null });
  if (lu) ed.elements = new Map([[7, ba13]]);
  return { ed, ligne, messages };
}

const attendre = () => new Promise((r) => { setTimeout(r); });

describe('changement d\'unité d\'une ligne liée à un article', () => {
  beforeEach(() => { dialogues.length = 0; });

  it('BA13 m2 → pl : conversion proposée', () => {
    const { ed, messages } = editeur();
    expect(ed.changerUnite(1, 'pl')).toBe(true);
    expect(dialogues).toHaveLength(1);
    // Par défaut, la quantité suit le prix (T1223d, M4).
    expect(dialogues[0].boutons.filter((b) => b.principal).map((b) => b.libelle)).toEqual([texte('document_btp.editeur.unites.convertir_qte')]);
    expect(messages).toEqual([]);
  });

  it('saisie dans la grille, m2 → u : un seul message', () => {
    const { ed, ligne, messages } = editeur();
    expect(ed.modifierCellule(1, 'lig_unt_code', ' u ')).toBe(true);
    expect(ligne.lig_unt_code).toBe('u');
    expect(messages).toHaveLength(1);
  });

  it('BA13 m2 → u : message avec accès à la fiche, prix inchangé', () => {
    const { ed, ligne, messages } = editeur();
    ed.modifierLigne(1, 'lig_unt_code', 'u');
    expect(ligne.lig_unt_code).toBe('u');
    expect(ligne.lig_pa).toBe(4);
    expect(dialogues).toHaveLength(0);
    const [[message, options]] = messages;
    expect(message).toContain('m2');
    expect(message).toContain('BA13');
    expect(options.niveau).toBe('avertissement');
    options.details[0].aller();
    expect(ed.surOuvrirElement).toHaveBeenCalledWith(7, null);
  });

  it('article non chargé : lu avant de conclure', async () => {
    const charger = vi.fn(async () => ba13);
    const { ed, ligne, messages } = editeur({ charger, lu: false });
    expect(ed.changerUnite(1, 'u')).toBe(true);
    expect(ligne.lig_unt_code).toBe('m2');
    await attendre();
    expect(charger).toHaveBeenCalledWith(7);
    expect(ligne.lig_unt_code).toBe('u');
    expect(messages).toHaveLength(1);
  });

  it('article non chargé, deux unités de suite : la dernière l\'emporte', async () => {
    const { ed, ligne, messages } = editeur({ lu: false });
    ed.changerUnite(1, 'u');
    ed.changerUnite(1, 'pl');
    await attendre();
    expect(dialogues).toHaveLength(1);
    expect(messages).toEqual([]);
    expect(ligne.lig_unt_code).toBe('m2');
  });

  it('lecture en échec : l\'unité change quand même', async () => {
    const { ed, ligne, messages } = editeur({ charger: async () => { throw new Error('hors ligne'); }, lu: false });
    ed.changerUnite(1, 'u');
    await attendre();
    expect(ligne.lig_unt_code).toBe('u');
    expect(messages).toEqual([]);
  });
});

describe('colonne d\'unité', () => {
  it('libellé de l\'unité en infobulle', () => {
    const { ed } = editeur();
    ed.definition.unites = [{ unt_code: 'ft', unt_libelle: 'forfait' }];
    const base = Object.getPrototypeOf(EditeurDevisBtp.prototype);
    const espion = vi.spyOn(base, 'colonnes').mockReturnValue([{ cle: 'unite' }]);
    try {
      const c = ed.colonnes().find((x) => x.cle === 'unite');
      expect(c.titreCellule({ calcule: { lig_unt_code: 'ft' } })).toBe('forfait');
      expect(c.titreCellule({ calcule: {} })).toBe('');
    } finally { espion.mockRestore(); }
  });
});
