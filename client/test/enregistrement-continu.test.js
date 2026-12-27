import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Magasin } from '@logibtp/socle/ui';

const { api } = await import('../src/app/api.js');
const { PageDocument } = await import('../src/app/pages/document.js');

const saisie = () => ({
  document: { ent_id: 7, ent_version: 1, ent_objet: 'Avant', ent_date_externe: null }, lignes: [{ lig_id: -2, lig_parent_id: null, lig_mtr_id: -5 }],
  metres: [{ mtr_id: -5, mtr_lig_id: -2 }], variables: [], ventilations: [],
});

/** Page réduite à l'enregistrement en ligne. */
function page() {
  const p = new PageDocument({ conteneur: null, app: {}, params: {}, requete: {} });
  const magasin = new Magasin(saisie(), { recalculer: () => ({}) });
  const metre = { ligId: -2, mtrId: -5, correspondre(l, m) { this.ligId = l(this.ligId); this.mtrId = m(this.mtrId); } };
  Object.assign(p, {
    app: { apiPerdue: false, utilisateur: () => 'essai', message: vi.fn(), publier: vi.fn() }, selection: -2, metre, pieceModifiable: true,
    $: () => ({ disabled: false }), rafraichir: vi.fn(), attente: null,
    editeur: { magasin, get saisie() { return magasin.saisie; }, resultat: { document: {}, lignes: [], metres: [], variables: [] }, entree: (s) => s, grille: { courant: -2, selection: [-2] } },
  });
  p.marque = magasin.pile.at(-1);
  return p;
}

const reponse = () => ({
  document: { document: { ent_id: 7, ent_version: 2, ent_objet: 'Objet', ent_date_externe: null }, lignes: [] }, ecarts: [],
  correspondance_lignes: { '-2': 12 }, correspondances: { metres: { '-5': 30 } },
});

beforeEach(() => vi.clearAllMocks());

describe('enregistrement d\'un document', () => {
  it('ligne courante et métré ouvert suivis avant le rendu (B1226B-M4)', async () => {
    const p = page();
    p.editeur.magasin.modifier((d) => { d.document.ent_objet = 'Objet'; });
    api.enregistrer = vi.fn(async () => reponse());
    const vus = [];
    p.editeur.magasin.abonner(() => vus.push([p.editeur.grille.courant, p.metre.ligId, p.metre.mtrId]));
    await p.enregistrer();
    expect(vus).toEqual([[12, 12, 30]]);
    expect(p.modifiee).toBe(false);
  });
  it('champ saisi pendant l\'envoi gardé, encore à enregistrer (B1226B-M14)', async () => {
    const p = page();
    p.editeur.magasin.modifier((d) => { d.document.ent_objet = 'Objet'; });
    api.enregistrer = vi.fn(async () => {
      p.editeur.magasin.modifier((d) => { d.document.ent_date_externe = '2026-12-20'; });
      return reponse();
    });
    await p.enregistrer();
    expect(p.editeur.saisie.document).toMatchObject({ ent_date_externe: '2026-12-20', ent_version: 2 });
    expect(p.modifiee).toBe(true);
  });
});
