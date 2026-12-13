import { describe, it, expect } from 'vitest';
import { EditeurDocument } from '../ui/editeur-document.js';

// « Réimposer la mise en forme » (décision du 13/12/2026) : retire la mise en forme saisie dans le libellé ET le style
// propre de la ligne (lig_style), en une seule étape d'annulation ; lignes hors cible inchangées.
function editeur(lignes) {
  const e = Object.create(EditeurDocument.prototype);
  const saisie = { lignes };
  const etapes = [];
  Object.defineProperty(e, 'saisie', { get: () => saisie });
  Object.defineProperty(e, 'fige', { get: () => false });
  e.estLigneCalculee = () => false;
  e.magasin = { lectureSeule: false, modifier: (f, libelle) => { f(saisie); etapes.push(libelle); } };
  return { e, etapes };
}

describe('reimposerMiseEnForme', () => {
  it('retire la mise en forme du libellé et le style propre de la ligne', () => {
    const lignes = [
      { lig_id: 1, lig_libelle_html: '<b>Gros œuvre</b>', lig_style: { couleur: '--document-style-rouge', gras: true } },
      { lig_id: 2, lig_libelle_html: 'Texte simple', lig_style: { italique: true } },
      { lig_id: 3, lig_libelle_html: 'Sans style', lig_style: null },
    ];
    const { e, etapes } = editeur(lignes);
    expect(e.reimposerMiseEnForme()).toBe(2);
    expect(lignes[0].lig_libelle_html).toBe('Gros œuvre');
    expect(lignes[0].lig_style).toBeNull();
    expect(lignes[1].lig_style).toBeNull();
    expect(etapes).toHaveLength(1);
  });

  it('ne touche que les lignes sélectionnées', () => {
    const lignes = [
      { lig_id: 1, lig_libelle_html: 'A', lig_style: { gras: true } },
      { lig_id: 2, lig_libelle_html: 'B', lig_style: { gras: true } },
    ];
    const { e } = editeur(lignes);
    expect(e.reimposerMiseEnForme([2])).toBe(1);
    expect(lignes[0].lig_style).toEqual({ gras: true });
    expect(lignes[1].lig_style).toBeNull();
  });
});
