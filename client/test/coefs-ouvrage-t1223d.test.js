import { describe, it, expect } from 'vitest';
import { CFG_LIGNES as C, placer, desindenter } from '@logibtp/socle/ui';
import { ReglesBtp } from '../src/app/editeur-btp.js';
import { contenuOuvrage } from '../src/app/bibliotheque/appel.js';
import { bibliothequeDemo } from './bibliotheque-demo.js';

const taux = [{ ttv_id: 1, ttv_code: 'T20', ttv_defaut: true }];
const regles = () => { const r = new ReglesBtp(); r.tvaAutoliquee = () => null; return r; };
const coefs = (l) => [l.lig_coef_fg, l.lig_coef_benef, l.lig_coef_remise];

describe('Ouvrage inséré dans un ouvrage puis remonté (T1223d, S7-3)', () => {
  it('reprend ses coefficients, son contenu aussi ; rien ne reste de la mémoire', async () => {
    const e = await bibliothequeDemo().appelCode('DAL15', 'GEN');
    const contenu = contenuOuvrage({ ...e, coef_fg: '1.1', coef_benef: '1.2', coef_remise: '1' }, 'GEN');
    const parent = { lig_id: 900, lig_parent_id: null, lig_ordre: 1, lig_tyl_id: 2, lig_coef_fg: 1, lig_coef_benef: 1.3, lig_coef_remise: 1, lig_tva_id: 1 };
    const d = { document: { ent_id: 1 }, lignes: [parent, ...contenu.lignes] };
    const racine = d.lignes.find((l) => l.lig_id === contenu.racines[0]);
    const avant = d.lignes.map((l) => [l.lig_id, coefs(l), JSON.stringify(l.lig_proprietes ?? {})]);
    const r = regles();

    placer(C, d.lignes, [racine], 900, 'enfant');
    r.appliquerContexte(d, racine.lig_id, taux);
    expect(coefs(racine)).toEqual([1, 1.3, 1]);
    // Déplacé dans l'ouvrage : la première mémoire reste.
    r.appliquerContexte(d, racine.lig_id, taux);

    expect(desindenter(C, d.lignes, racine.lig_id)).toBeTruthy();
    r.appliquerContexte(d, racine.lig_id, taux);
    expect(racine.lig_parent_id).toBeNull();
    expect(avant.map(([id]) => { const l = d.lignes.find((x) => x.lig_id === id); return [id, coefs(l), JSON.stringify(l.lig_proprietes ?? {})]; })
      .map(([id, c, p]) => [id, c.map((x) => x ?? 1), p])).toEqual(avant.map(([id, c, p]) => [id, c.map((x) => x ?? 1), p]));
  });

  it('ligne sans élément de bibliothèque : garde les coefficients de l’ouvrage, comme avant', () => {
    const d = { document: { ent_id: 1 }, lignes: [
      { lig_id: 1, lig_parent_id: null, lig_ordre: 1, lig_tyl_id: 2, lig_coef_fg: 1.1, lig_coef_benef: 1.2, lig_coef_remise: 1 },
      { lig_id: 2, lig_parent_id: 1, lig_ordre: 1, lig_tyl_id: 3, lig_coef_fg: 1, lig_coef_benef: 1, lig_coef_remise: 1 }] };
    const r = regles();
    r.appliquerContexte(d, 2, taux);
    desindenter(C, d.lignes, 2);
    r.appliquerContexte(d, 2, taux);
    expect(coefs(d.lignes[1])).toEqual([1.1, 1.2, 1]);
    expect(d.lignes[1].lig_proprietes).toBeUndefined();
  });
});
