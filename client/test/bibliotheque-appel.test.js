import { describe, it, expect } from 'vitest';
import { valeursArticle, contenuOuvrage, prixArticle, precisionPv, unitesArticle, conversionUnite, uniteSens, AppelBibliotheque } from '../src/app/bibliotheque/appel.js';
import { calculerOuvrage } from '../src/app/bibliotheque/bibliotheque.js';
import { bibliothequeDemo } from './bibliotheque-demo.js';
import { calculerDocument } from '../src/calcul/index.js';
import { compositionDepuisContenu, valeursDepuisLigne } from '../src/app/bibliotheque/envoi.js';

// Appel de la bibliothèque dans les documents : valeurs d'une ligne d'article, contenu d'un ouvrage, codes d'appel.
describe('appel de la bibliothèque', () => {
  const biblio = bibliothequeDemo();

  // Coefficients non imposés : ceux de la nature ou globaux en vigueur à la date du jour.
  it('article : unité de vente, PA converti, code sans préfixe dans la bibliothèque du document', async () => {
    const e = await biblio.appelCode('HA10', 'GEN');
    const v = valeursArticle(e, 'GEN');
    const c = biblio.coefficients({ nat_id: 2 });
    expect(v).toMatchObject({ lig_code: 'HA10', lig_art_id: 1, lig_unt_code: 'kg', lig_pa: 1.15, lig_coef_fg: Number(c.coef_fg), lig_coef_benef: Number(c.coef_benef), lig_nat_id: 2 });
    expect(v.lig_proprietes.element).toMatchObject({ id: 1, bib: 'GEN', code: 'HA10', unite: 'kg' });
    // Depuis une autre bibliothèque : préfixe BIB:CODE.
    expect(valeursArticle(e, 'FAB').lig_code).toBe('GEN:HA10');
  });

  it('BIB:CODE, bibliothèque par défaut, code inconnu', async () => {
    expect((await biblio.appelCode('fab:BA13')).code).toBe('BA13');
    expect((await biblio.appelCode('MOMAC')).bib_code).toBe('GEN');
    await expect(biblio.appelCode('BA13', 'GEN')).rejects.toMatchObject({ code: 'INTROUVABLE' });
  });

  it('PV fixe et remise repris dans l\'unité de la ligne', () => {
    const p = prixArticle({ unite_stock: 'u', unite_vente: 'pal', unites: [{ unite: 'pal', formule: '60' }], donnees: {}, pa: '1.5', coef_fg: '1', coef_benef: '1', pv: '2', pv_fixe: true, coef_remise: '0.9' });
    expect(p).toMatchObject({ lig_unt_code: 'pal', lig_pa: 90, lig_pv: 120, lig_pv_fixe: true, lig_coef_remise: 0.9 });
  });

  // T1223d, S7-8 : 250 vis à 0,0648 valent 16,20, pas 15,00.
  it('précision du PV : décimales utiles du prix de la bibliothèque, de 2 à 4', () => {
    expect([null, '12.50', '12.505', '0.0648', '0.0661', '53.19072', '15.00001'].map(precisionPv)).toEqual([2, 2, 3, 4, 4, 4, 2]);
    const vis = { unite_stock: 'u', unites: [], donnees: {}, pa: '0.05', coef_fg: '1.08', coef_benef: '1.2', pv: '0.0648', coef_remise: '1' };
    expect(prixArticle(vis).lig_precision_pv).toBe(4);
    expect(prixArticle({ ...vis, pv: '12.50' }).lig_precision_pv).toBe(2);
    // Achat : le prix de la ligne est le PA.
    expect(prixArticle({ ...vis, pa: '0.045' }, 'A').lig_precision_pv).toBe(3);
  });

  it('ouvrage : racine appelée, composantes et métrés copiés', async () => {
    const e = await biblio.appelCode('DAL15');
    const c = contenuOuvrage(e, 'FAB', { quantite: 12 });
    const racine = c.lignes.find((l) => l.lig_id === c.racines[0]);
    expect(racine).toMatchObject({ lig_code: 'GEN:DAL15', lig_art_id: 7, lig_qte: 12, lig_unt_code: 'm2', lig_coef_fg: Number(biblio.coefficients({ nat_id: 5 }).coef_fg) });
    expect(c.lignes.filter((l) => l.lig_parent_id === racine.lig_id)).toHaveLength(3);
    expect(c.metres).toHaveLength(1);
    expect(c.metres[0].mtr_script).toContain('Renvoyer');
    expect(racine.lig_pv_fixe).toBe(false);
  });

  // T1223d, S7-2 : le prix de l'ouvrage inséré est celui de la bibliothèque, quel que soit le mode du document.
  it('ouvrage : mode de calcul de la composition posé sur la ligne (vente), prix de la bibliothèque gardé', async () => {
    const e = await biblio.appelCode('DAL15');
    const racineDe = (c) => c.lignes.find((l) => l.lig_parent_id === null);
    const c = contenuOuvrage(e, 'GEN', { famille: 'V' });
    expect(racineDe(c).lig_mode_calcul_ouvrage).toBe('D');
    expect(racineDe(contenuOuvrage({ ...e, composition: { ...e.composition, mode: 'B' } }, 'GEN')).lig_mode_calcul_ouvrage).toBeNull();
    expect(racineDe(contenuOuvrage(e, 'GEN', { famille: 'A' })).lig_mode_calcul_ouvrage).toBeUndefined();
    const prix = (mode) => calculerDocument({ document: { ent_id: 1, ent_mode_calcul_ouvrage: mode, ent_precision_montant: 2 }, lignes: c.lignes, metres: c.metres, variables: c.variables, taux_tva: [] })
      .lignes.find((l) => l.lig_parent_id === null).lig_pv;
    const attendu = Number(calculerOuvrage(e.composition, e).pv);
    expect([Number(prix('V')), Number(prix('D'))]).toEqual([attendu, attendu]);
    // Renvoi en bibliothèque : le mode est celui de la composition, pas répété sur sa ligne racine.
    expect(racineDe(compositionDepuisContenu({ ...c, metres: [], variables: [] }, 'D')).lig_mode_calcul_ouvrage).toBeNull();
  });

  it("ouvrage à PV fixe : prix imposé, coefficient de bénéfice déduit, repris à l'appel et à l'envoi", async () => {
    const e = await biblio.appelCode('DAL15');
    const libre = calculerOuvrage(e.composition, e);
    const fixe = calculerOuvrage(e.composition, { ...e, pv_fixe: true, pv: '99.5', coef_remise: '0.9' });
    expect([fixe.pa, fixe.pr, fixe.pv, fixe.pv_net]).toEqual([libre.pa, libre.pr, '99.5', '89.55']);
    expect(Number(fixe.coef_benef)).toBeCloseTo(99.5 / Number(libre.pr), 5);
    expect(libre.coef_benef).toBeUndefined();
    const racine = contenuOuvrage({ ...e, pv_fixe: true, pv: '99.5' }, 'GEN').lignes.find((l) => l.lig_parent_id === null);
    expect(racine).toMatchObject({ lig_pv_fixe: true, lig_pv: 99.5 });
    expect(valeursDepuisLigne({ lig_tyl_id: 2, lig_libelle_html: 'Dalle', lig_pv_fixe: true, lig_pv: 99.5, lig_coef_fg: 1.1, lig_coef_benef: 1.2 }, 'OUVRAGE', { pvFixeOuvrages: true }))
      .toMatchObject({ pv_fixe: true, pv: '99.5', coef_fg_impose: true });
    // Sans l'option de la société (défaut) : prix de la composition, PV fixe à non à la création, inchangé à la mise à jour.
    const sans = { lig_tyl_id: 2, lig_libelle_html: 'Dalle', lig_pv_fixe: true, lig_pv: 99.5 };
    expect(valeursDepuisLigne(sans, 'OUVRAGE', { creation: true })).toMatchObject({ pv_fixe: false, coef_fg_impose: false });
    expect(valeursDepuisLigne(sans, 'OUVRAGE')).not.toHaveProperty('pv_fixe');
    expect(valeursDepuisLigne(sans, 'OUVRAGE')).not.toHaveProperty('pv');
    expect(valeursDepuisLigne({ lig_tyl_id: 1, lig_libelle_html: 'Lot', lig_pv_fixe: true, lig_pv: 10 }, 'ENSEMBLE').pv_fixe).toBe(false);
  });
});

// Unités de l'article proposées en premier (D2) et prix converti au changement d'unité (D3).
describe("unités de l'article", () => {
  const e = { type: 'ARTICLE', unite_stock: 'm2', unite_vente: 'u', unites: [{ unite: 'u', formule: '2.5' }, { unite: 'pal', formule: '50' }], donnees: {} };
  it('vente, stock puis unités déclarées, sans doublon', () => {
    expect(unitesArticle(e).map((u) => [u.unite, u.role, u.ratio?.toString()])).toEqual([['u', 'VENTE', '2.5'], ['m2', 'STOCK', '1'], ['pal', 'AUTRE', '50']]);
    expect(unitesArticle({ ...e, type: 'OUVRAGE' })).toEqual([]);
  });
  it('conversion : prix multipliés, quantité divisée, PV seulement s’il est fixe', () => {
    const c = conversionUnite(e, { lig_pa: 12, lig_pv: 20, lig_pv_fixe: false, lig_qte: 10 }, 'm2', 'u');
    expect([c.facteur.toString(), c.pa, c.pv, c.qte, c.ratio]).toEqual(['2.5', 30, null, 4, '2.5']);
    expect(conversionUnite(e, { lig_pa: 30, lig_pv: 50, lig_pv_fixe: true, lig_qte: 4 }, 'u', 'm2')).toMatchObject({ pa: 12, pv: 20, qte: 10 });
    expect(conversionUnite(e, { lig_pa: 1 }, 'm2', 'kg')).toBeNull();
    expect(conversionUnite(e, { lig_pa: 1 }, 'm2', 'm2')).toBeNull();
  });
});

// Unité et prix selon le sens de la pièce (campagne T1223a, lot 10, Q17).
describe('unité et prix selon la famille de la pièce', () => {
  // Pavé : stocké à l'unité, vendu au m2 (4 u), acheté à la palette (60 u) ; plaque BA13 achetée à la plaque.
  const parp20 = {
    type: 'ARTICLE', unite_stock: 'u', unite_vente: 'm2', unite_achat: 'pal', donnees: {},
    unites: [{ unite: 'm2', formule: '4' }, { unite: 'pal', formule: '60' }], pa: '1.5', coef_fg: '1.2', coef_benef: '1.25', coef_remise: '0.9', pv: '9', pv_fixe: true,
  };
  const ba13 = { type: 'ARTICLE', unite_stock: 'm2', unite_vente: 'm2', unite_achat: 'pl', donnees: {}, unites: [{ unite: 'pl', formule: '3' }], pa: '2', coef_fg: '1.3', coef_benef: '1.2' };
  it('devis : unité de vente, coefficients et PV fixe de l\'article', () => {
    expect(prixArticle(parp20, 'V')).toMatchObject({ lig_unt_code: 'm2', lig_pa: 6, lig_coef_fg: 1.2, lig_coef_benef: 1.25, lig_pv_fixe: true, lig_pv: 36, lig_coef_remise: 0.9, ratio: '4' });
    expect(prixArticle(parp20).lig_unt_code).toBe('m2');
  });
  it('commande fournisseur : unité d\'achat, prix = PA de la palette, sans coefficients', () => {
    expect(prixArticle(parp20, 'A')).toEqual({ lig_unt_code: 'pal', lig_pa: 90, lig_coef_fg: 1, lig_coef_benef: 1, lig_pv_fixe: false, lig_coef_remise: 1, lig_precision_pv: 2, ratio: '60' });
    expect(prixArticle(ba13, 'A')).toMatchObject({ lig_unt_code: 'pl', lig_pa: 6, lig_coef_fg: 1 });
    expect(prixArticle(ba13, 'T').lig_unt_code).toBe('pl');
    expect(valeursArticle(parp20, 'BIB', {}, 'A').lig_proprietes.element).toMatchObject({ unite: 'pal', ratio: '60' });
  });
  it('pièce de stock : unité de stock ; sans unité d\'achat : unité de stock', () => {
    expect(prixArticle(parp20, 'S')).toMatchObject({ lig_unt_code: 'u', lig_pa: 1.5, ratio: '1' });
    expect(prixArticle({ ...ba13, unite_achat: null }, 'A')).toMatchObject({ lig_unt_code: 'm2', lig_pa: 2 });
  });
  it('unité imposée (actualisation) : gardée si l\'article la connaît', () => {
    expect(prixArticle(parp20, 'A', 'm2')).toMatchObject({ lig_unt_code: 'm2', lig_pa: 6 });
    expect(prixArticle(parp20, 'A', 'kg').lig_unt_code).toBe('pal');
  });
  it('unités proposées : celle du sens de la pièce en tête', () => {
    expect(unitesArticle(parp20, 'A').map((u) => [u.unite, u.role])).toEqual([['pal', 'ACHAT'], ['m2', 'VENTE'], ['u', 'STOCK']]);
    expect(unitesArticle(parp20, 'S')[0]).toMatchObject({ unite: 'u', role: 'STOCK' });
    expect(unitesArticle(parp20, 'V')[0]).toMatchObject({ unite: 'm2', role: 'VENTE' });
  });
});

// Code inconnu saisi dans la colonne Code : le dialogue de recherche fermé sans choix garde le code seul sur la ligne.
describe('code hors bibliothèque', () => {
  const biblio = bibliothequeDemo();
  const preparer = (choix = null) => {
    const modifs = [];
    const editeur = { saisie: { lignes: [{ lig_id: 5, lig_code: null }] }, modifierLigne: (id, champ, valeur) => modifs.push([id, champ, valeur]) };
    const appel = new AppelBibliotheque({ fournisseur: biblio, editeur: () => editeur, bibliotheque: () => 'GEN' });
    appel.choisir = async () => choix;
    appel.deployer = async (id, e) => modifs.push([id, 'deploye', e.code]);
    return { appel, modifs };
  };

  it('recherche fermée : code gardé tel quel', async () => {
    const { appel, modifs } = preparer();
    await appel.appeler(5, 'INFO-CHANTIER');
    expect(modifs).toEqual([[5, 'lig_code', 'INFO-CHANTIER']]);
  });

  it('élément choisi : appelé, code saisi non gardé', async () => {
    const { appel, modifs } = preparer({ id: 1 });
    await appel.appeler(5, 'INFO-CHANTIER');
    expect(modifs).toEqual([[5, 'deploye', 'HA10']]);
  });
});

// Campagne T1231a, M2 : 200 parpaings demandés restent 200 parpaings. Mêmes cas : McpDocumentsBtpTests.UniteSelonLaPiece.
describe('unité d’une demande d’achat ou d’approvisionnement', () => {
  const parp20 = { unite_stock: 'u', unite_vente: 'm2', unite_achat: 'pal', unites: [{ unite: 'm2', formule: '10' }, { unite: 'pal', formule: '60' }], donnees: {}, pa: '1.5' };

  it.each([
    ['V', 'V_DEVIS', 'm2'], ['A', 'A_COMMANDE', 'pal'], ['T', 'T_COMMANDE', 'pal'], ['S', 'S_DEMANDE', 'u'],
    ['E', 'E_DAP', 'u'], ['E', 'E_DAC', 'u'], ['E', 'E_OE', 'm2'], ['E', 'E_PO', 'm2'], [null, null, 'm2'],
  ])('famille %s, type %s : %s', (famille, type, unite) => {
    expect(uniteSens(parp20, famille, type)).toBe(unite);
  });
  it('ligne et liste des unités d’une demande d’approvisionnement', () => {
    expect(valeursArticle(parp20, 'BIB', {}, 'E', 'E_DAP')).toMatchObject({ lig_unt_code: 'u', lig_pa: 1.5, lig_proprietes: { element: { unite: 'u', ratio: '1' } } });
    expect(unitesArticle(parp20, 'E', 'E_DAP')[0]).toMatchObject({ unite: 'u', role: 'STOCK' });
  });
});
