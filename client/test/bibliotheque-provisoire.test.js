import { describe, it, expect } from 'vitest';
import { estProvisoire, pastilleProvisoire, validerArticleProvisoire, fusionnerArticleProvisoire } from '../src/app/bibliotheque/bibliotheque.js';
import { bibliothequeDemo } from './bibliotheque-demo.js';

// Article provisoire dans l'application : pastille dans la recherche, validation (famille) et fusion.
describe('article provisoire', () => {
  it('pastille seulement pour un provisoire, visible dans la recherche', async () => {
    const biblio = bibliothequeDemo();
    const p = await biblio.creerProvisoire({ code: 'PROV1', libelle: 'Article provisoire', unite_stock: 'u' });
    const trouves = await biblio.rechercher({ recherche: 'PROV1' });
    expect(trouves).toHaveLength(1);
    expect(estProvisoire(trouves[0])).toBe(true);
    expect(pastilleProvisoire(trouves[0])).toContain('pastille-compte');
    expect(pastilleProvisoire({ provisoire: false })).toBe('');
    expect(p.provisoire).toBe(true);
  });

  it('validation : lève le provisoire avec la famille choisie', async () => {
    const biblio = bibliothequeDemo();
    const p = await biblio.creerProvisoire({ code: 'PROV2', libelle: 'À valider', unite_stock: 'u' });
    const fam = (await biblio.familles(p.bib_id))[0];
    const v = await validerArticleProvisoire(biblio, p.id, fam.id);
    expect(v.provisoire).toBe(false);
    expect(v.fam_id).toBe(fam.id);
  });

  it('fusion : l\'article provisoire disparaît au profit de la cible', async () => {
    const biblio = bibliothequeDemo();
    const cible = await biblio.appelCode('HA10', 'GEN');
    const p = await biblio.creerProvisoire({ code: 'PROV3', libelle: 'À fusionner', unite_stock: cible.unite_stock });
    await fusionnerArticleProvisoire(biblio, p.id, cible.id);
    expect(await biblio.rechercher({ recherche: 'PROV3' })).toHaveLength(0);
  });
});
