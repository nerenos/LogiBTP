import { describe, it, expect } from 'vitest';
import { acomptePrevuSaisi, montantAcomptePrevu, acompteAReprendre, SAISIE_ACOMPTE } from '../src/app/documents/acompte-prevu.js';

const { POURCENTAGE, MONTANT } = SAISIE_ACOMPTE;
const vide = { ent_acompte_saisie: null, ent_acompte_valeur: null };

// Mêmes cas que AcomptePrevuTests.cs.
describe('acompte prévu du devis et de la commande (B1226B, Q5)', () => {
  it('montant HT : % du total, arrondi demi vers l’infini, ou montant saisi', () => {
    const montant = (s, v, t) => montantAcomptePrevu({ ent_acompte_saisie: s, ent_acompte_valeur: v, ent_total_ht: t });
    expect(montant(POURCENTAGE, '30', '10000')).toBe('3000');
    expect(montant(POURCENTAGE, '12.5', '100.20')).toBe('12.53');
    expect(montant(MONTANT, '500', '100')).toBe('500');
    expect(montant(POURCENTAGE, '30', null)).toBe('0');
    expect(montant(null, null, '100')).toBeNull();
  });
  it('saisie : vide ou nulle efface, hors bornes refusée', () => {
    expect(acomptePrevuSaisi(POURCENTAGE, '30')).toEqual({ ent_acompte_saisie: 'P', ent_acompte_valeur: '30' });
    expect(acomptePrevuSaisi(POURCENTAGE, '')).toEqual(vide);
    expect(acomptePrevuSaisi(MONTANT, '0')).toEqual(vide);
    expect(acomptePrevuSaisi(POURCENTAGE, '100.01')).toBeNull();
    expect(acomptePrevuSaisi(MONTANT, '-1')).toBeNull();
    expect(acomptePrevuSaisi(MONTANT, '150000')).toEqual({ ent_acompte_saisie: 'M', ent_acompte_valeur: '150000' });
  });
});

describe('acompte repris de la condition de règlement', () => {
  const c30 = { acompte: 30, lignes: [] };
  const commande = { lignes: [{ pct: 40, base: 'COMMANDE' }, { pct: 60, base: 'NET' }] };
  const p = (v) => ({ ent_acompte_saisie: 'P', ent_acompte_valeur: v });
  it('posé sur un devis sans acompte, à défaut le total à la commande', () => {
    expect(acompteAReprendre(vide, c30)).toEqual(p('30'));
    expect(acompteAReprendre(vide, commande)).toEqual(p('40'));
    expect(acompteAReprendre(vide, { lignes: [] })).toBeNull();
    expect(acompteAReprendre(vide, null)).toBeNull();
  });
  it('suit la condition tant qu\'il n\'a pas été changé à la main', () => {
    expect(acompteAReprendre(p('30.000000'), commande, c30)).toEqual(p('40'));
    expect(acompteAReprendre(p('30'), { lignes: [] }, c30)).toEqual(vide);
    expect(acompteAReprendre(p('25'), commande, c30)).toBeNull();
    expect(acompteAReprendre({ ent_acompte_saisie: 'M', ent_acompte_valeur: '30' }, commande, c30)).toBeNull();
    expect(acompteAReprendre(p('30'), c30, c30)).toBeNull();
  });
});
