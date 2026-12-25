import { describe, it, expect } from 'vitest';
import { terminerSaisie } from '../src/ui/clavier.js';

// Ctrl+S sans quitter le champ (T1223d, U-1) : la saisie en cours est écrite avant l'enregistrement, comme par un clic.

/** Document réduit : un champ actif qui, comme dans un navigateur, émet `change` à sa sortie s'il a été modifié. */
function page({ retireLeChamp = false, saisissable = true } = {}) {
  const doc = { activeElement: null };
  const objet = { valeur: 'Ancien objet' };
  const grille = { isConnected: true, focus() { doc.activeElement = grille; } };
  const champ = {
    isConnected: true, value: 'Nouvel objet', matches: () => saisissable, parentElement: { closest: () => grille }, sorties: 0,
    focus() { doc.activeElement = champ; },
    blur() { champ.sorties += 1; doc.activeElement = null; objet.valeur = champ.value; if (retireLeChamp) champ.isConnected = false; },
  };
  doc.activeElement = champ;
  return { doc, objet, champ, grille };
}

describe('fin de la saisie avant une action au clavier', () => {
  it('champ : valeur écrite, curseur gardé dans le champ', () => {
    const { doc, objet, champ } = page();
    terminerSaisie(doc);
    expect(objet.valeur).toBe('Nouvel objet');
    expect(doc.activeElement).toBe(champ);
  });

  it('cellule de grille : valeur écrite, le curseur revient à la grille redessinée', () => {
    const { doc, objet, grille } = page({ retireLeChamp: true });
    terminerSaisie(doc);
    expect(objet.valeur).toBe('Nouvel objet');
    expect(doc.activeElement).toBe(grille);
  });

  it('sans champ actif : rien', () => {
    const { doc, champ } = page({ saisissable: false });
    terminerSaisie(doc);
    expect(champ.sorties).toBe(0);
    expect(() => terminerSaisie({ activeElement: null })).not.toThrow();
  });
});
