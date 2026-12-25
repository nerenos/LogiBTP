import { describe, it, expect } from 'vitest';
import { nommeParTitre } from '../src/ui/infobulle.js';

const element = ({ attributs = {}, labels = null, textContent = '' } = {}) => ({ hasAttribute: (a) => a in attributs, labels, textContent });

describe('nom d’un élément pendant son infobulle (WCAG 4.1.2)', () => {
  it('title seul nom : à garder en aria-label', () => {
    expect(nommeParTitre(element())).toBe(true);
    expect(nommeParTitre(element({ labels: [], textContent: '  ' }))).toBe(true);
  });
  it('élément déjà nommé : rien à ajouter', () => {
    expect(nommeParTitre(element({ attributs: { 'aria-label': 'x' } }))).toBe(false);
    expect(nommeParTitre(element({ attributs: { 'aria-labelledby': 'x' } }))).toBe(false);
    expect(nommeParTitre(element({ labels: [{}] }))).toBe(false);
    expect(nommeParTitre(element({ textContent: 'Enregistrer' }))).toBe(false);
  });
});
