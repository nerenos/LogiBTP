import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const listes = [];
let choisi = null;
let accord = true;
const questions = [];
vi.mock('@logibtp/liste/ui', () => ({ choisirDansListe: vi.fn(async (o) => { listes.push(o); return choisi; }) }));
vi.mock('../src/app/listes.js', () => ({ creerFournisseurListe: () => ({}) }));
vi.mock('@logibtp/socle/ui', async (original) => ({ ...await original(), confirmer: vi.fn(async (m) => { questions.push(m); return accord; }) }));

const { TableIntervenants, champTiersIntervenant } = await import('../src/app/structure/intervenants.js');
const { PanneauxBtp } = await import('../src/app/panneaux-btp.js');
const { api } = await import('../src/app/api.js');

/** Promesse résolue ou rejetée par le test. */
const differee = () => { const d = {}; d.promesse = new Promise((ok, ko) => { d.ok = ok; d.ko = ko; }); return d; };
const souffler = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

beforeEach(() => { listes.length = 0; questions.length = 0; choisi = null; accord = true; });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// ------------------------------------------------------------------ coordonnées du nouveau tiers (Q10 a)

const A = { fonction: 'CLIENT', per_id: 1, tiers: 'Mairie de Lyon' };
const B = { fonction: 'CLIENT', per_id: 2, tiers: 'Les Érables' };
const C = { fonction: 'CLIENT', per_id: 3, tiers: 'Dupont SA' };
const fiche = (id) => ({ per_id: id, raison_sociale: `Personne ${id}` });

function panneaux({ contact = fiche(1), intervenants = [A], fige = false, lectureSeule = false } = {}) {
  const messages = [];
  const saisie = { document: { ent_tiers_id: 1, ent_contact_client: contact, ent_intervenants: intervenants }, lignes: [] };
  const editeur = {
    saisie, fige, definition: { type: { tyd_famille: 'V' } }, surMessage: (m) => messages.push(m),
    magasin: { lectureSeule, modifier: (f) => f(saisie) },
  };
  const p = Object.assign(Object.create(PanneauxBtp.prototype), { editeur });
  return { p, messages, d: saisie.document };
}

describe('coordonnées figées au changement de tiers', () => {
  it('contact de l’ancien tiers : coordonnées du nouveau chargées d’office', async () => {
    const lire = vi.spyOn(api, 'contactDocument').mockImplementation(async (id) => fiche(id));
    const { p, d } = panneaux();
    await p.modifierIntervenants([{ ...B, ind_id: 9 }]);
    expect(lire.mock.calls).toEqual([[2, 9]]);
    expect(questions).toEqual([]);
    expect(d.ent_contact_client.per_id).toBe(2);
    expect(d.ent_tiers_id).toBe(2);
  });

  it('champ vidé puis nouveau tiers : l’ancien tiers est encore reconnu', async () => {
    vi.spyOn(api, 'contactDocument').mockImplementation(async (id) => fiche(id));
    const { p, d } = panneaux();
    await p.modifierIntervenants([{ ...A, per_id: null, tiers: null }]);
    expect(d.ent_contact_client.per_id).toBe(1);
    await p.modifierIntervenants([B]);
    expect(questions).toEqual([]);
    expect(d.ent_contact_client.per_id).toBe(2);
  });

  it('autre contact : question, suivie ou non', async () => {
    const lire = vi.spyOn(api, 'contactDocument').mockImplementation(async (id) => fiche(id));
    accord = false;
    const refus = panneaux({ contact: fiche(8) });
    await refus.p.modifierIntervenants([B]);
    expect(questions).toHaveLength(1);
    expect(questions[0]).toContain('Personne 8');
    expect(questions[0]).toContain('Les Érables');
    expect(lire).not.toHaveBeenCalled();
    expect(refus.d.ent_contact_client.per_id).toBe(8);
    accord = true;
    const oui = panneaux({ contact: fiche(8) });
    await oui.p.modifierIntervenants([B]);
    expect(oui.d.ent_contact_client.per_id).toBe(2);
  });

  it('pièce validée ou en consultation, tiers inchangé : rien', async () => {
    const lire = vi.spyOn(api, 'contactDocument');
    for (const o of [{ fige: true }, { lectureSeule: true }]) await panneaux(o).p.modifierIntervenants([B]);
    await panneaux().p.modifierIntervenants([{ ...A, commentaire: 'x' }]);
    expect(lire).not.toHaveBeenCalled();
    expect(questions).toEqual([]);
  });

  it('serveur injoignable : bloc inchangé, message qui renvoie au bouton', async () => {
    vi.spyOn(api, 'contactDocument').mockRejectedValue(new Error('réseau'));
    const { p, d, messages } = panneaux();
    await p.modifierIntervenants([B]);
    expect(d.ent_contact_client.per_id).toBe(1);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain('⟳');
  });

  it('réponse arrivée après un second changement : ignorée, sans question', async () => {
    const lectures = { 2: differee(), 3: differee() };
    vi.spyOn(api, 'contactDocument').mockImplementation((id) => lectures[id].promesse);
    const { p, d } = panneaux();
    const un = p.modifierIntervenants([B]);
    const deux = p.modifierIntervenants([C]);
    lectures[3].ok(fiche(3));
    await deux;
    lectures[2].ok(fiche(2));
    await un;
    expect(d.ent_contact_client.per_id).toBe(3);
    expect(questions).toEqual([]);
  });

  it('contact de l’intervenant changé pendant la lecture : relue pour ce contact', async () => {
    const premiere = differee();
    const lire = vi.spyOn(api, 'contactDocument').mockImplementationOnce(() => premiere.promesse).mockImplementation(async (id, ind) => ({ ...fiche(id), ind }));
    const { p, d } = panneaux();
    const un = p.modifierIntervenants([B]);
    await p.modifierIntervenants([{ ...B, ind_id: 5 }]);
    premiere.ok(fiche(2));
    await un;
    expect(lire.mock.calls).toEqual([[2, null], [2, 5]]);
    expect(d.ent_contact_client).toMatchObject({ per_id: 2, ind: 5 });
  });
});

// ------------------------------------------------------------------ champ Tiers (Q12 b)

// Faux DOM minimal : événements réels, rendu HTML non interprété.
class FauxElement extends EventTarget {
  constructor() {
    super();
    Object.assign(this, { value: '', dataset: {}, attributs: {}, hidden: false, scrollHeight: 0, innerHTML: '', isConnected: true });
    this.classList = { toggle() {} };
    this.style = { setProperty() {}, removeProperty() {} };
  }

  setAttribute(n, v) { this.attributs[n] = v; }

  getAttribute(n) { return this.attributs[n] ?? null; }

  removeAttribute(n) { delete this.attributs[n]; }

  getBoundingClientRect() { return { left: 0, right: 200, top: 0, bottom: 20, width: 200 }; }

  closest() { return null; }

  contains() { return false; }

  querySelector() { return null; }

  querySelectorAll() { return []; }

  select() {}

  remove() {}
}

function fauxDom() {
  vi.stubGlobal('document', { createElement: () => new FauxElement(), body: { appendChild() {} }, activeElement: null });
  vi.stubGlobal('window', { innerHeight: 800, innerWidth: 1200 });
}
const emettre = (champ, type, props = {}) => champ.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), props));
const taper = (champ, t) => { champ.value = t; emettre(champ, 'input'); };

describe('champ Tiers en combo', () => {
  const ERABLES = { id: 2, code: 'T2', raison_sociale: 'Les Érables', ville: 'Lyon' };
  let recherches;
  const creer = (x, annuaire = { rechercherPersonnes: async () => [ERABLES] }) => {
    const r = { pris: [], retires: 0 };
    recherches = [];
    r.champ = champTiersIntervenant(x, {
      annuaire, prendre: (t) => r.pris.push(t.id), retirer: () => { r.retires += 1; },
      listeComplete: async (t) => { recherches.push(t); return choisi; },
    });
    return r;
  };
  beforeEach(fauxDom);

  it('F4, double-clic et loupe : texte tapé transmis s’il diffère du tiers posé, sinon liste entière', async () => {
    const { champ, pris } = creer({ ...A });
    emettre(champ, 'focus');
    emettre(champ, 'keydown', { key: 'F4' });
    await souffler();
    for (const ouvrir of [() => emettre(champ, 'keydown', { key: 'F4' }), () => emettre(champ, 'dblclick'), () => champ.ouvrirListe()]) {
      taper(champ, 'Érables');
      ouvrir();
      emettre(champ, 'blur');
      await souffler();
      expect(champ.value).toBe('Mairie de Lyon');
    }
    expect(recherches).toEqual(['', 'Érables', 'Érables', 'Érables']);
    expect(pris).toEqual([]);
  });

  it('tiers trouvé par la recherche : pris ; champ vidé : retiré ; hors ligne : rien', async () => {
    vi.useFakeTimers();
    const un = creer({ ...A });
    emettre(un.champ, 'focus');
    taper(un.champ, 'érab');
    await vi.advanceTimersByTimeAsync(300);
    emettre(un.champ, 'keydown', { key: 'Enter' });
    expect(un.pris).toEqual([2]);
    const deux = creer({ ...A });
    emettre(deux.champ, 'focus');
    taper(deux.champ, '');
    emettre(deux.champ, 'blur');
    expect(deux.retires).toBe(1);
    const trois = creer({ ...A }, { rechercherPersonnes: async () => { throw new Error('réseau'); } });
    emettre(trois.champ, 'focus');
    taper(trois.champ, 'érab');
    await vi.advanceTimersByTimeAsync(300);
    emettre(trois.champ, 'blur');
    expect(trois.champ.value).toBe('Mairie de Lyon');
    expect([trois.pris, trois.retires]).toEqual([[], 0]);
  });

  it('tableau : liste filtrée sur « Érables », contact principal proposé, réponse du tiers précédent ignorée', async () => {
    const contacts = { 2: differee(), 3: differee() };
    const signales = [];
    const table = new TableIntervenants({
      annuaire: { rechercherPersonnes: async () => [], pageRattachements: (_t, id) => contacts[id].promesse },
      fonctions: [{ code: 'CLIENT', libelle: 'Client', portee: 'T' }], surChange: (l) => signales.push(l),
    });
    let champ = null;
    const tr = { dataset: { i: '0' } };
    const cellule = new FauxElement();
    const place = { closest: (s) => (s === 'tr' ? tr : cellule), replaceWith: (c) => { champ = c; } };
    table.el.querySelector = (s) => (s === '[data-ajouter]' ? new FauxElement() : null);
    table.el.querySelectorAll = (s) => (s === '[data-place-tiers]' ? [place] : []);
    table.rendre([{ fonction: 'CLIENT', per_id: null, tiers: null }]);

    taper(champ, 'Érables');
    choisi = { _id: 2, raison_sociale: 'Les Érables' };
    emettre(champ, 'keydown', { key: 'F4' });
    await souffler();
    expect(listes[0].recherche).toBe('Érables');
    expect(listes[0].filtres).toEqual({ casquettes: ['CLIENT', 'PROSPECT'] });
    choisi = { _id: 3, raison_sociale: 'Dupont SA' };
    champ.ouvrirListe();
    await souffler();
    contacts[3].ok({ lignes: [{ ind_id: 30, individu: 'Ana Roy', principal: true }] });
    await souffler();
    contacts[2].ok({ lignes: [{ ind_id: 20, individu: 'Paul Martin', principal: true }] });
    await souffler();
    expect(signales).toHaveLength(1);
    expect(signales[0][0]).toMatchObject({ per_id: 3, tiers: 'Dupont SA', ind_id: 30, contact: 'Ana Roy' });
  });
});
