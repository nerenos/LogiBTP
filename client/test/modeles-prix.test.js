import { describe, it, expect, beforeAll } from 'vitest';
import { editer } from '@logibtp/edition';
import { CHARTES_EDITION, MODELES_EDITION } from '../src/app/editions/modeles.js';
import { polices } from '../../modules/edition/js/test/aide.js';

// Pièces imprimées de vente (campagne B1226B) : prix unitaire (N10), quantité non coupée (N11), composantes sans prix
// (N12), quantitatif sans totaux (M28), reçu d'acompte (M53).
let p;
beforeAll(async () => { p = await polices(); });

const blocs = Object.fromEntries(MODELES_EDITION.filter((m) => m.genre === 'BLOC').map((m) => [m.code, m.contenu]));
const facture = MODELES_EDITION.find((m) => m.code === 'FACTURE').contenu;
const ligne = (x) => ({ type: 'ELEMENT', niveau: 0, compte_total: true, libelle_html: x.libelle, libelle_style_html: x.libelle, unite: 'm²', ...x });
const donnees = () => ({
  document: { type: { code: 'V_FACTURE', libelle: 'Facture' }, numero: 'F1', date: '2026-12-27', verrouille: true, statut: { code: 'VALIDE' }, condition: { libelle: '30 jours' }, },
  societe: { raison_sociale: 'Société' }, client: { nom: 'Client' }, textes: {}, tva: [], imputations: [], encaissements: [],
  lignes: [
    ligne({ libelle: 'Peinture', qte: '160', pu: '3.5022', montant: '560.35' }),
    ligne({ libelle: 'Cloison', type: 'OUVRAGE', qte: '1250', pu: '29.47', montant: '36837.5' }),
    ligne({ libelle: 'Plaque', composante: true, compte_total: false, niveau: 1, qte: '1312.5', pu: '28.3', montant: '28.3' }),
  ],
  pied: [{ cle: 'TOTAL_HT', genre: 'total', libelle: 'Total HT', montant: '37397.85' }, { cle: 'NET', genre: 'total', libelle: 'Net à payer', montant: '37397.85' }],
  totaux: { ht: '37397.85', ttc: '37397.85', net: '37397.85' }, echeances: [{ rang: 1, date: '2027-01-26', montant: '37397.85', nature: 'NORMALE' }],
});
const textes = (d, options = {}) => {
  const r = editer(facture, d, { polices: p, charte: CHARTES_EDITION[0].contenu, blocs, rapports: {}, ressources: {}, aujourdhui: '2026-12-27', ...options });
  const res = [];
  JSON.stringify(r.pages, (k, v) => { if (k === 'texte' && typeof v === 'string') res.push(v.replace(/[\u202f\u00a0]/g, ' ')); return v; });
  return { liste: res, tout: res.join(' ').replace(/\s+/g, ' ') };
};

describe('Édition des pièces de vente', () => {
  it('prix unitaire à deux décimales, davantage si le modèle le demande', () => {
    expect(textes(donnees()).liste).toContain('3,50');
    expect(textes(donnees(), { parametres: { decimales_pu: 4 } }).liste).toEqual(expect.arrayContaining(['3,5022', '29,47']));
  });

  it('acompte prévu du devis : pourcentage et montant HT, rien sans acompte ni sur une édition sans prix (B1226B, Q5)', () => {
    const d = donnees();
    expect(textes(d).tout).not.toContain('Acompte à la commande');
    d.document.acompte_prevu = { pourcentage: '30.000000', montant: '11219.36' };
    expect(textes(d).tout).toContain('Acompte à la commande : 30,00 %, soit 11 219,36 € HT');
    expect(textes(d, { parametres: { prix: false } }).tout).not.toContain('Acompte à la commande');
    d.document.acompte_prevu = { pourcentage: null, montant: '500' };
    expect(textes(d).tout).toContain('Acompte à la commande : 500,00 € HT');
  });

  it('quantité en un seul morceau, composante sans prix', () => {
    const t = textes(donnees(), { presentation: 'DETAILLEE' });
    expect(t.liste).toEqual(expect.arrayContaining(['1 250,00', '1 312,50']));
    expect(t.liste).not.toContain('28,30');
  });

  it('quantitatif : ni prix, ni total, ni échéancier', () => {
    const t = textes(donnees(), { presentation: 'SANS_PRIX' });
    expect(t.liste).toContain('1 250,00');
    for (const x of ['37 397,85', 'Net à payer', 'Échéancier', 'Conditions de paiement']) expect(t.tout).not.toContain(x);
  });

  it("reçu d'acompte : encaissement à sa date, ni net à payer ni échéancier", () => {
    const base = donnees();
    base.document.type = { code: 'V_RECU_ACOMPTE', libelle: "Reçu d'acompte" };
    const paye = textes({ ...base, encaissements: [{ date: '2026-12-20', montant: '37397.85' }] }).tout;
    expect(paye).toContain('Reçu la somme de 37 397,85 € le 20/12/2026.');
    expect(paye).toContain('Montant reçu');
    for (const x of ['Net à payer', 'Échéancier']) expect(paye).not.toContain(x);
    expect(textes(base).tout).toContain('non enregistré à ce jour');
  });
});
