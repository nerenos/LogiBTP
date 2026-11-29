import { describe, it, expect } from 'vitest';
import { hoteFlottant, afficherAuDessus } from '../src/ui/couche.js';

// Faux document : fenêtres ouvertes (modales ou non) dans l'ordre du document.
function faux(fenetres) {
  const body = { enfants: [], append(el) { this.enfants.push(el); el.parentElement = this; } };
  const doc = { body, querySelectorAll: () => fenetres };
  return doc;
}
const fenetre = (modale) => ({ open: true, matches: (s) => (s === ':modal' ? modale : false), append(el) { el.parentElement = this; } });

describe('éléments flottants au-dessus des fenêtres modales (couche.js)', () => {
  it('hôte : dernière fenêtre modale ouverte, sinon <body>', () => {
    const a = fenetre(true);
    const notification = fenetre(false);
    const b = fenetre(true);
    expect(hoteFlottant(faux([a, b, notification]))).toBe(b);
    const doc = faux([notification]);
    expect(hoteFlottant(doc)).toBe(doc.body);
  });

  it('affichage : rattaché à la fenêtre du dessus, rouvert en popover « manual »', () => {
    const m = fenetre(true);
    const doc = faux([m]);
    let ouvertures = 0;
    const attributs = {};
    const el = {
      ownerDocument: doc, parentElement: null,
      getAttribute: (n) => attributs[n] ?? null, setAttribute: (n, v) => { attributs[n] = v; },
      matches: () => false, showPopover: () => { ouvertures += 1; }, hidePopover() {},
    };
    afficherAuDessus(el);
    expect(el.parentElement).toBe(m);
    expect(attributs.popover).toBe('manual');
    expect(ouvertures).toBe(1);
  });
});
