import { describe, it, expect } from 'vitest';
import { TL } from '@logibtp/document';
import { texte } from '@logibtp/socle/dictionnaire';
import { TYPE_DOCUMENT } from '../src/app/codes.js';
import { resumeValidationOrdre } from '../src/app/documents/avertissements.js';

const CLE = 'documents_btp.avertissements.ordre';

describe('Fenêtre de validation d’un ordre (T1223d, S11-5)', () => {
  it('chantier, lignes sans les composantes, date de besoin et effet', () => {
    const lignes = [{ lig_id: 1, lig_parent_id: null, lig_tyl_id: TL.TITRE }, { lig_id: 2, lig_parent_id: 1, lig_tyl_id: TL.OUVRAGE },
      { lig_id: 3, lig_parent_id: 2, lig_tyl_id: TL.ELEMENT }, { lig_id: 4, lig_parent_id: 1, lig_tyl_id: TL.ELEMENT }];
    expect(resumeValidationOrdre({ code: TYPE_DOCUMENT.E_OF, chantier: 'CH-1 · Essai', lignes, besoin: '2026-12-31' }))
      .toEqual(['Chantier : CH-1 · Essai', '2 lignes', 'Pour le 31/12/2026', texte(`${CLE}.effet`), texte(`${CLE}.figee`)]);
  });
  it('demande vide, sans chantier : dit telle quelle, avec son effet propre', () => {
    expect(resumeValidationOrdre({ code: TYPE_DOCUMENT.E_DAC })).toEqual([texte(`${CLE}.sans_chantier`), texte(`${CLE}.aucune_ligne`), texte(`${CLE}.effet_E_DAC`), texte(`${CLE}.figee`)]);
  });
});
