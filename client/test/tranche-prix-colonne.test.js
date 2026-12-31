// Colonne PV d'une tranche à quantité dans la grille BTP (T1231a) : la colonne du module, redéfinie par le cœur, doit
// garder le prix pour une unité.
import { describe, it, expect, vi } from 'vitest';

const { calculerDocument } = await import('../src/calcul/index.js');
const { EditeurDocument } = await import('@logibtp/document/ui');
const { EditeurDevisBtp } = await import('../src/app/editeur-btp.js');

const entree = (qte) => ({
  document: { ent_id: 1, ent_precision_montant: 2, ent_mode_calcul_ouvrage: 'V' },
  taux_tva: [{ ttv_id: 1, ttv_code: 'T20', ttv_libelle: 'TVA 20 %', ttv_taux: 20, ttv_categorie: 'N' }],
  lignes: [
    { lig_id: 1, lig_parent_id: null, lig_ordre: 1, lig_tyl_id: 1, lig_libelle_html: 'Étage', ...(qte ? { lig_qte: qte } : {}) },
    { lig_id: 2, lig_parent_id: 1, lig_ordre: 1, lig_tyl_id: 3, lig_libelle_html: 'Cloison', lig_qte: 10, lig_pv: 10, lig_pv_fixe: true, lig_tva_id: 1 },
  ],
});

function cellulePv(qte) {
  const resultat = calculerDocument(entree(qte));
  const ed = Object.create(EditeurDevisBtp.prototype);
  Object.defineProperty(ed, 'resultat', { value: resultat });
  Object.defineProperty(ed, 'saisie', { value: entree(qte) });
  Object.assign(ed, { definition: { type: { tyd_famille: 'V' }, regles: {} } });
  const espion = vi.spyOn(EditeurDocument.prototype, 'colonnes').mockReturnValue([{ cle: 'qte' }, { cle: 'unite' }, { cle: 'pv' }, { cle: 'pvnet' }]);
  try {
    const calcule = resultat.lignes.find((l) => l.lig_id === 1);
    return { calcule, pv: ed.colonnes().find((c) => c.cle === 'pv').valeur({ item: ed.saisie.lignes[0], calcule }) };
  } finally { espion.mockRestore(); }
}

describe('colonne PV d\'une tranche', () => {
  it('à quantité : prix pour une unité', () => {
    const { calcule, pv } = cellulePv(3);
    expect(Number(calcule.lig_montant_ht)).toBe(300);
    expect(Number(calcule.lig_pv)).toBe(100);
    expect(pv).toBe('100,00');
  });

  it('sans quantité : vide', () => {
    expect(cellulePv(null).pv).toBe('');
  });
});
