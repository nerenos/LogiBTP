// Filtre de rattachement saisi dans une liste de documents (T1225a, N15) : même critère que l'adresse (chantiers des lignes).
import { describe, it, expect, vi } from 'vitest';

let choisir = null;
vi.mock('../src/app/structure/selection.js', () => ({ champRattachement: (o) => { choisir = o.choisir; return {}; } }));
const { FiltreRattachement } = await import('../src/app/structure/filtre-rattachement.js');

describe('filtre chantier saisi dans une liste de documents', () => {
  it('saisie : colonne chantiers (comme l\'adresse), chantier d\'entête retiré', () => {
    globalThis.document = { createElement: () => ({ addEventListener() {} }) };
    const filtres = {};
    const liste = { definirFiltreExterne: (c, v) => { filtres[c] = v; }, recharger: () => {} };
    const conteneur = { classList: { add() {} }, replaceChildren() {}, querySelectorAll: () => [], querySelector: () => null, append() {} };
    const f = new FiltreRattachement(conteneur, { liste, refs: { chantiers: [{ id: 5, code: 'CH-2026-002' }] } });
    const adresse = f.filtresPour('documents', []);
    expect(adresse.chantiers).toBeNull();
    f.rendre();
    choisir(5);
    expect(filtres.chantiers).toEqual(['5']);
    expect(filtres.chantier_id).toBeNull();
    expect(f.filtresPour('documents', [], { chantier: 'CH-2026-002' }).chantiers).toEqual(filtres.chantiers);
    delete globalThis.document;
  });
});
