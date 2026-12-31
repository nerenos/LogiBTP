import { describe, it, expect, vi } from 'vitest';
import { lignesCorrigees } from '../src/app/stock/magasin.js';
import { FicheStructure } from '../src/app/fiches/fiche-structure.js';
import { PagePlanning } from '../src/app/pages/planning.js';
import { Application } from '../src/app/application.js';
import { FiltreRattachement } from '../src/app/structure/filtre-rattachement.js';
import { SOURCES_LISTE, VUES_LISTE } from '../src/app/vues-liste.js';
import { api } from '../src/app/api.js';

// Campagne T1231a, lot 5 : correction d'une sortie (M4), lien Rentabilité selon la portée (M11), liste « Consommé » (M12),
// planning d'un chantier (M13).
describe('M4 : quantités d’une sortie à corriger', () => {
  const lignes = [{ ele: 1, quantite: 10 }, { ele: 2, quantite: 3 }];
  const saisies = (a, b) => new Map([[1, a], [2, b]]);
  it('envoie toutes les lignes, zéro compris', () => {
    expect(lignesCorrigees(lignes, saisies('8', '0'))).toEqual([{ ele: 1, quantite: '8' }, { ele: 2, quantite: '0' }]);
  });
  it('rien de changé, saisie négative ou illisible', () => {
    expect(lignesCorrigees(lignes, saisies('10', '3'))).toEqual([]);
    expect(lignesCorrigees(lignes, saisies('-1', '3'))).toBeNull();
    expect(lignesCorrigees(lignes, saisies('', '3'))).toBeNull();
  });
});

describe('M11 : lien Rentabilité de la fiche chantier', () => {
  const fiche = () => Object.assign(Object.create(FicheStructure.prototype), {
    id: 12, type: 'chantier', moduleActif: () => true, acces: () => true, rendre: vi.fn(),
  });
  it('montré seulement après un « oui » du serveur, demandé une fois', async () => {
    const acces = vi.spyOn(api.rentabilite, 'acces').mockResolvedValue({ visible: true });
    const f = fiche();
    expect(f.rentabiliteVisible()).toBe(false);
    await vi.waitFor(() => expect(f.rendre).toHaveBeenCalled());
    expect(f.rentabiliteVisible()).toBe(true);
    expect(acces).toHaveBeenCalledTimes(1);
    acces.mockRestore();
  });
  it('hors portée : reste masqué ; sans le droit : rien n’est demandé', async () => {
    const acces = vi.spyOn(api.rentabilite, 'acces').mockResolvedValue({ visible: false });
    const f = fiche();
    f.rentabiliteVisible();
    await Promise.resolve();
    expect(f.rentabiliteVisible()).toBe(false);
    acces.mockClear();
    expect(Object.assign(fiche(), { acces: () => false }).rentabiliteVisible()).toBe(false);
    expect(acces).not.toHaveBeenCalled();
    acces.mockRestore();
  });
});

describe('M12 : liste « Consommé »', () => {
  const colonnes = SOURCES_LISTE.consommation.colonnes.map((c) => c[0]);
  const vue = VUES_LISTE.find((v) => v.definition.theme === 'consommation').definition;
  it('montant additionné, filtre sur le chantier de l’adresse', () => {
    expect(vue.colonnes.find((c) => c.code === 'montant').total).toBe('somme');
    const filtre = new FiltreRattachement({ classList: { add() {} } }, { liste: null, refs: { chantiers: [{ id: 4, code: 'CH-1' }] } });
    expect(filtre.filtresPour('consommation', colonnes, { chantier: 'CH-1' }).chantier_id).toEqual(['4']);
  });
  it('une ligne ouvre sa pièce, pas le document du même identifiant', () => {
    const url = (e) => Application.prototype.urlElement(e);
    expect(url({ id: 9001, type: 'A_RETOUR', ligne: { piece_id: 57 } })).toBe('/document/57');
    expect(url({ id: 57, type: 'A_RETOUR' })).toBe('/document/57');
  });
});

describe('M13 : planning d’un chantier', () => {
  const url = (chantier) => PagePlanning.prototype.urlCourante.call({ vue: 'CH', du: null, consultation: false, panneauSeul: false, chantier });
  it('l’adresse garde le chantier tant que le filtre n’est pas retiré', () => {
    expect(url(5)).toBe('/planning?vue=CH&chantier=5');
    expect(url(null)).toBe('/planning?vue=CH');
  });
});
