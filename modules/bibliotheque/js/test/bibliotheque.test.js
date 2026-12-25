import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { reglePremierTarif, paReference, planMiseAJourPa, calculerElement, convertir, codeAppel, analyserCodeAppel, coefficientsEffectifs } from '../src/calcul.js';
import { FournisseurBibliothequeMemoire, referenceElement } from '../src/fournisseurs.js';
import { suivreTarifs, signalerTarifs, actionsLigneTarif, tarifDepuisSaisie } from '../ui/onglets.js';
import { entreeDepuisLigne } from '../src/fournisseurs.js';
import { S } from '@logibtp/socle';
import { elementVendu, TYPE_ELEMENT, ACTION_MAJ_PA } from '../src/codes.js';
import { PROFIL } from '@logibtp/socle';

const jeu = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/cas/01_calcul.json'), 'utf8'));

describe('calcul (jeu partagé avec CalculElement.cs)', () => {
  for (const c of jeu.cas) {
    it(c.nom, () => expect(calculerElement(c.entree, jeu.date)).toEqual(c.attendu));
  }
  for (const c of jeu.conversions) {
    it(c.nom, () => expect(S(convertir(c.quantite, c.de, c.vers, c.element).toDecimalPlaces(6))).toBe(c.attendu));
  }
  it('codes d\'appel', () => {
    expect(codeAppel({ bib_code: 'GEN', code: 'BET01' }, 'GEN')).toBe('BET01');
    expect(codeAppel({ bib_code: 'FOUR', code: 'BET01' }, 'GEN')).toBe('FOUR:BET01');
    expect(analyserCodeAppel('four: BET01', 'GEN')).toEqual({ bibliotheque: 'FOUR', code: 'BET01' });
  });
});

describe('coefficients par période (jeu partagé avec CoefficientsElement.cs)', () => {
  const jeuCoefs = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/cas/02_coefficients.json'), 'utf8'));
  for (const c of jeuCoefs.cas) {
    it(c.nom, () => expect(coefficientsEffectifs(c.element, jeuCoefs.periodes, c.date, jeuCoefs.defauts)).toEqual(c.attendu));
  }
});

describe('fournisseur en mémoire', () => {
  const nouveau = () => {
    const elements = [{ id: 1, bib_id: 1, code: 'HA10', type: 'ARTICLE', libelle_html: '<b>Acier HA10</b>', unite_stock: 'ml',
      unites: [{ unite: 't', formule: '1000 / {{poids_ml}}' }], proprietes: { poids_ml: 0.617 }, scenario_pa: 'FOURNISSEUR_PRINCIPAL',
      coef_fg: '1.1', coef_benef: '1.2', coef_remise: '1', pv_fixe: false }];
    const f = new FournisseurBibliothequeMemoire({ bibliotheques: [{ id: 1, code: 'GEN', libelle: 'Générale', defaut: true, ordre: 0 }], elements });
    return { f, e: elements[0] };
  };

  it('tarif principal : PA recalculé, historique avec commentaire', async () => {
    const { f, e } = nouveau();
    expect(e.pa).toBeNull();
    expect(e.libelle).toBe('Acier HA10');
    const r = await f.enregistrerTarif(1, { fournisseur: 'Aciers du Rhône', unite: 't', prix: '1234', principal: true });
    expect(r.prix.pa).toBe('0.761378');
    const h = await f.historique(1);
    expect(h[0].commentaire).toBe('Tarif fournisseur Aciers du Rhône : 1234 / t');
    expect(h[0].apres.pa).toBe('0.761378');
    expect(h).toHaveLength(2);
  });

  it('familles : chemin, pas de cycle, code unique', async () => {
    const { f } = nouveau();
    await f.enregistrerFamille({ bib_id: 1, code: 'GO', libelle: 'Gros œuvre' });
    await f.enregistrerFamille({ bib_id: 1, code: 'BET', libelle: 'Béton', parent_id: 1 });
    const fams = await f.familles(1);
    expect(fams.map((x) => x.chemin)).toEqual(['Gros œuvre', 'Gros œuvre › Béton']);
    await expect(f.enregistrerFamille({ id: 1, bib_id: 1, code: 'GO', libelle: 'Gros œuvre', parent_id: 2 })).rejects.toMatchObject({ code: 'PARENT' });
    await expect(f.enregistrerFamille({ bib_id: 1, code: 'go', libelle: 'Doublon' })).rejects.toMatchObject({ code: 'CODE' });
  });

  it('paramétrage réservé à l\'administrateur', async () => {
    const { f } = nouveau();
    f.profil = 'SAISIE';
    await expect(f.enregistrerBibliotheque({ code: 'FOUR', libelle: 'Fournisseurs' })).rejects.toMatchObject({ code: 'ACCES_REFUSE' });
  });
});

describe('onglet Prix : rechargement des tarifs', () => {
  it('tarif ajouté depuis la fiche Tarifs, puis onglet Prix : tarif proposé et prix recalculé', async () => {
    const elements = [{ id: 1, bib_id: 1, code: 'HA10', type: 'ARTICLE', libelle_html: 'Acier', unite_stock: 'ml',
      unites: [], proprietes: {}, scenario_pa: 'FOURNISSEUR_PRINCIPAL', coef_fg: '1.1', coef_benef: '1.2', coef_remise: '1', pv_fixe: false }];
    const f = new FournisseurBibliothequeMemoire({ bibliotheques: [{ id: 1, code: 'GEN', libelle: 'G', defaut: true, ordre: 0 }], elements });
    let tarifs = await f.tarifs(1);
    const vus = [];
    const fin = suivreTarifs(async (id) => { tarifs = await f.tarifs(id); vus.push(id); });
    expect(tarifs).toHaveLength(0);
    const r = await f.enregistrerTarif(1, { fournisseur: 'X', unite: 'ml', prix: '10', principal: true });
    signalerTarifs(1, r.tarifs);
    await new Promise((ok) => setTimeout(ok, 0));
    fin();
    expect(vus).toEqual([1]);
    expect(tarifs).toHaveLength(1);
    expect(calculerElement(entreeDepuisLigne(elements[0], tarifs)).pa).toBe('10');
    signalerTarifs(1, []);
    expect(vus).toHaveLength(1);
  });
});

describe('onglet Tarifs : enregistrement à la sortie de ligne', () => {
  it("ligne modifiée : un seul EnregistrerTarif ; aucun bouton d'enregistrement par ligne existante ; ajout conservé", async () => {
    const elements = [{ id: 1, bib_id: 1, code: 'HA10', type: 'ARTICLE', libelle_html: 'Acier', unite_stock: 'ml',
      unites: [], proprietes: {}, scenario_pa: 'FIXE', coef_fg: '1', coef_benef: '1', coef_remise: '1', pv_fixe: false }];
    const f = new FournisseurBibliothequeMemoire({ bibliotheques: [{ id: 1, code: 'GEN', libelle: 'G', defaut: true, ordre: 0 }], elements });
    let appels = 0;
    const origine = f.enregistrerTarif.bind(f);
    f.enregistrerTarif = (...a) => { appels++; return origine(...a); };
    const r1 = await f.enregistrerTarif(1, tarifDepuisSaisie({}, { fournisseur: 'X', unite: 'ml', prix: '10' }));
    appels = 0;
    const t = r1.tarifs[0];
    const r2 = await f.enregistrerTarif(1, tarifDepuisSaisie(t, { prix: '12,5', remise1: null, delai: null }));
    expect(appels).toBe(1);
    expect(r2.tarifs[0].prix).toBe('12.5');
    expect(actionsLigneTarif(t, true)).toEqual(['supprimer']);
    expect(actionsLigneTarif({}, true)).toEqual(['enregistrer']);
    expect(actionsLigneTarif(t, false)).toEqual([]);
  });
});

describe("premier tarif d'un élément", () => {
  const nouvelElement = (extra = {}) => {
    const elements = [{ id: 1, bib_id: 1, code: 'X', type: 'ARTICLE', libelle_html: 'X', unite_stock: 'ml', unites: [], proprietes: {},
      scenario_pa: 'FIXE', pa_fixe: null, coef_fg: '1', coef_benef: '1', coef_remise: '1', pv_fixe: false, ...extra }];
    return { f: new FournisseurBibliothequeMemoire({ bibliotheques: [{ id: 1, code: 'GEN', libelle: 'G', defaut: true, ordre: 0 }], elements }), e: elements[0] };
  };

  it('premier tarif : principal et scénario FOURNISSEUR_PRINCIPAL ; second tarif : rien ne change', async () => {
    const { f, e } = nouvelElement();
    const r = await f.enregistrerTarif(1, { fournisseur: 'A', unite: 'ml', prix: '10', principal: false });
    expect(r.tarifs[0].principal).toBe(true);
    expect(e.scenario_pa).toBe('FOURNISSEUR_PRINCIPAL');
    expect(r.prix.pa).toBe('10');
    e.scenario_pa = 'FIXE';
    const r2 = await f.enregistrerTarif(1, { fournisseur: 'B', unite: 'ml', prix: '8', principal: false });
    expect(r2.tarifs.find((t) => t.fournisseur === 'B').principal).toBe(false);
    expect(e.scenario_pa).toBe('FIXE');
  });

  it('élément avec PA saisi : scénario conservé, premier tarif principal', async () => {
    const { f, e } = nouvelElement({ pa_fixe: '5' });
    const r = await f.enregistrerTarif(1, { fournisseur: 'A', unite: 'ml', prix: '10' });
    expect(r.tarifs[0].principal).toBe(true);
    expect(e.scenario_pa).toBe('FIXE');
  });

  const jeuPremier = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/cas/03_premier_tarif.json'), 'utf8'));
  for (const c of jeuPremier.cas) {
    it(`cas partagé : ${c.nom}`, () => {
      expect(reglePremierTarif(c.autres, c.principal, c.scenario, c.pa_fixe)).toEqual(c.attendu);
    });
  }

  it("import : premier tarif d'un élément sans PA principal et FOURNISSEUR_PRINCIPAL ; élément déjà tarifé inchangé", async () => {
    const { f, e } = nouvelElement();
    const lignes = [{ element: 'X', unite: 'ml', prix: '10' }];
    await f.importerTarifs({ tiers_id: 7, fournisseur: 'A', lignes, simulation: false });
    expect(e.scenario_pa).toBe('FOURNISSEUR_PRINCIPAL');
    expect((await f.tarifs(1))[0].principal).toBe(true);
    e.scenario_pa = 'FIXE';
    await f.importerTarifs({ tiers_id: 7, fournisseur: 'A', lignes: [{ element: 'X', unite: 'ml', prix: '12' }], simulation: false });
    expect(e.scenario_pa).toBe('FIXE');
    const autre = nouvelElement({ pa_fixe: '5' });
    await autre.f.importerTarifs({ tiers_id: 7, fournisseur: 'A', lignes, simulation: false });
    expect(autre.e.scenario_pa).toBe('FIXE');
  });

  it('règle pure', () => {
    expect(reglePremierTarif(0, false, 'FIXE', 0)).toEqual({ principal: true, scenario: 'FOURNISSEUR_PRINCIPAL' });
    expect(reglePremierTarif(0, false, 'PMP', null)).toEqual({ principal: true, scenario: 'PMP' });
    expect(reglePremierTarif(2, false, 'FIXE', null)).toEqual({ principal: false, scenario: 'FIXE' });
  });
});

describe('filtre des choix', () => {
  const elements = () => ['A', 'B', 'C'].map((code, i) => ({ id: i + 1, bib_id: 1, code, type: 'ARTICLE', libelle: code, unite_stock: 'u' }));
  const bibliotheques = [{ id: 1, code: 'GEN', libelle: 'G', defaut: true, ordre: 0 }];

  it('sans filtre : tous les éléments', async () => {
    const f = new FournisseurBibliothequeMemoire({ bibliotheques, elements: elements() });
    expect((await f.rechercher()).map((e) => e.code)).toEqual(['A', 'B', 'C']);
  });

  it('élément écarté des choix, présent dans la fiche', async () => {
    const f = new FournisseurBibliothequeMemoire({ bibliotheques, elements: elements(), filtreChoix: (e) => e.code !== 'B' });
    expect((await f.rechercher()).map((e) => e.code)).toEqual(['A', 'C']);
    expect((await f.element(2)).code).toBe('B');
  });
});

describe('éléments vendus (réplique de TypeElement.EstVendu)', () => {
  it('article et ouvrage seulement', () => {
    expect(Object.values(TYPE_ELEMENT).filter(elementVendu)).toEqual(['ARTICLE', 'OUVRAGE']);
    expect(elementVendu(null)).toBe(false);
  });
});

describe('PA de référence et plan de mise à jour (jeu partagé avec PaReference.cs)', () => {
  const jeuPa = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/cas/04_mise_a_jour_pa.json'), 'utf8'));
  for (const c of jeuPa.cas) {
    it(c.nom, () => {
      expect(paReference(c.entree, jeuPa.date, c.tiers_id)).toEqual(c.attendu.reference);
      expect(planMiseAJourPa(c.entree, c.nouveau_pa, jeuPa.date, c.tiers_id)).toEqual(c.attendu.plan);
    });
  }
  it('actions du plan', () => {
    expect(Object.keys(ACTION_MAJ_PA)).toEqual(['PA_FIXE', 'TARIF', 'NOUVEAU_TARIF', 'AUCUNE']);
  });
});

describe('pagination de la recherche', () => {
  const bibliotheques = [{ id: 1, code: 'GEN', libelle: 'G', defaut: true, ordre: 0 }];
  const elements = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, bib_id: 1, code: `E${String(i).padStart(3, '0')}`, type: 'ARTICLE', libelle: 'x', unite_stock: 'u' }));

  it('sans décalage : tableau de 50 au plus', async () => {
    const r = await new FournisseurBibliothequeMemoire({ bibliotheques, elements: elements(60) }).rechercher();
    expect(Array.isArray(r)).toBe(true);
    expect(r).toHaveLength(50);
  });

  it('décalage 0 avec 51 résultats : tronqué', async () => {
    const r = await new FournisseurBibliothequeMemoire({ bibliotheques, elements: elements(51) }).rechercher({ decalage: 0 });
    expect(r.elements).toHaveLength(50);
    expect(r.tronque).toBe(true);
  });

  it('décalage 0 avec 50 résultats : non tronqué', async () => {
    const r = await new FournisseurBibliothequeMemoire({ bibliotheques, elements: elements(50) }).rechercher({ decalage: 0 });
    expect(r.elements).toHaveLength(50);
    expect(r.tronque).toBe(false);
  });

  it('décalage 50 : page suivante', async () => {
    const r = await new FournisseurBibliothequeMemoire({ bibliotheques, elements: elements(60) }).rechercher({ decalage: 50 });
    expect(r.elements.map((e) => e.code)).toEqual(Array.from({ length: 10 }, (_, i) => `E${String(i + 50).padStart(3, '0')}`));
    expect(r.tronque).toBe(false);
  });
});

describe('recherche « BIB:CODE » (réplique de ServiceBibliotheque.RechercherPage)', () => {
  it('mot découpé seulement avec ses deux parties', () => {
    expect(referenceElement('GEN:PARP20')).toEqual({ bib: 'GEN', code: 'PARP20' });
    for (const mot of ['PARP20', 'GEN:', ':PARP20', ':']) expect(referenceElement(mot)).toBeNull();
  });

  it('code qui commence ainsi, dans la seule bibliothèque nommée', async () => {
    const bibliotheques = [{ id: 1, code: 'GEN', libelle: 'G', defaut: true, ordre: 0 }, { id: 2, code: 'FAB', libelle: 'F', ordre: 1 }];
    const e = (id, bib_id, code) => ({ id, bib_id, code, type: 'ARTICLE', libelle: 'Parpaing', unite_stock: 'u' });
    const f = new FournisseurBibliothequeMemoire({ bibliotheques, elements: [e(1, 1, 'PARP20'), e(2, 2, 'PARP20'), e(3, 1, 'XPARP')] });
    expect((await f.rechercher({ recherche: 'gen:parp' })).map((x) => x.id)).toEqual([1]);
    expect((await f.rechercher({ recherche: 'FAB:PARP20' })).map((x) => x.id)).toEqual([2]);
    expect(await f.rechercher({ recherche: 'ZZZ:PARP20' })).toEqual([]);
  });
});

describe('article provisoire (réplique de ServiceBibliotheque.CreerProvisoire / ValiderProvisoire / FusionnerProvisoire)', () => {
  const bibliotheques = [{ id: 1, code: 'GEN', libelle: 'G', defaut: true, ordre: 0 }, { id: 2, code: 'AUT', libelle: 'A', ordre: 1 }];
  const familles = [{ id: 10, bib_id: 1, code: 'F1', libelle: 'F' }, { id: 20, bib_id: 2, code: 'F2', libelle: 'F' }];
  const unites = [{ unt_code: 'u', unt_libelle: 'unité' }, { unt_code: 'm', unt_libelle: 'mètre' }];
  const existant = { id: 1, bib_id: 1, code: 'REF', type: 'ARTICLE', libelle: 'Réf', unite_stock: 'u', actif: true };
  const fournisseur = (profil) => new FournisseurBibliothequeMemoire({ bibliotheques, familles, unites, elements: [structuredClone(existant)], profil });
  const attendre = async (promesse) => promesse.then(() => null, (e) => e.code);

  it('création : code unique, unité du référentiel, marqué dans la recherche', async () => {
    const f = fournisseur();
    const d = await f.creerProvisoire({ code: 'tmp1', libelle: 'Vis <inox>', unite_stock: 'u' });
    expect(d).toMatchObject({ code: 'TMP1', provisoire: true, fam_id: null, bib_code: 'GEN', libelle_html: 'Vis &lt;inox&gt;' });
    expect(await attendre(f.creerProvisoire({ code: 'TMP1', libelle: 'x', unite_stock: 'u' }))).toBe('CODE');
    expect(await attendre(f.creerProvisoire({ code: 'TMP2', libelle: 'x', unite_stock: 'kg' }))).toBe('UNITE');
    expect(await attendre(f.creerProvisoire({ code: 'A:B', libelle: 'x', unite_stock: 'u' }))).toBe('CODE');
    expect(await attendre(f.creerProvisoire({ code: 'A'.repeat(31), libelle: 'x', unite_stock: 'u' }))).toBe('CODE');
    const r = await f.rechercher({ recherche: 'tmp' });
    expect(r.map((e) => [e.code, e.provisoire])).toEqual([['TMP1', true]]);
    expect((await f.rechercher({ recherche: 'ref' }))[0].provisoire).toBe(false);
  });

  it('validation : lève le provisoire avec la famille choisie, réservée aux habilités', async () => {
    const f = fournisseur();
    const { id } = await f.creerProvisoire({ code: 'TMP1', libelle: 'x', unite_stock: 'u' });
    expect(await attendre(fournisseur(PROFIL.BORNE).validerProvisoire(1, { fam_id: 10 }))).toBe('ACCES_REFUSE');
    expect(await attendre(f.validerProvisoire(id, { fam_id: 20 }))).toBe('FAMILLE');
    expect(await f.validerProvisoire(id, { fam_id: 10 })).toMatchObject({ provisoire: false, fam_id: 10 });
    expect(await attendre(f.validerProvisoire(id, { fam_id: 10 }))).toBe('NON_PROVISOIRE');
  });

  it('fusion : tarifs reportés, provisoire supprimé, refus de la cible provisoire, de l\'unité ou du type différents', async () => {
    const f = fournisseur();
    const { id } = await f.creerProvisoire({ code: 'TMP1', libelle: 'x', unite_stock: 'u' });
    const autre = await f.creerProvisoire({ code: 'TMP2', libelle: 'x', unite_stock: 'u' });
    f.elements.push({ id: 90, bib_id: 1, code: 'ML', type: 'ARTICLE', libelle: 'm', unite_stock: 'm', actif: true });
    f.tarifsElements.push({ id: 1, ele_id: id, fournisseur: 'F', unite: 'u', prix: 2, principal: true });
    expect(await attendre(f.fusionnerProvisoire(id, { cible_id: id }))).toBe('MEME_ELEMENT');
    expect(await attendre(f.fusionnerProvisoire(id, { cible_id: autre.id }))).toBe('CIBLE_PROVISOIRE');
    expect(await attendre(f.fusionnerProvisoire(id, { cible_id: 90 }))).toBe('UNITE');
    expect(await attendre(f.fusionnerProvisoire(1, { cible_id: id }))).toBe('NON_PROVISOIRE');
    expect(await f.fusionnerProvisoire(id, { cible_id: 1 })).toEqual({ cible_id: 1, reports: { tarifs: 1 } });
    expect(f.elements.some((e) => e.id === id)).toBe(false);
    expect(f.tarifsElements[0]).toMatchObject({ ele_id: 1 });
  });
});
