import { describe, it, expect } from 'vitest';
import { calculerDocument } from '../src/calcul/index.js';
import { feuillesAnalyse, agreger } from '../src/app/analyse-calcul.js';

// T1225a, B1 : ouvrage calculé au déboursé (coefficients sur l'ouvrage, composantes à 1) ; l'analyse doit retomber
// sur le total du document.
const taux = [{ ttv_id: 1, ttv_code: 'T20', ttv_taux: '20', ttv_defaut: true }];
const ligne = (x) => ({ lig_ent_id: 1, lig_tva_id: 1, lig_coef_fg: 1, lig_coef_benef: 1, lig_coef_remise: 1, lig_proprietes: {}, ...x });

function devis(mode) {
  return {
    document: { ent_id: 1, ent_mode_calcul_ouvrage: 'V', ent_coef_fa: 1 },
    lignes: [
      ligne({ lig_id: 1, lig_parent_id: null, lig_ordre: 1, lig_tyl_id: 2, lig_qte: 42.5, lig_coef_fg: 1.12, lig_coef_benef: 1.18, lig_mode_calcul_ouvrage: mode, lig_nat_id: 1 }),
      ligne({ lig_id: 2, lig_parent_id: 1, lig_ordre: 1, lig_tyl_id: 3, lig_qte: 1, lig_pa: 21, lig_nat_id: 1 }),
      ligne({ lig_id: 3, lig_parent_id: 1, lig_ordre: 2, lig_tyl_id: 3, lig_qte: 1, lig_pa: 19.25, lig_nat_id: 2 }),
      ligne({ lig_id: 4, lig_parent_id: null, lig_ordre: 2, lig_tyl_id: 3, lig_qte: 10, lig_pa: 38, lig_coef_fg: 1.35, lig_coef_benef: 1.15, lig_nat_id: 2 }),
    ],
    variables: [],
  };
}

describe('Analyse : ouvrage au déboursé (T1225a, B1)', () => {
  it('prix client et PV de l’analyse égaux au total du document', () => {
    const saisie = devis('D');
    const r = calculerDocument({ ...saisie, taux_tva: taux });
    const ouvrage = r.lignes.find((l) => l.lig_id === 1);
    expect(Number(ouvrage.lig_pv)).toBeCloseTo(53.1944, 4);
    const a = agreger(feuillesAnalyse(r, saisie), 1);
    const attendu = 42.5 * Number(ouvrage.lig_pv) + 10 * Number(r.lignes.find((l) => l.lig_id === 4).lig_pv);
    expect(a.pv).toBeCloseTo(attendu, 2);
    expect(a.client).toBeCloseTo(attendu, 2);
    expect(a.rev).toBeCloseTo(42.5 * Number(ouvrage.lig_pr) + 10 * 38 * 1.35, 2);
  });

  it('ouvrage au PV des composantes : inchangé', () => {
    const saisie = devis('V');
    const r = calculerDocument({ ...saisie, taux_tva: taux });
    const a = agreger(feuillesAnalyse(r, saisie), 1);
    const ouvrage = r.lignes.find((l) => l.lig_id === 1);
    expect(a.pv).toBeCloseTo(42.5 * Number(ouvrage.lig_pv) + 10 * Number(r.lignes.find((l) => l.lig_id === 4).lig_pv), 2);
  });
});
