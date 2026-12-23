import { describe, it, expect } from 'vitest';
import { EditeurDocument, titreAvancement } from '../ui/editeur-document.js';

// Situation (présentation C) : le « précédent » est le déjà facturé, la « période » le reste à facturer (T1223a, lot 3).
function editeur(presentation) {
  const e = Object.create(EditeurDocument.prototype);
  const saisie = { document: { ent_avt_presentation: presentation, ent_precision_montant: 2 }, lignes: [] };
  Object.defineProperty(e, 'saisie', { get: () => saisie });
  Object.defineProperty(e, 'restes', { get: () => null, configurable: true });
  return e;
}
const titres = (e) => Object.fromEntries(e.colonnesAvancement(() => false).map((c) => [c.cle, c.titre]));

describe('libellés de l\'avancement selon la présentation', () => {
  it('situation : déjà facturé et reste à facturer', () => {
    const t = titres(editeur('C'));
    expect(t.avt_precedent).toBe('Déjà facturé');
    expect(t.avt_pct_prec).toBe('% facturé');
    expect(t.avt_qte_prec).toBe('Qté facturée');
    expect(t.avt_pct_periode).toBe('% à facturer');
    expect(t.avt_pct).toBe('% cumul');
  });

  it('facture d\'avancement : libellés inchangés', () => {
    const t = titres(editeur('P'));
    expect(t.avt_precedent).toBe('Montant préc.');
    expect(t.avt_pct_periode).toBe('% période');
  });

  it('colonnes de ventilation (alias) d\'une situation', () => {
    const v = Object.fromEntries(editeur('C').colonnesVentilationAvancement(() => false).map((c) => [c.cle, c.titre]));
    expect(v.montant_prec).toBe('Déjà facturé');
    expect(v.pct_periode).toBe('% à facturer');
    expect(titreAvancement('montant_prec', false)).toBe('Montant préc.');
  });
});
