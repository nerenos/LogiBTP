import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { creerCombo } from '../src/ui/combo.js';

// Faux DOM minimal : événements réels (EventTarget), attributs et rattachement ; le rendu HTML n'est pas interprété.
class FauxElement extends EventTarget {
  constructor() {
    super();
    Object.assign(this, { value: '', dataset: {}, attributs: {}, hidden: false, scrollHeight: 0, innerHTML: '' });
    this.classList = { toggle() {} };
    this.style = { setProperty() {}, removeProperty() {} };
  }

  setAttribute(n, v) { this.attributs[n] = v; }

  getAttribute(n) { return this.attributs[n] ?? null; }

  removeAttribute(n) { delete this.attributs[n]; }

  getBoundingClientRect() { return { left: 0, right: 200, top: 0, bottom: 20, width: 200 }; }

  closest() { return null; }

  querySelector() { return null; }

  select() {}

  remove() { popups = popups.filter((p) => p !== this); }
}
let popups = [];

beforeEach(() => {
  popups = [];
  vi.stubGlobal('document', { createElement: () => new FauxElement(), body: { appendChild: (p) => popups.push(p) } });
  vi.stubGlobal('window', { innerHeight: 800, innerWidth: 1200 });
  vi.useFakeTimers();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

/** Libellés proposés à l'écran (liste ouverte), [] si la liste est fermée. */
const proposes = () => {
  const p = popups.at(-1);
  return !p || p.hidden ? [] : [...p.innerHTML.matchAll(/<span>(.*?)<\/span>/g)].map((m) => m[1]);
};
const emettre = (champ, type) => champ.dispatchEvent(new Event(type));
const taper = (champ, texte) => { champ.value = texte; emettre(champ, 'input'); };
const touche = (champ, key) => {
  const e = Object.assign(new Event('keydown', { cancelable: true }), { key });
  champ.dispatchEvent(e);
  return e;
};
const suivre = (champ) => { const vues = []; champ.addEventListener('change', () => vues.push(champ.valeurCombo)); return vues; };

const TIERS = [{ valeur: 1, libelle: 'Mairie de Lyon' }];
const DUPONT = { valeur: 7, libelle: 'Dupont SA' };
const DURAND = { valeur: 8, libelle: 'Durand SARL' };

describe('creerCombo : options fixes', () => {
  const OPTIONS = [{ valeur: 'A', libelle: 'Ardoise' }, { valeur: 'B', libelle: 'Brique' }, { valeur: 'C', libelle: 'Béton' }];

  it('la saisie filtre aussitôt, Entrée retient, un texte inconnu est refusé', () => {
    const champ = creerCombo({ options: OPTIONS, valeur: 'A' });
    const changements = suivre(champ);
    emettre(champ, 'focus');
    expect(proposes()).toEqual(['—', 'Ardoise', 'Brique', 'Béton']);
    taper(champ, 'b');
    expect(proposes()).toEqual(['Brique', 'Béton']);
    touche(champ, 'Enter');
    expect([champ.value, champ.valeurCombo]).toEqual(['Brique', 'B']);
    taper(champ, 'zzz');
    emettre(champ, 'blur');
    expect([champ.value, champ.valeurCombo]).toEqual(['Brique', 'B']);
    expect(changements).toEqual(['B']);
  });

  it('une seule option restante est retenue à la sortie ; F4 ouvre et ferme la liste locale', () => {
    const champ = creerCombo({ options: OPTIONS });
    expect(touche(champ, 'F4').defaultPrevented).toBe(true);
    expect(proposes()).toHaveLength(4);
    touche(champ, 'F4');
    expect(proposes()).toEqual([]);
    taper(champ, 'ardo');
    emettre(champ, 'blur');
    expect(champ.valeurCombo).toBe('A');
  });
});

describe('creerCombo : options cherchées à la demande', () => {
  it('recherche après 250 ms de pause, résultats tous proposés, choix gardé après la sortie', async () => {
    const rechercher = vi.fn(async () => [DURAND, DUPONT]);
    const champ = creerCombo({ options: TIERS, valeur: 1, rechercher });
    const changements = suivre(champ);
    emettre(champ, 'focus');
    taper(champ, 'd');
    await vi.advanceTimersByTimeAsync(200);
    taper(champ, '69003');
    await vi.advanceTimersByTimeAsync(249);
    expect(rechercher).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(rechercher.mock.calls).toEqual([['69003']]);
    // Trouvés sur un autre champ que le libellé : proposés quand même, dans l'ordre reçu.
    expect(proposes()).toEqual(['Durand SARL', 'Dupont SA']);
    touche(champ, 'ArrowDown');
    touche(champ, 'Enter');
    emettre(champ, 'blur');
    expect([champ.value, champ.valeurCombo]).toEqual(['Dupont SA', 7]);
    expect(changements).toEqual([7]);
    emettre(champ, 'focus');
    expect(proposes()).toEqual(['—', 'Mairie de Lyon', 'Dupont SA']);
  });

  it('réponse périmée ignorée, même arrivée après la bonne', async () => {
    const reponses = {};
    const champ = creerCombo({ options: TIERS, rechercher: (t) => new Promise((ok) => { reponses[t] = ok; }) });
    emettre(champ, 'focus');
    taper(champ, 'du');
    await vi.advanceTimersByTimeAsync(250);
    taper(champ, 'dur');
    await vi.advanceTimersByTimeAsync(250);
    reponses.dur([DURAND]);
    await vi.advanceTimersByTimeAsync(0);
    reponses.du([DUPONT, DURAND]);
    await vi.advanceTimersByTimeAsync(0);
    expect(proposes()).toEqual(['Durand SARL']);
  });

  it('réponse arrivée après la sortie du champ ou Échap : liste non rouverte', async () => {
    let repondre;
    const champ = creerCombo({ options: TIERS, valeur: 1, rechercher: () => new Promise((ok) => { repondre = ok; }) });
    for (const quitter of [() => emettre(champ, 'blur'), () => { touche(champ, 'Escape'); emettre(champ, 'blur'); }]) {
      emettre(champ, 'focus');
      taper(champ, 'du');
      await vi.advanceTimersByTimeAsync(250);
      quitter();
      repondre([DUPONT]);
      await vi.advanceTimersByTimeAsync(0);
      expect(proposes()).toEqual([]);
      expect(champ.valeurCombo).toBe(1);
    }
  });

  it('sortie pendant la recherche : une option restante parmi les anciennes ne suffit pas', async () => {
    const champ = creerCombo({ rechercher: async () => [DUPONT, DURAND] });
    emettre(champ, 'focus');
    taper(champ, 'du');
    await vi.advanceTimersByTimeAsync(250);
    taper(champ, 'dup');
    emettre(champ, 'blur');
    expect([champ.value, champ.valeurCombo]).toEqual(['', '']);
  });

  it('erreur (rejet ou exception) : liste vide, valeur précédente rendue', async () => {
    for (const rechercher of [async () => { throw new Error('hors ligne'); }, () => { throw new Error('hors ligne'); }]) {
      const champ = creerCombo({ options: TIERS, valeur: 1, rechercher });
      emettre(champ, 'focus');
      taper(champ, 'mairie');
      await vi.advanceTimersByTimeAsync(250);
      expect(proposes()).toEqual([]);
      emettre(champ, 'blur');
      expect([champ.value, champ.valeurCombo]).toEqual(['Mairie de Lyon', 1]);
    }
  });

  it('champ vidé : pas de recherche, valeur vide retenue', async () => {
    const rechercher = vi.fn(async () => []);
    const champ = creerCombo({ options: TIERS, valeur: 1, rechercher });
    emettre(champ, 'focus');
    taper(champ, '');
    await vi.advanceTimersByTimeAsync(300);
    expect(rechercher).not.toHaveBeenCalled();
    emettre(champ, 'blur');
    expect(champ.valeurCombo).toBe('');
  });
});

describe('creerCombo : liste complète', () => {
  it('F4 transmet le texte tapé, sans ouvrir la liste ni retenir ce texte à la sortie', async () => {
    const listeComplete = vi.fn();
    const rechercher = vi.fn(async () => [DUPONT]);
    const champ = creerCombo({ options: TIERS, valeur: 1, rechercher, listeComplete });
    const changements = suivre(champ);
    emettre(champ, 'focus');
    taper(champ, 'dup');
    await vi.advanceTimersByTimeAsync(250);
    expect(touche(champ, 'F4').defaultPrevented).toBe(true);
    expect(listeComplete.mock.calls).toEqual([['dup']]);
    expect(proposes()).toEqual([]);
    emettre(champ, 'blur');
    expect([champ.value, champ.valeurCombo, changements]).toEqual(['Mairie de Lyon', 1, []]);
    champ.definirValeur(9, 'Érables SCI');
    expect([champ.value, champ.valeurCombo]).toEqual(['Érables SCI', 9]);
    emettre(champ, 'focus');
    emettre(champ, 'blur');
    expect([champ.value, champ.valeurCombo, changements]).toEqual(['Érables SCI', 9, []]);
  });

  it('choix posé après le retour du focus : gardé à la sortie du champ', () => {
    const champ = creerCombo({ options: TIERS, valeur: 1, listeComplete: () => {} });
    emettre(champ, 'focus');
    touche(champ, 'F4');
    emettre(champ, 'blur');
    emettre(champ, 'focus');
    champ.definirValeur(9, 'Érables SCI');
    emettre(champ, 'blur');
    expect([champ.value, champ.valeurCombo]).toEqual(['Érables SCI', 9]);
  });

  it('champ en lecture seule : F4 sans effet', () => {
    const listeComplete = vi.fn();
    const champ = creerCombo({ options: TIERS, listeComplete });
    champ.readOnly = true;
    touche(champ, 'F4');
    expect(listeComplete).not.toHaveBeenCalled();
  });
});
