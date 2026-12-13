import { describe, it, expect } from 'vitest';
import { existe } from '@logibtp/socle/dictionnaire';
import { NIVEAU_NOTIFICATION } from '@logibtp/socle';
import { TYPE_FACTURE } from '@logibtp/facture-electronique';
import { optionsNaturesFe, optionsNiveaux, optionsTypesFacture, parametrageFeHtml } from '../src/app/facture-electronique/parametrage-fe.js';
import { NATURE_FE } from '../src/app/codes.js';

// Écrans de paramétrage de la facturation électronique (TODO § RFE) : signaux, BT-3 par type de pièce, nature par nature
// d'article ; valeurs permises alignées sur Btp/ParametrageFeBtp.cs (contrainte ck_tyd_fe_type_facture de db/299).
describe('paramétrage de la facturation électronique', () => {
  it('chaque option a son libellé', () => {
    const cles = [
      ...Object.values(NIVEAU_NOTIFICATION).map((v) => `facture_electronique_btp.parametrage.niveaux.${v}`),
      ...Object.values(TYPE_FACTURE).map((v) => `facture_electronique_btp.parametrage.types_facture.${v}`),
      ...[NATURE_FE.BIENS, NATURE_FE.SERVICES].map((v) => `facture_electronique_btp.parametrage.natures.${v}`),
    ];
    for (const c of cles) expect(existe(c), c).toBe(true);
    expect(optionsTypesFacture().map((o) => o.valeur)).toHaveLength(16);
    expect(optionsNiveaux().map((o) => o.valeur)).toEqual(Object.values(NIVEAU_NOTIFICATION));
    expect(optionsNaturesFe().map((o) => o.valeur)).toEqual(['B', 'S']);
  });

  it('trois tableaux, cases désactivées sans droit de paramétrage', () => {
    const p = {
      signaux: [{ code: 'RECUE', libelle: 'Facture reçue', niveau: 'INFO', actif: true }],
      types: [{ code: 'V_FACTURE', libelle: 'Facture', type_facture: '380' }],
      natures: [{ id: 3, code: 'MAT', libelle: 'Matériaux', actif: false, nature: 'B' }],
    };
    const lecture = parametrageFeHtml(p);
    expect(lecture).toContain('data-signal="RECUE"');
    expect(lecture).toContain('data-type="V_FACTURE"');
    expect(lecture).toContain('data-nature="3"');
    expect(lecture).toMatch(/data-actif[^>]*checked[^>]*disabled/);
    expect(parametrageFeHtml(p, { peutModifier: true })).not.toContain('disabled');
  });
});
