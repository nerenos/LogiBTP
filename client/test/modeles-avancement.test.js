import { describe, it, expect, beforeAll } from 'vitest';
import { editer } from '@logibtp/edition';
import { CHARTES_EDITION, MODELES_EDITION } from '../src/app/editions/modeles.js';
import { polices } from '../../modules/edition/js/test/aide.js';

// Situation imprimée (campagne T1231a : B1, M6, M16) : montants des titres, sections et sous-totaux sous leur colonne,
// reste exigible et retenue due des pièces précédentes, précédent et période annoncés HT.
let p;
beforeAll(async () => { p = await polices(); });

const blocs = Object.fromEntries(MODELES_EDITION.filter((m) => m.genre === 'BLOC').map((m) => [m.code, m.contenu]));
const rapports = Object.fromEntries(MODELES_EDITION.filter((m) => m.types?.includes('SOUS_RAPPORT')).map((m) => [m.code, m.contenu]));
const situation = MODELES_EDITION.find((m) => m.code === 'SITUATION').contenu;

const avt = (marche, cumul, precedent, periode) => ({
  avt_montant_marche: marche, avt_montant_cumul: cumul, avt_montant_precedent: precedent, avt_montant_periode: periode,
});
const total = (type, libelle, montant, m) => ({ type, niveau: 0, libelle_html: libelle, libelle_style_html: libelle, compte_total: false, montant, ...m });
const donnees = () => ({
  document: {
    type: { code: 'V_SITUATION', libelle: 'Situation' }, numero: 'S2', date: '2026-12-31', verrouille: true, statut: { code: 'VALIDE' },
    avancement: { presentation: 'C', rang: 2 }, situation: { precedent: '3000.20', periode: '2498.50' },
  },
  societe: { raison_sociale: 'Société' }, client: { nom: 'Client' }, textes: {}, tva: [], imputations: [], encaissements: [], echeances: [],
  lignes: [
    total('SECTION', 'Lot peinture', '5496.70', avt('9000', '5496.70', '2998.20', '2498.50')),
    total('TITRE', 'Murs', '4496.70', avt('8000', '4496.70', '2998.20', '1498.50')),
    total('SOUS_TOTAL', 'Sous-total', '1111.10', avt('2222.20', '1111.10', '333.30', '777.80')),
  ],
  pied: [], totaux: { ht: '5496.70', ttc: '6596.04', net: '6596.04' },
  sources: { avancements_precedents: [{ type: 'Facture d’avancement', numero: 'FF2026-00023', date: '2026-11-30', facture: true, montant_ht: '2998.20', montant_ttc: '3597.84', reste: '0', retenue: '179.89' }] },
});

/** Textes dessinés, avec leur abscisse. */
const textes = (options = {}) => {
  const r = editer(situation, donnees(), { polices: p, charte: CHARTES_EDITION[0].contenu, blocs, rapports, ressources: {}, aujourdhui: '2026-12-31', ...options });
  const res = [];
  JSON.stringify(r.pages, (k, v) => { if (typeof v?.texte === 'string') res.push({ texte: v.texte.replace(/[\u202f\u00a0]/g, ' '), x: v.x, y: v.y }); return v; });
  return res;
};

describe('Édition de la situation : présentation Avancement', () => {
  it('section, titre et sous-total : un montant par colonne, période en dernière colonne', () => {
    const t = textes({ presentation: 'AVANCEMENT' });
    // Bords des colonnes, lus sur les titres : marché, cumul, précédent, période.
    const titre = (x) => t.find((y) => y.texte === x).x;
    const bornes = [titre('Marché HT') - 1, titre('Cumul HT') - 4, titre('Précédent') - 4, titre('Période HT') - 4, 210];
    for (const [libelle, valeurs] of [
      ['Lot peinture', ['9 000,00', '5 496,70', '2 998,20', '2 498,50']],
      ['Murs', ['8 000,00', '4 496,70', '2 998,20', '1 498,50']],
      ['Sous-total', ['2 222,20', '1 111,10', '333,30', '777,80']],
    ]) {
      const y = t.find((x) => x.texte === libelle).y;
      const rangee = t.filter((x) => Math.abs(x.y - y) < 1.5 && x.x > bornes[0]).sort((a, b) => a.x - b.x);
      expect(rangee.map((x) => x.texte), libelle).toEqual(valeurs);
      rangee.forEach((x, i) => { expect(x.x, valeurs[i]).toBeGreaterThan(bornes[i]); expect(x.x, valeurs[i]).toBeLessThan(bornes[i + 1]); });
    }
  });

  it('présentation « Montants de la période » : une seule colonne, le montant de la ligne', () => {
    const t = textes({ presentation: 'SANS_COMPOSANTES' }).map((x) => x.texte);
    expect(t).toEqual(expect.arrayContaining(['5 496,70', '4 496,70', '1 111,10']));
    for (const absent of ['9 000,00', '777,80']) expect(t).not.toContain(absent);
  });

  it('précédent et période annoncés HT ; reste exigible et retenue due des pièces précédentes', () => {
    const t = textes({ presentation: 'AVANCEMENT' });
    for (const x of ['Précédent HT', 'Montant de la période HT', 'Reste exigible', 'Retenue due']) expect(t.map((y) => y.texte).join(' '), x).toContain(x);
    // Retenue due (rangée et total) et date entière sur une ligne.
    expect(t.filter((x) => x.texte === '179,89')).toHaveLength(2);
    expect(t.map((y) => y.texte)).toEqual(expect.arrayContaining(['30/11/2026', 'FF2026-00023']));
  });
});
