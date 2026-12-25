import { describe, it, expect } from 'vitest';
import { declarerComptes, nomCompte } from '../src/ui/index.js';

describe('Nom des auteurs (T1223d, Q12)', () => {
  it('nom du compte, sans casse ; code inconnu gardé ; vide sans code', () => {
    declarerComptes([{ code: 'Adm', nom: 'Alice Martin' }, { code: 'service', nom: null }]);
    expect(['adm', 'ADM', 'service', 'import', null, undefined].map(nomCompte)).toEqual(['Alice Martin', 'Alice Martin', 'service', 'import', '', '']);
  });
});
