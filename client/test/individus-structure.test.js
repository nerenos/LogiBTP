import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/app/api.js', () => ({ api: { individusStructure: vi.fn() } }));

const { api } = await import('../src/app/api.js');
const { individusStructure } = await import('../src/app/panneaux-btp.js');
const { individusCrm } = await import('../src/app/crm/crm.js');
const { SUJET_FENETRE, TYPE_FICHE } = await import('../src/app/codes.js');

const AGENCE = { valeur: 7, libelle: 'Noël André', detail: 'Conducteur · Agence Nord' };
const SIEGE = { valeur: 1, libelle: 'Émile Durand', detail: null };

const annuaire = () => ({
  societeBase: vi.fn(async () => ({ id: 1 })),
  pageRattachements: vi.fn(async () => ({
    total: 2,
    lignes: [{ ind_id: 1, individu: 'Émile Durand', fonction: 'Gérant', actif: true }, { ind_id: 2, individu: 'Parti Paul', actif: false }],
  })),
});

/** Application réduite à ce que lit `individusCrm` : services et échanges entre pages. */
function application(a = annuaire()) {
  const abonnes = [];
  return {
    services: async () => ({ annuaire: a }),
    abonner: vi.fn((sujet, f) => { abonnes.push([sujet, f]); return () => {}; }),
    publier: (sujet, contenu) => abonnes.filter(([s]) => s === sujet).forEach(([, f]) => f(contenu)),
  };
}

describe('individus de la structure', () => {
  beforeEach(() => { api.individusStructure.mockReset(); });

  it('propose le salarié d\'une agence, liste triée selon le français, sans lire l\'annuaire', async () => {
    api.individusStructure.mockResolvedValue([AGENCE, { valeur: 3, libelle: 'Zoé Martin', detail: null }, SIEGE]);
    const a = annuaire();
    const liste = await individusStructure(a);
    expect(liste.map((x) => x.libelle)).toEqual(['Émile Durand', 'Noël André', 'Zoé Martin']);
    expect(liste).toContainEqual(AGENCE);
    expect(a.societeBase).not.toHaveBeenCalled();
  });

  it('se replie sur les rattachements de la société si la route refuse', async () => {
    api.individusStructure.mockRejectedValue(new Error('403'));
    expect(await individusStructure(annuaire())).toEqual([{ valeur: 1, libelle: 'Émile Durand', detail: 'Gérant' }]);
  });

  it('CRM : liste lue une fois, puis relue après l\'enregistrement d\'un salarié ou d\'un individu', async () => {
    api.individusStructure.mockResolvedValue([SIEGE]);
    const app = application();
    await individusCrm(app);
    app.publier(SUJET_FENETRE.ENREGISTRE, { type: TYPE_FICHE.MATERIEL, ids: [4] });
    await individusCrm(app);
    expect(api.individusStructure).toHaveBeenCalledTimes(1);

    api.individusStructure.mockResolvedValue([SIEGE, AGENCE]);
    app.publier(SUJET_FENETRE.ENREGISTRE, { type: TYPE_FICHE.SALARIE, ids: [7] });
    expect(await individusCrm(app)).toEqual([SIEGE, AGENCE]);
    app.publier(SUJET_FENETRE.ENREGISTRE, { type: TYPE_FICHE.INDIVIDU, ids: [7] });
    await individusCrm(app);
    expect(api.individusStructure).toHaveBeenCalledTimes(3);
    expect(app.abonner).toHaveBeenCalledTimes(1);
  });

  it('CRM : un échec des deux lectures donne une liste vide, non gardée en cache', async () => {
    api.individusStructure.mockRejectedValueOnce(new Error('panne')).mockResolvedValue([AGENCE]);
    const a = annuaire();
    a.societeBase.mockRejectedValueOnce(new Error('panne'));
    const app = application(a);
    expect(await individusCrm(app)).toEqual([]);
    expect(await individusCrm(app)).toEqual([AGENCE]);
  });
});
