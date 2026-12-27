import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GrilleArbre } from '../src/ui/grille.js';
import { notifier } from '../src/ui/notification.js';

vi.mock('../src/ui/notification.js', () => ({ notifier: vi.fn() }));

// Faux DOM minimal, fidèle à Chrome sur un point : retirer ou déplacer l'élément qui contient le champ actif émet
// `blur` pendant l'opération, et échoue si le gestionnaire a lui-même déplacé l'élément.
let actif = null;

const perdreFocus = (el) => {
  if (!actif || !el.contains(actif)) return;
  const parent = el.parentNode;
  const champ = actif;
  actif = null;
  champ.dispatchEvent(new Event('blur'));
  if (el.parentNode !== parent) throw new Error("Failed to execute 'remove' on 'Element'");
};

class El extends EventTarget {
  constructor(tag = 'div') {
    super();
    Object.assign(this, { tag, children: [], parentNode: null, dataset: {}, className: '', value: '', textContent: '' });
    this.style = { setProperty() {} };
    const classes = () => this.className.split(' ').filter(Boolean);
    this.classList = {
      contains: (c) => classes().includes(c),
      add: (...cs) => { this.className = [...new Set([...classes(), ...cs])].join(' '); },
      remove: (...cs) => { this.className = classes().filter((c) => !cs.includes(c)).join(' '); },
    };
  }

  get firstChild() { return this.children[0] ?? null; }

  get firstElementChild() { return this.firstChild; }

  get parentElement() { return this.parentNode; }

  get nextSibling() { return this.parentNode?.children[this.parentNode.children.indexOf(this) + 1] ?? null; }

  set innerHTML(html) {
    this.children = [];
    if (html.startsWith('<table>')) {
      const table = new El('table');
      table.append(new El('thead'), new El('tbody'));
      this.append(table);
    } else if (html.startsWith('<th')) this.append(new El('th'));
  }

  contains(x) { return x === this || this.children.some((c) => c.contains?.(x)); }

  insertBefore(n, ref) {
    if (n instanceof El) n.remove();
    this.children.splice(ref ? this.children.indexOf(ref) : this.children.length, 0, n);
    n.parentNode = this;
    return n;
  }

  append(...ns) { for (const n of ns) this.insertBefore(typeof n === 'string' ? Object.assign(new El('#texte'), { textContent: n }) : n, null); }

  appendChild(n) { this.append(n); return n; }

  prepend(n) { this.insertBefore(n, this.firstChild); }

  replaceChildren(...ns) { for (const c of [...this.children]) c.remove(); this.append(...ns); }

  remove() {
    if (!this.parentNode) return;
    perdreFocus(this);
    this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1);
    this.parentNode = null;
  }

  /** « tag », « .classe », « [data-x="v"] » combinés, séparés par des espaces (descendance). */
  querySelectorAll(selecteur) {
    let trouves = [this];
    for (const partie of selecteur.split(' ')) {
      const [, tag, classe, attr, valeur] = partie.match(/^([a-z]*)(?:\.([\w-]+))?(?:\[data-(\w+)(?:="(-?\w+)")?\])?$/);
      const convient = (e) => (!tag || e.tag === tag) && (!classe || e.classList.contains(classe))
        && (!attr || (valeur === undefined ? attr in e.dataset : String(e.dataset[attr]) === valeur));
      const descendants = (e) => e.children.flatMap((c) => [c, ...descendants(c)]);
      trouves = trouves.flatMap(descendants).filter(convient);
    }
    return trouves;
  }

  querySelector(s) { return this.querySelectorAll(s)[0] ?? null; }

  getBoundingClientRect() { return { width: 100 }; }

  isEqualNode() { return false; }

  focus() {
    if (actif === this) return;
    const ancien = actif;
    actif = this;
    ancien?.dispatchEvent(new Event('blur'));
  }

  select() {}

  setSelectionRange() {}

  setAttribute() {}

  scrollIntoView() {}
}

const messages = () => vi.mocked(notifier).mock.calls.map(([m]) => m.titre);

beforeEach(() => {
  actif = null;
  vi.mocked(notifier).mockClear();
  vi.stubGlobal('Node', El);
  vi.stubGlobal('document', { createElement: (t) => new El(t), createTextNode: (t) => Object.assign(new El('#texte'), { textContent: String(t) }) });
});
afterEach(() => vi.unstubAllGlobals());

/** Grille d'un devis : une ligne Titre (libellé seul éditable) suivie d'une ligne. */
function monter() {
  const lignes = [{ id: -1, type: 'titre', libelle: '', qte: '' }, { id: -2, type: 'element', libelle: 'Pose', qte: '1' }];
  const texteCol = (cle, editable) => ({ cle, titre: cle, valeur: (r) => r.item[cle], lire: (l) => l[cle], champ: () => cle, editable });
  const colonnes = [texteCol('libelle', () => true), texteCol('qte', (l) => l.type !== 'titre')];
  let prochain = -3;
  const modifier = vi.fn((id, champ, v) => { lignes.find((l) => l.id === id)[champ] = v; grille.rendre(); });
  const conteneur = new El('div');
  const grille = new GrilleArbre(conteneur, {
    cle: 'id',
    colonnes,
    lignes: () => lignes.map((item) => ({ item, calcule: {}, profondeur: 0, aEnfants: false })),
    actions: {
      modifier,
      inserer: (_position, ref) => {
        const l = { id: prochain--, type: 'element', libelle: '', qte: '' };
        lignes.splice(lignes.findIndex((x) => x.id === ref) + 1, 0, l);
        return l.id;
      },
    },
  });
  grille.rendre();
  return { grille, lignes, modifier, conteneur };
}

const champ = (grille) => grille.edition.champ;
const touche = (cible, key, o = {}) => cible.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key, code: '', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...o }));
const renumeroter = (lignes) => lignes.forEach((l, i) => { l.id = 100 + i; });

describe('grille : saisie en cellule (T1223c, lot 1)', () => {
  it('libellé de Titre puis Tab : le libellé est gardé et une ligne suit', () => {
    const { grille, lignes, modifier } = monter();
    grille.editer(0);
    champ(grille).value = 'Gros œuvre';
    touche(champ(grille), 'Tab');
    expect(lignes[0].libelle).toBe('Gros œuvre');
    expect(modifier).toHaveBeenCalledTimes(1);
    expect(lignes).toHaveLength(3);
    expect(grille.edition.id).toBe(lignes[1].id);
    expect(messages()).toEqual([]);
  });

  it('ligne renumérotée pendant la saisie : la valeur suit la ligne de même position', () => {
    const { grille, lignes } = monter();
    grille.editer(0);
    champ(grille).value = 'Gros œuvre';
    renumeroter(lignes);
    grille.rendre();
    expect(grille.edition.id).toBe(100);
    expect(champ(grille).value).toBe('Gros œuvre');
    touche(champ(grille), 'Enter');
    expect(lignes[0].libelle).toBe('Gros œuvre');
    expect(messages()).toEqual([]);
  });

  it('renumérotée sans rendu avant la sortie du champ : reportée aussi', () => {
    const { grille, lignes } = monter();
    grille.editer(0);
    champ(grille).value = 'Gros œuvre';
    renumeroter(lignes);
    champ(grille).dispatchEvent(new Event('blur'));
    expect(lignes[0].libelle).toBe('Gros œuvre');
  });

  it('ligne supprimée pendant la saisie : rien d\'écrit, message ; sans message si rien n\'était tapé', () => {
    for (const [saisie, attendus] of [['Gros œuvre', ['Saisie non prise en compte : la ligne a changé']], ['', []]]) {
      vi.mocked(notifier).mockClear();
      const { grille, lignes, modifier } = monter();
      grille.editer(0);
      champ(grille).value = saisie;
      lignes.shift();
      grille.rendre();
      expect(grille.edition).toBeNull();
      expect(modifier).not.toHaveBeenCalled();
      expect(messages()).toEqual(attendus);
    }
  });

  it('rendu pendant la saisie : le texte tapé reste en saisie, sans validation', () => {
    const { grille, modifier } = monter();
    grille.editer(0);
    champ(grille).value = 'Gros';
    grille.rendre();
    expect(champ(grille).value).toBe('Gros');
    expect(modifier).not.toHaveBeenCalled();
  });

  it('Ctrl+Entrée et Alt+Entrée pendant la saisie : cellule validée, puis ligne insérée', () => {
    for (const modificateur of [{ ctrlKey: true }, { altKey: true }]) {
      const { grille, lignes } = monter();
      const [avant, id] = [lignes.length, lignes[0].id];
      grille.selectionner(id);
      grille.editer(0);
      champ(grille).value = 'Saisi';
      touche(champ(grille), 'Enter', modificateur);
      expect(lignes.find((l) => l.id === id).libelle).toBe('Saisi');
      expect(lignes).toHaveLength(avant + 1);
      expect(grille.edition.id).not.toBe(id);
    }
  });

  it('focus différé d’un clic : ne ferme pas une saisie ouverte entre-temps', () => {
    vi.useFakeTimers();
    try {
      const { grille, modifier } = monter();
      const tr = grille.tbody.children[0];
      const cible = { closest: (s) => (s === 'tr[data-id]' ? tr : s === 'td[data-col]' ? { dataset: { col: '0' } } : null) };
      const clic = Object.assign(new Event('mousedown'), { button: 0, detail: 1 });
      Object.defineProperty(clic, 'target', { value: cible });
      grille.colonne = 1;
      grille.tbody.dispatchEvent(clic);
      grille.editer(0);
      champ(grille).value = 'Tran';
      vi.runAllTimers();
      expect(champ(grille).value).toBe('Tran');
      expect(modifier).not.toHaveBeenCalled();
    } finally { vi.useRealTimers(); }
  });

  it('Tab, Échap, Ctrl+Entrée enchaînés sans exception', () => {
    const { grille, lignes, conteneur } = monter();
    grille.editer(0);
    champ(grille).value = 'Titre';
    const premier = champ(grille);
    touche(premier, 'Tab');
    touche(champ(grille), 'Escape');
    touche(conteneur, 'Enter', { ctrlKey: true });
    touche(champ(grille), 'Tab');
    touche(champ(grille), 'Escape');
    // Ligne courante changée par l'hôte pendant la saisie : la saisie va à sa ligne.
    grille.editer(0);
    champ(grille).value = 'Suite';
    const id = grille.edition.id;
    grille.selectionner(lignes[0].id);
    champ(grille).dispatchEvent(new Event('blur'));
    expect(lignes.find((l) => l.id === id).libelle).toBe('Suite');
    expect(lignes[0].libelle).toBe('Titre');
  });
});

describe('grille : flèches et signe moins (B1225B, M12 et M13)', () => {
  it('flèche bas pendant la saisie : valeur validée, saisie ouverte sur la ligne du dessous', () => {
    const { grille, lignes } = monter();
    lignes[0].type = 'element';
    grille.editer(0);
    champ(grille).value = 'Gros œuvre';
    touche(champ(grille), 'ArrowDown');
    expect(lignes[0].libelle).toBe('Gros œuvre');
    expect(grille.edition.id).toBe(-2);
  });

  it('flèche haut pendant la saisie : ligne du dessus', () => {
    const { grille, lignes } = monter();
    grille.selectionner(-2);
    grille.editer(1);
    champ(grille).value = '3';
    touche(champ(grille), 'ArrowUp');
    expect(lignes[1].qte).toBe('3');
    expect(grille.courant).toBe(-1);
  });

  it('« - » sur une cellule numérique : saisie ouverte avec le signe, pas le raccourci', () => {
    const { grille, conteneur } = monter();
    grille.o.colonnes[1].editeur = 'nombre';
    grille.selectionner(-2);
    grille.colonne = 1;
    touche(conteneur, '-');
    expect(grille.edition?.texteInitial).toBe('-');
    expect(champ(grille).value).toBe('-');
  });

  it('premier clic dans une saisie ouverte : sélection gardée ; second clic, ou texte déjà tapé : curseur (B1226B-N1)', () => {
    const { grille } = monter();
    grille.selectionner(-2);
    grille.editer(1);
    const c = champ(grille);
    c.select = vi.fn();
    const clic = () => { const e = Object.assign(new Event('mousedown', { cancelable: true }), { button: 0, shiftKey: false }); c.dispatchEvent(e); return e.defaultPrevented; };
    expect(clic()).toBe(true);
    expect(c.select).toHaveBeenCalledTimes(1);
    expect(clic()).toBe(false);
    grille.editer(1);
    champ(grille).value = '12';
    const e = Object.assign(new Event('mousedown', { cancelable: true }), { button: 0, shiftKey: false });
    champ(grille).dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });
});
