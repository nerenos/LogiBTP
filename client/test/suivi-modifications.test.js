import { describe, it, expect } from 'vitest';
import { controlerComposition } from '../src/app/bibliotheque/bibliotheque.js';
import { SuiviModifications } from '../src/app/pages/suivi-modifications.js';
import { TYPES_FICHE } from '../src/app/fiches/definitions.js';

/** Élément factice : `closest` répond pour les sélecteurs donnés. */
const el = (reponses) => ({ closest: (s) => Object.entries(reponses).find(([cle]) => s.split(', ').includes(cle))?.[1] ?? null });
function page() {
  const ecoutes = {};
  const suivi = new SuiviModifications({ addEventListener: (type, f) => { ecoutes[type] = f; } }, '.section');
  return { suivi, emettre: (type, target) => ecoutes[type]({ target }) };
}

describe('suivi des modifications d\'une page de paramétrage', () => {
  it('champ modifié, section enregistrée, autre section encore modifiée', () => {
    const { suivi, emettre } = page();
    const [a, b] = [{}, {}];
    expect(suivi.modifiee).toBe(false);
    emettre('input', el({ '.section': a }));
    emettre('change', el({ '.section': b }));
    emettre('click', el({ '.section': a, button: {} }));
    suivi.enregistree();
    expect(suivi.modifiee).toBe(true);
    emettre('click', el({ '.section': b, button: {} }));
    suivi.enregistree();
    expect(suivi.modifiee).toBe(false);
  });

  it('ligne ajoutée comptée, choix d\'affichage ignoré', () => {
    const { suivi, emettre } = page();
    emettre('change', el({ '.section': {}, '[data-hors-saisie]': {} }));
    expect(suivi.modifiee).toBe(false);
    emettre('click', el({ '.section': {}, button: {}, '[data-ajouter]': {} }));
    expect(suivi.modifiee).toBe(true);
  });
});

describe('composition d\'un ouvrage', () => {
  const ouvrage = { lig_id: 1, lig_parent_id: null, lig_tyl_id: 2, lig_libelle_html: 'Mur' };
  it('composantes au niveau de l\'ouvrage, ouvrage vide, ligne vierge', () => {
    expect(controlerComposition({ lignes: [ouvrage, { lig_id: 2, lig_parent_id: null, lig_tyl_id: 3, lig_code: 'BET' }] })).toEqual({ horsOuvrage: 1, vide: true });
    expect(controlerComposition({ lignes: [ouvrage, { lig_id: 2, lig_parent_id: 1, lig_tyl_id: 3, lig_code: 'BET' }, { lig_id: 3, lig_parent_id: null, lig_tyl_id: 3 }] })).toEqual({ horsOuvrage: 0, vide: false });
    expect(controlerComposition(null)).toEqual({ horsOuvrage: 0, vide: false });
  });
});

describe('définitions des fiches', () => {
  it('aucune clé du dictionnaire à la place d\'un texte', () => {
    expect(JSON.stringify(TYPES_FICHE)).not.toMatch(/"(?:libelle|titre|aide)":"[a-z_]+(?:\.[A-Za-z_]+)+"/);
  });
});
