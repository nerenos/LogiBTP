import { describe, it, expect } from 'vitest';
import { ROUTES } from '../src/app/pages/index.js';
import { elementsVisibles, MENUS_METIER, titreMenu, menus, catalogueRaccourcis, menusTerrain, estPageTerrain } from '../src/app/navigation/menus.js';
import { menusAffiches, Preferences } from '@logibtp/navigation';
import { catalogueWidgets } from '../src/app/navigation/widgets.js';

// Menus filtrés par les modules actifs de la société (db/193 : module_societe).
const app = (inactifs = []) => ({ moduleActif: (c) => !inactifs.includes(c), preferences: { get: () => 'auto' }, fenetres: { liste: () => [] } });

describe('menus et modules actifs', () => {
  it('retire les éléments d\'un module désactivé et les séparateurs orphelins', () => {
    const elements = [{ separateur: true }, { libelle: 'A' }, { separateur: true }, { libelle: 'B', module: 'x' }, { separateur: true }, { libelle: 'C', module: 'y' }];
    expect(elementsVisibles(app(['x', 'y']), elements)).toEqual([{ libelle: 'A' }]);
    expect(elementsVisibles(app(['x']), elements).map((e) => e.libelle ?? '—')).toEqual(['A', '—', 'C']);
  });

  it('masque les règlements quand le module est désactivé', () => {
    const ventes = (a) => menus(a).find((m) => m.code === 'ventes').elements().map((e) => e.code);
    expect(ventes(app())).toContain('reglements-clients');
    expect(ventes(app(['reglement']))).not.toContain('reglements-clients');
    expect(catalogueRaccourcis(app(['reglement'])).map((e) => e.code)).not.toContain('reglements-fournisseurs');
  });
});

describe('menus et droits du profil', () => {
  // Profil de saisie mobile : le pointage seulement (module Droits, accesSousArbre).
  const mobile = { ...app(), acces: (n) => n === 'pointage', peutGererThemes: () => false, estAdmin: () => false };
  it('ne montre que les menus des nœuds accessibles', () => {
    const codes = menus(mobile).map((m) => m.code);
    expect(codes).toContain('pointage');
    expect(codes).not.toContain('ventes');
    expect(codes).not.toContain('stock');
    expect(codes).toContain('parametres');
  });
  it('Compta et Rentabilité grisées avec leur motif quand le profil a le nœud voisin (T1223d, S16-1, S16-3)', () => {
    const saisie = { ...mobile, acces: (n) => !['comptabilite', 'rentabilite'].includes(n) };
    const compta = menus(saisie).find((m) => m.code === 'comptabilite').elements();
    expect(compta).toHaveLength(1);
    expect(compta[0]).toMatchObject({ desactive: true, info: expect.stringContaining('« Comptabilité »') });
    const affaires = menus(saisie).find((m) => m.code === 'affaires').elements();
    expect(affaires.find((e) => e.code === 'rentabilite')).toMatchObject({ desactive: true, info: expect.stringContaining('« Rentabilité »') });
    expect(affaires.map((e) => e.code)).not.toContain('rentabilite-facturation');
    expect(catalogueRaccourcis(saisie).map((e) => e.code)).not.toContain('rentabilite');
    // Sans le nœud voisin : rien ; module désactivé : rien.
    expect(menus(mobile).map((m) => m.code)).not.toContain('comptabilite');
    const sansModule = { ...saisie, moduleActif: (c) => c !== 'rentabilite' };
    expect(menus(sansModule).find((m) => m.code === 'affaires').elements().map((e) => e.code)).not.toContain('rentabilite');
    expect(menus({ ...saisie, acces: () => true }).find((m) => m.code === 'comptabilite').elements().length).toBeGreaterThan(3);
  });
  it("raccourcis et widgets de l'accueil filtrés par les droits", () => {
    const raccourcis = catalogueRaccourcis(mobile).map((e) => e.code);
    expect(raccourcis).toContain('pointage-saisie');
    expect(raccourcis).not.toContain('salaries');
    expect(raccourcis).not.toContain('devis');
    expect(catalogueWidgets(mobile)).toEqual([]);
    const sansGed = catalogueWidgets({ ...app(), acces: (n) => n !== 'ged' }).map((w) => w.code);
    expect(sansGed).toContain('materiels-etat');
    expect(sansGed).not.toContain('ged-recents');
    expect(sansGed).not.toContain('chiffres');
  });
  it('masque la gestion des profils et des comptes', () => {
    const parametres = menus(mobile).find((m) => m.code === 'parametres').elements().map((e) => e.url);
    expect(parametres).not.toContain('/parametres/droits');
    expect(parametres).not.toContain('/parametres/comptes');
  });
});

describe('répartition des menus', () => {
  const complet = { ...app(), peutGererThemes: () => true, estAdmin: () => true };
  const elements = (a, code) => menus(a).find((m) => m.code === code).elements();
  it('garde le titre du séparateur qui suit des éléments masqués', () => {
    const e = [{ libelle: 'A' }, { separateur: true, libelle: 'X' }, { libelle: 'B', module: 'x' }, { separateur: true }, { libelle: 'C' }];
    expect(elementsVisibles(app(['x']), e)).toEqual([{ libelle: 'A' }, { separateur: true }, { libelle: 'C' }]);
  });
  it('propose les demandes d\'achat et d\'approvisionnement dans Achats et Exécution', () => {
    const achats = elements(complet, 'achats').map((e) => e.url);
    const execution = elements(complet, 'execution').map((e) => e.url);
    for (const url of ['/liste/ordres?vue=1107', '/liste/ordres?vue=1003']) {
      expect(achats).toContain(url);
      expect(execution).toContain(url);
    }
    expect(elements(app(['execution']), 'achats').map((e) => e.code)).not.toContain('achats-dac');
    expect(elements(complet, 'sous-traitance').map((e) => e.url)).toContain('/liste/ordres?vue=1106');
  });
  it('range le thème et les fiches dans des sous-menus, les paramètres des modules dans leur menu', () => {
    const p = elements(complet, 'parametres');
    expect(p.find((e) => e.libelle === "Thème d'affichage").sousMenu().length).toBeGreaterThan(1);
    expect(p.find((e) => e.libelle === 'Fiches').sousMenu().map((e) => e.libelle)).toContain('Fiche salarié : champs…');
    const urls = p.map((e) => e.url);
    for (const [menu, url] of [['pointage', '/parametres/pointage'], ['execution', '/parametres/execution'], ['planning', '/parametres/planning'], ['suivi', '/parametres/crm']]) {
      expect(urls).not.toContain(url);
      expect(elements(complet, menu).map((e) => e.url)).toContain(url);
    }
  });
  it('place Mon terrain en tête du menu Pointage, seul quand le Pointage est désactivé (I9, Q16)', () => {
    expect(menus(complet).map((m) => m.code)).not.toContain('terrain');
    const p = elements(complet, 'pointage');
    expect(p[0].url).toBe('/terrain');
    expect(p[1].separateur).toBe(true);
    expect(elements(app(['pointage']), 'pointage').map((e) => e.url)).toEqual(['/terrain']);
    expect(menus(app(['pointage', 'planning'])).map((m) => m.code)).not.toContain('pointage');
    const sansTerrain = { ...app(), acces: (n) => n !== 'terrain' };
    expect(elements(sansTerrain, 'pointage')[0].url).toBe('/pointage/saisie');
  });
  it('codes des raccourcis uniques', () => {
    const codes = catalogueRaccourcis().map((e) => e.code);
    expect(new Set(codes).size).toBe(codes.length);
  });
});

describe('menu simplifié du terrain (lot 6 du plan terrain-suites)', () => {
  const droits = (refus = []) => ({ ...app(), peut: (noeud) => !refus.includes(noeud), acces: () => true });
  const codes = (a) => menusTerrain(a)?.[0].elements.map((e) => e.code);

  it('menu simplifié sur les pages du terrain, complet ailleurs', () => {
    expect(estPageTerrain('/terrain')).toBe(true);
    expect(estPageTerrain('/terrain/reception/12')).toBe(true);
    expect(estPageTerrain('/terrain/sav/7')).toBe(true);
    expect(estPageTerrain('/')).toBe(false);
    expect(estPageTerrain('/pointage/saisie')).toBe(false);
    expect(estPageTerrain('/terrain/autre/1')).toBe(false);
  });

  it('éléments selon les droits et les modules, comme les onglets de Mon terrain', () => {
    expect(codes(droits())).toEqual(['terrain-jour', 'terrain-pointage', 'terrain-demandes', 'terrain-sav']);
    expect(codes(droits(['execution/sav', 'terrain/demande']))).toEqual(['terrain-jour', 'terrain-pointage']);
    expect(codes({ ...droits(), moduleActif: (c) => c !== 'execution' })).toEqual(['terrain-jour', 'terrain-pointage', 'terrain-demandes']);
    // Sans accès à Mon terrain : pas de menu simplifié, menus complets.
    expect(menusTerrain({ ...droits(), acces: (n) => n !== 'terrain' })).toBeNull();
    expect(menusTerrain(droits())[0].elements[1].url).toBe('/terrain?onglet=pointage');
  });

  it('raccourci « Menu classique » : bascule gardée dans les préférences du navigateur', () => {
    const memoire = new Map();
    const stockage = { getItem: (k) => memoire.get(k) ?? null, setItem: (k, v) => memoire.set(k, v), removeItem: (k) => memoire.delete(k) };
    const a = droits();
    const complets = menus(a);
    const simplifie = () => menusTerrain(a);
    const prefs = new Preferences('nav', { menuClassique: false }, stockage);
    expect(menusAffiches(complets, simplifie, prefs.get('menuClassique')).map((m) => m.code)).toEqual(['terrain-simplifie']);
    prefs.set('menuClassique', true);
    const relues = new Preferences('nav', { menuClassique: false }, stockage);
    expect(menusAffiches(complets, simplifie, relues.get('menuClassique'))).toBe(complets);
  });
});

// T1223d, R1 : l'entrée de menu, le titre de la page et l'onglet du navigateur portent le même libellé. Les adresses à
// requête (?vue=, ?sens=) prennent leur titre de `titreMenu` ou de la page ; « Notre société » ouvre une fiche (son nom).
describe('menu = titre de la page', () => {
  const net = (l) => l.replace('&', '').replace(/…$/, '').trim();
  const parametres = menus({ ...app(), peutGererThemes: () => true, estAdmin: () => true }).find((m) => m.code === 'parametres').elements().flatMap((e) => e.elements ?? [e]);
  const entrees = [...MENUS_METIER.flatMap((m) => m.elements ?? []), ...parametres].filter((e) => e.url && !/^\/liste\//.test(e.url) && !/[?#]/.test(e.url));
  it('le titre de la route est le libellé du menu', () => {
    expect(entrees.length).toBeGreaterThan(50);
    const ecarts = entrees.filter((e) => e.url !== '/annuaire/societe').flatMap((e) => {
      const route = ROUTES.find((r) => r.chemin.replace(/\/:\w+\?$/, '') === e.url);
      return !route || net(route.titre ?? '') === net(e.libelle) ? [] : [`${e.url} : menu « ${net(e.libelle)} », page « ${route.titre} »`];
    });
    expect(ecarts).toEqual([]);
  });
  it('une adresse présente dans deux menus porte le même libellé', () => {
    const libelles = Map.groupBy([...MENUS_METIER.flatMap((m) => m.elements ?? []), ...parametres].filter((e) => e.url && e.url !== '/parametres#apropos'), (e) => e.url);
    expect([...libelles].map(([url, l]) => [url, new Set(l.map((e) => net(e.libelle)))]).filter(([, l]) => l.size > 1).map(([url, l]) => `${url} : ${[...l].join(' / ')}`)).toEqual([]);
  });
  it('vues à requête : titre pris du menu, quel que soit l\'ordre des paramètres', () => {
    expect(titreMenu('/planning?vue=ATELIER_JOUR')).toBe('Atelier par jour');
    expect(titreMenu('/crm?vue=a_prendre')).toBe('À prendre dans mes services');
    expect(titreMenu('/crm?vue=creees')).toBeNull();
  });
});
