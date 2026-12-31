// Saisie de l'entête au clavier et à la souris (T1231a, M1) : un champ visé n'est pas remplacé sous la frappe.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PanneauxDocument } from '../ui/panneaux.js';

let corps;
let ecouteurs;

// Faux DOM : `innerHTML` remplace réellement les champs ; le focus suit l'ordre du navigateur (<body>, change, focusout, focusin).
class FauxChamp extends EventTarget {
  constructor(parent, attributs) {
    super();
    Object.assign(this, { parent, type: attributs.type ?? 'text', tagName: 'INPUT', value: attributs.value ?? '', initiale: attributs.value ?? '', dataset: { champ: attributs['data-champ'] } });
  }

  get isConnected() { return this.parent.champs.includes(this); }
}

class FausseZone extends EventTarget {
  constructor() {
    super();
    Object.assign(this, { champs: [], dataset: {}, rendus: 0 });
  }

  set innerHTML(html) {
    this.rendus += 1;
    this.champs = [...html.matchAll(/<input ([^>]*data-champ[^>]*)>/g)]
      .map((m) => new FauxChamp(this, Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]]))));
  }

  champ(nom) { return this.champs.find((c) => c.dataset.champ === nom); }

  contains(el) { return el === this || this.champs.includes(el); }

  querySelector() { return { querySelectorAll: () => this.champs }; }

  querySelectorAll() { return []; }
}

const emettre = (cible, type, props = {}) => {
  const e = new Event(type);
  for (const [cle, valeur] of Object.entries(props)) Object.defineProperty(e, cle, { value: valeur });
  cible.dispatchEvent(e);
};

/** Saisie validée (Entrée ou sortie) : `change` seulement si la valeur a changé. */
const valider = (champ) => {
  if (champ.value === champ.initiale) return;
  champ.initiale = champ.value;
  emettre(champ, 'change');
};

/** Passage du focus vers `cible` (champ de l'entête, élément extérieur ou null), comme Tab ou Maj+Tab. */
function focaliser(zone, cible) {
  const quitte = document.activeElement;
  const dansZone = zone.champs.includes(quitte);
  globalThis.document.activeElement = corps;
  if (quitte !== corps) valider(quitte);
  // Un champ remplacé entre-temps ne reçoit pas le focus : il reste sur <body>.
  const posable = cible && !(cible instanceof FauxChamp && !cible.isConnected);
  if (dansZone) emettre(zone, 'focusout', { target: quitte, relatedTarget: posable ? cible : null });
  if (!posable) return;
  globalThis.document.activeElement = cible;
  if (zone.champs.includes(cible)) emettre(zone, 'focusin', { target: cible });
}

/** Frappe : remplace le texte sélectionné du champ qui a le focus ; perdue ailleurs. */
const taper = (texte) => { if (document.activeElement !== corps) document.activeElement.value = texte; };

class Panneaux extends PanneauxDocument {
  champTiers() { return ''; }

  sectionTextes() { return ''; }

  lierTextes() {}
}

function creerEntete() {
  const saisie = { document: { ent_objet: 'Ancien objet', ent_notre_reference: '' } };
  const editeur = { saisie, definition: { type: { tyd_libelle: 'Devis', tyd_famille: 'V' }, proprietes: [] } };
  const panneaux = new Panneaux(editeur);
  const zone = new FausseZone();
  editeur.magasin = { modifier: (f) => { f(saisie); panneaux.rendreEntete(zone); } };
  panneaux.rendreEntete(zone);
  return { zone, panneaux, editeur, d: saisie.document };
}

const dehors = { id: 'grille' };

beforeEach(() => {
  vi.useFakeTimers();
  corps = { id: 'body' };
  ecouteurs = new EventTarget();
  vi.stubGlobal('document', {
    activeElement: corps,
    addEventListener: (...a) => ecouteurs.addEventListener(...a),
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('entête au clavier', () => {
  it('objet modifié, Tab, frappe dans le champ suivant : les deux valeurs sont gardées', () => {
    const { zone, d } = creerEntete();
    focaliser(zone, zone.champ('ent_objet'));
    taper('Nouvel objet');
    // Champ qui suit « Objet » : la frappe arrive juste après la tabulation.
    const suivant = zone.champ('ent_date');
    focaliser(zone, suivant);
    vi.runAllTimers();
    expect(document.activeElement).toBe(suivant);
    taper('2027-01-05');
    focaliser(zone, dehors);
    vi.runAllTimers();
    expect(d).toMatchObject({ ent_objet: 'Nouvel objet', ent_date: '2027-01-05' });
  });

  it('Maj+Tab : le champ précédent reçoit la frappe', () => {
    const { zone, d } = creerEntete();
    focaliser(zone, zone.champ('ent_notre_reference'));
    taper('REF-2');
    const precedent = zone.champ('ent_objet');
    focaliser(zone, precedent);
    vi.runAllTimers();
    expect(document.activeElement).toBe(precedent);
    taper('Objet repris');
    focaliser(zone, dehors);
    expect(d).toMatchObject({ ent_notre_reference: 'REF-2', ent_objet: 'Objet repris' });
  });

  it('plusieurs champs puis sortie : un seul rendu, à jour', () => {
    const { zone } = creerEntete();
    focaliser(zone, zone.champ('ent_objet'));
    taper('A');
    focaliser(zone, zone.champ('ent_notre_reference'));
    taper('B');
    focaliser(zone, zone.champ('ent_reference_externe'));
    vi.runAllTimers();
    expect(zone.rendus).toBe(1);
    focaliser(zone, dehors);
    vi.runAllTimers();
    expect(zone.rendus).toBe(2);
    expect(zone.champ('ent_objet').value).toBe('A');
    expect(zone.champ('ent_notre_reference').value).toBe('B');
  });

  it('Entrée garde le champ ; le rendu a lieu à la sortie de l’entête', () => {
    const { zone, d } = creerEntete();
    const objet = zone.champ('ent_objet');
    focaliser(zone, objet);
    taper('Validé par Entrée');
    valider(objet);
    vi.runAllTimers();
    expect([zone.rendus, zone.champ('ent_objet')]).toEqual([1, objet]);
    focaliser(zone, null);
    vi.runAllTimers();
    expect(d.ent_objet).toBe('Validé par Entrée');
    expect(zone.rendus).toBe(2);
  });

  it('modification venue d’ailleurs, focus dans l’entête : affichage mis à jour à la sortie', () => {
    const { zone, editeur } = creerEntete();
    focaliser(zone, zone.champ('ent_date'));
    editeur.magasin.modifier((s) => { s.document.ent_objet = 'Repris du tiers'; });
    expect(zone.rendus).toBe(1);
    focaliser(zone, dehors);
    vi.runAllTimers();
    expect(zone.champ('ent_objet').value).toBe('Repris du tiers');
  });

  it('champ retiré sans focusout : les rendus suivants ne restent pas bloqués', () => {
    const { zone, panneaux } = creerEntete();
    focaliser(zone, zone.champ('ent_objet'));
    zone.champs = [];
    document.activeElement = corps;
    panneaux.rendreEntete(zone);
    expect(zone.rendus).toBe(2);
  });

  it('pièce rouverte (nouveaux panneaux, même zone) : la protection vaut pour les nouveaux', () => {
    const { zone, editeur } = creerEntete();
    const suivants = new Panneaux(editeur);
    editeur.magasin = { modifier: (f) => { f(editeur.saisie); suivants.rendreEntete(zone); } };
    suivants.rendreEntete(zone);
    focaliser(zone, zone.champ('ent_objet'));
    taper('A');
    const suivant = zone.champ('ent_date');
    focaliser(zone, suivant);
    expect(document.activeElement).toBe(suivant);
  });
});

describe('entête à la souris', () => {
  it('clic sur un autre champ : rendu à la fin du clic seulement si le focus a quitté l’entête', () => {
    const { zone } = creerEntete();
    focaliser(zone, zone.champ('ent_objet'));
    taper('A');
    const cible = zone.champ('ent_date');
    emettre(zone, 'pointerdown');
    focaliser(zone, cible);
    emettre(ecouteurs, 'pointerup');
    vi.runAllTimers();
    expect([zone.rendus, document.activeElement]).toEqual([1, cible]);
  });

  it('clic sur une zone vide de l’entête : rendu à la fin du clic', () => {
    const { zone } = creerEntete();
    focaliser(zone, zone.champ('ent_objet'));
    taper('A');
    emettre(zone, 'pointerdown');
    focaliser(zone, null);
    vi.runAllTimers();
    expect(zone.rendus).toBe(1);
    emettre(ecouteurs, 'pointerup');
    vi.runAllTimers();
    expect(zone.rendus).toBe(2);
  });
});
