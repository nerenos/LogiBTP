import { describe, it, expect } from 'vitest';
import { texte } from '@logibtp/socle/dictionnaire';
import { libelleRaccourci } from '@logibtp/socle/ui';
import { notesLignePrix, aideQuantiteTitre, pvRecalcule } from '../src/app/documents/aides-lignes.js';
import { PanneauxBtp } from '../src/app/panneaux-btp.js';
import { TL } from '../src/calcul/index.js';

const article = (extra = {}) => ({ lig_id: 1, lig_tyl_id: TL.ELEMENT, lig_art_id: 7, lig_pv_fixe: false, lig_pv_affiche_fixe: false, ...extra });

describe('mention du PV recalculé', () => {
  it('article de la bibliothèque sans PV fixe seulement', () => {
    expect(pvRecalcule(article(), article())).toBe(true);
    expect(pvRecalcule(article({ lig_pv_fixe: true }), article())).toBe(false);
    expect(pvRecalcule(article({ lig_pv_affiche_fixe: true }), article())).toBe(false);
    expect(pvRecalcule(article({ lig_art_id: null }), article())).toBe(false);
  });
  it('PV posé par la ventilation d\'un ouvrage, ouvrage ou document figé : absente', () => {
    expect(pvRecalcule(article(), article({ lig_pv_fixe: true }))).toBe(false);
    expect(pvRecalcule(article(), article({ lig_tyl_id: TL.OUVRAGE }))).toBe(false);
    expect(pvRecalcule(article(), article(), true)).toBe(false);
  });
  it('détail du calcul', () => {
    const detail = (saisie) => PanneauxBtp.prototype.calculDetail.call(
      { editeur: { saisie: { lignes: [saisie] }, fige: false }, regles: { estLigneDePrix: () => false } }, article(),
    ).map(([, v]) => v);
    const mention = texte('document_btp.panneaux.calcul.pv_recalcule');
    expect(detail(article())).toContain(mention);
    expect(detail(article({ lig_pv_fixe: true }))).not.toContain(mention);
    expect(detail(article({ lig_art_id: null }))).not.toContain(mention);
  });
});

describe('infobulle de la quantité', () => {
  const editeur = { estTrancheFrais: (l) => l.lig_type_prix === 'F' };
  const aide = (item, virtuelle = false) => aideQuantiteTitre(editeur, { item, virtuelle });
  it('sur un Titre seulement', () => {
    expect(aide({ lig_tyl_id: TL.TITRE })).toBe(texte('document_btp.editeur.qte_titre'));
    expect(aide({ lig_tyl_id: TL.ELEMENT })).toBe('');
    expect(aide({ lig_tyl_id: TL.SECTION })).toBe('');
    expect(aide({ lig_tyl_id: TL.TITRE, lig_type_prix: 'F' })).toBe('');
    expect(aide({ lig_tyl_id: TL.TITRE }, true)).toBe('');
  });
});

describe('aide-mémoire : ligne de prix sous un Titre', () => {
  it('cite la touche d\'insertion d\'une composante', () => {
    const [[, note]] = notesLignePrix(false);
    expect(note).toBe(texte('document_btp.page.raccourcis_notes.titre', { touche: libelleRaccourci('insererEnfant') }));
  });
  it('lignes limitées par règle : pas de note', () => expect(notesLignePrix(true)).toEqual([]));
});
