// Blocs BTP de l'entête redessinés à part (T1231a, M1) : la saisie au clavier n'est pas perdue.
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('@logibtp/liste/ui', () => ({ choisirDansListe: vi.fn() }));
vi.mock('../src/app/listes.js', () => ({ creerFournisseurListe: () => ({}) }));

const { PanneauxBtp } = await import('../src/app/panneaux-btp.js');
const { TableIntervenants } = await import('../src/app/structure/intervenants.js');

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('facture de sous-traitance reçue', () => {
  it('montant saisi puis Tab : les champs restent en place, seuls les écarts sont redessinés', () => {
    const champ = (nom) => Object.assign(new EventTarget(), { value: '', dataset: { st: nom } });
    const champs = [champ('ent_st_recu_ht'), champ('ent_st_recu_tva')];
    const ecarts = { innerHTML: '' };
    const bloc = {
      rendus: 0,
      set innerHTML(_html) { this.rendus += 1; },
      querySelectorAll: (s) => (s === '[data-st]' ? champs : []),
      querySelector: (s) => (s === '[data-st-ecarts]' ? ecarts : null),
    };
    const saisie = { document: { ent_st_saisie: 'RECUE' }, lignes: [] };
    const editeur = { saisie, resultat: { document: { ent_total_ht: '100', ent_total_tva: '20', ent_total_ttc: '120' } }, magasin: { modifier: (f) => f(saisie) } };
    Object.assign(Object.create(PanneauxBtp.prototype), { editeur }).rendreFactureSt(bloc);

    champs[0].value = '90,5';
    champs[0].dispatchEvent(new Event('change'));

    expect(bloc.rendus).toBe(1);
    expect(saisie.document.ent_st_recu_ht).toBe('90.5');
    expect(champs[0].value).toBe('90.5');
    expect(ecarts.innerHTML).toContain('avertissement');
  });
});

describe('tableau des intervenants', () => {
  function tableau() {
    class FauxElement extends EventTarget {
      constructor() { super(); this.rendus = 0; this.champs = []; this.lignes = {}; }

      set innerHTML(_html) { this.rendus += 1; }

      contains(el) { return el === this || this.champs.includes(el); }

      querySelector(s) { return this.lignes[s] ?? null; }

      querySelectorAll() { return []; }
    }
    vi.stubGlobal('document', { createElement: () => new FauxElement(), activeElement: null });
    const t = new TableIntervenants({ lecture: true });
    t.rendre([]);
    return t;
  }

  it('redessin pendant une tabulation : attend que le focus soit posé', () => {
    vi.useFakeTimers();
    const t = tableau();
    t.el.dispatchEvent(new Event('focusin')); // champ quitté noté, focus encore nulle part
    t.rendre([]);
    expect(t.el.rendus).toBe(1);
    t.el.dispatchEvent(Object.assign(new Event('focusout'), { relatedTarget: null }));
    vi.runAllTimers();
    expect(t.el.rendus).toBe(2);
  });

  it('redessin après la réponse de l’annuaire : focus et sélection rendus au champ de même place', () => {
    const t = tableau();
    const nouveau = { focus: vi.fn(), setSelectionRange: vi.fn() };
    const cellule = { cellIndex: 1, closest: () => ({ dataset: { i: '0' } }), querySelectorAll: () => [ancien] };
    const ancien = { selectionStart: 2, selectionEnd: 4, closest: () => cellule, blur: () => { globalThis.document.activeElement = null; } };
    t.el.champs = [ancien];
    globalThis.document.activeElement = ancien;
    t.el.lignes['tr[data-i="0"]'] = { children: [null, { querySelectorAll: () => [nouveau] }] };
    t.rendre([]);
    expect(nouveau.focus).toHaveBeenCalled();
    expect(nouveau.setSelectionRange).toHaveBeenCalledWith(2, 4);
  });
});

describe('intervenants repris pendant la saisie de l’entête', () => {
  it('le tableau suit la liste du document ; son propre changement ne le redessine pas', () => {
    const zone = Object.assign(new EventTarget(), { contains: (el) => el === zone });
    vi.stubGlobal('document', { activeElement: zone });
    const saisie = { document: { ent_intervenants: [{ fonction: 'CLIENT', per_id: 1 }] } };
    const table = { el: { isConnected: true }, rendre: vi.fn() };
    const p = Object.assign(Object.create(PanneauxBtp.prototype), { editeur: { saisie, definition: { type: { tyd_famille: 'V' } } }, table });
    p.listeVue = p.cleIntervenants();

    p.rendreEntete(zone);
    expect(table.rendre).not.toHaveBeenCalled();
    saisie.document.ent_intervenants = [...saisie.document.ent_intervenants, { fonction: 'MOE', per_id: 7 }];
    p.rendreEntete(zone);
    expect(table.rendre).toHaveBeenCalledTimes(1);
    expect(table.rendre.mock.calls[0][0].map((x) => x.per_id)).toEqual([1, 7]);
  });
});

describe('coordonnées du document pendant la saisie de l’entête', () => {
  it('suivent le payeur choisi sans attendre la sortie de l’entête, une fois par changement', () => {
    vi.stubGlobal('document', { activeElement: null });
    const bloc = { dataset: { contact: 'PAYEUR' }, contains: () => false };
    const zone = { querySelectorAll: () => [bloc] };
    const saisie = { document: { ent_intervenants: [] }, lignes: [] };
    const p = Object.assign(Object.create(PanneauxBtp.prototype), { editeur: { saisie, definition: { type: {} } }, rendreContact: vi.fn(), coordonneesVues: null });
    p.coordonneesVues = p.cleCoordonnees();
    p.suivreCoordonnees(zone);
    expect(p.rendreContact).not.toHaveBeenCalled();
    saisie.document.ent_contact_payeur = { raison_sociale: 'Rhône Habitat' };
    p.suivreCoordonnees(zone);
    p.suivreCoordonnees(zone);
    expect(p.rendreContact).toHaveBeenCalledTimes(1);
    expect(p.rendreContact).toHaveBeenCalledWith(bloc, 'PAYEUR');
  });
});
