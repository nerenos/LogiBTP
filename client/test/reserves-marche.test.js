import { describe, it, expect } from 'vitest';
import { enRetard, htmlReserves, htmlReceptions } from '../src/app/structure/reserves.js';
import { ETAT_RESERVE } from '../src/app/codes.js';

const ouverte = { id: 1, marche_id: 4, marche: 'M-01', libelle: 'Joint <à> reprendre', recue_le: '2026-12-10', echeance: '2026-12-20', etat: ETAT_RESERVE.OUVERTE };
const terrain = { ...ouverte, id: 2, ent_id: 9, ordre: 'OP-7', echeance: null };
const levee = { ...ouverte, id: 3, etat: ETAT_RESERVE.LEVEE, levee_le: '2026-12-22', levee_par: 'marie' };

describe('réserves d\'un marché et de son chantier (B1226B-M55, M56)', () => {
  it('retard : ouverte et délai dépassé seulement', () => {
    expect(enRetard(ouverte, '2026-12-21')).toBe(true);
    expect(enRetard(ouverte, '2026-12-20')).toBe(false);
    expect(enRetard(terrain, '2026-12-21')).toBe(false);
    expect(enRetard(levee, '2026-12-31')).toBe(false);
  });
  it('ouvertes à lever, celle du terrain ne se supprime pas, levée sans bouton, texte échappé', () => {
    const html = htmlReserves([ouverte, terrain, levee], { jour: '2026-12-21' });
    expect([...html.matchAll(/data-lever="(\d+)"/g)].map((m) => m[1])).toEqual(['1', '2']);
    expect([...html.matchAll(/data-supprimer="(\d+)"/g)].map((m) => m[1])).toEqual(['1']);
    expect(html).toContain('Joint &lt;à&gt; reprendre');
    expect(html).toContain('OP-7');
    expect(html).not.toContain('M-01');
    expect(htmlReserves([ouverte], { avecMarche: true })).toContain('M-01');
  });
  it('réceptions : date, réserves levées ou non', () => {
    const m = { id: 4, code: 'M-01', libelle: 'Lot 3' };
    const textes = [{ ...m, reception: null }, { ...m, reception: '2026-12-10', reserves: false }, { ...m, reception: '2026-12-10', reserves: true }, { ...m, reception: '2026-12-10', reserves: true, levees_le: '2026-12-22' }]
      .map((x) => htmlReceptions([x]).replace(/<[^>]+>/g, ''));
    expect(new Set(textes).size).toBe(4);
    expect(textes[3]).toContain('22/12/2026');
  });
});
