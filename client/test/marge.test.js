import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { arrondir } from '@logibtp/socle';
import { calculerDocument, margeNette } from '../src/calcul/index.js';
import { feuillesAnalyse, agreger } from '../src/app/analyse-calcul.js';

// Jeu partagé avec MargeNetteTests.cs.
describe('Marge nette du document (jeu 02_marge_nette.json)', () => {
  const { cas } = JSON.parse(fs.readFileSync(new URL('../../tests/controles/02_marge_nette.json', import.meta.url), 'utf8'));

  it.each(cas.map((c) => [c.nom, c]))('%s', (_, c) => {
    const resultat = calculerDocument(c.entree);
    expect(resultat.erreurs).toEqual([]);
    const m = margeNette(resultat.lignes);
    const obtenu = Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v === null ? null : Number(arrondir(v, 10)) + 0]));
    expect(obtenu).toEqual(c.attendu);
    // Même marge que le total de l'onglet Analyse, au centime (hors postes de pied, que l'onglet ne compte pas).
    if (c.hors_analyse) return;
    const a = agreger(feuillesAnalyse(resultat, c.entree), resultat.document.ent_coef_fa);
    // Lignes sans prix d'achat : marge non calculable dans l'onglet comme au pied (B1225B, M6).
    if (m.sansPa > 0) { expect(a.sansPa).toBeGreaterThan(0); expect(a.margeNette).toBeNull(); return; }
    expect(a.margeNette).toBeCloseTo(Number(m.marge), 2);
    if (m.taux !== null) expect(a.tauxNette).toBeCloseTo(Number(m.taux), 6);
  });

  it('rend des valeurs non arrondies', () => {
    const m = margeNette([{ lig_id: 1, lig_parent_id: null, lig_tyl_id: 3, lig_montant_ht: '100', lig_montant_pr: '80', lig_coef_fa: '1.05', lig_coef_prorata: '1.1' }]);
    expect(m.vente.toFixed(12)).toBe('86.580086580087');
    expect(m.taux.toFixed(12)).toBe('0.076000000000');
  });

  it('type de prix absent : compté comme vendu', () => {
    const m = margeNette([{ lig_id: 1, lig_parent_id: null, lig_tyl_id: 3, lig_type_prix: null, lig_montant_ht: '100', lig_montant_pr: '80', lig_coef_fa: '1', lig_coef_prorata: '1' }]);
    expect(Number(m.marge)).toBe(20);
  });
});
