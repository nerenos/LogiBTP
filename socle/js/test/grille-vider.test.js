import { describe, it, expect } from 'vitest';
import { lignesAVider } from '../src/ui/grille.js';
import { actionDe } from '../src/ui/raccourcis.js';

const touche = (key, o = {}) => ({ key, code: '', ctrlKey: !!o.ctrl, altKey: false, shiftKey: false, metaKey: false });

describe('grille : touche Suppr (T1223a, lot 1)', () => {
  it('Suppr vide la cellule, Ctrl+Suppr supprime la ligne', () => {
    expect(actionDe(touche('Delete'))).toBe('vider');
    expect(actionDe(touche('Delete', { ctrl: true }))).toBe('supprimer');
  });

  const lignes = [
    { item: { id: 1, qte: 2, verrou: false } },
    { item: { id: 2, qte: null, verrou: false } },
    { item: { id: 3, qte: 5, verrou: true } },
    { item: { id: 4, qte: 7, verrou: false } },
  ];
  const qte = { cle: 'qte', editeur: 'nombre', editable: (l) => !l.verrou, lire: (l) => l.qte, champ: () => 'qte' };

  it('seules les cellules sélectionnées, modifiables et non vides sont vidées', () => {
    expect(lignesAVider(lignes, [1, 2, 3], qte, 'id').map((r) => r.item.id)).toEqual([1]);
    expect(lignesAVider(lignes, [4], qte, 'id').map((r) => r.item.id)).toEqual([4]);
  });

  it('colonne à liste ou à mise en forme : rien', () => {
    expect(lignesAVider(lignes, [1], { ...qte, editeur: 'select' }, 'id')).toEqual([]);
    expect(lignesAVider(lignes, [1], { ...qte, riche: {} }, 'id')).toEqual([]);
    expect(lignesAVider(lignes, [1], undefined, 'id')).toEqual([]);
  });
});
