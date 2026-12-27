import { describe, it, expect } from 'vitest';
import { acomptePrevuSaisi, montantAcomptePrevu, SAISIE_ACOMPTE } from '../src/app/documents/acompte-prevu.js';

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
