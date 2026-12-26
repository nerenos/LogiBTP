import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ErreurApi, ERREUR_TRAITEMENT } from '@logibtp/socle';
import { texte } from '@logibtp/socle/dictionnaire';

vi.mock('../src/app/api.js', () => ({ api: { crm: { notes: vi.fn(), rappels: vi.fn() } } }));

const { api } = await import('../src/app/api.js');
const { catalogueWidgets, WIDGETS_DEFAUT } = await import('../src/app/navigation/widgets.js');

const refus = () => new ErreurApi(403, ERREUR_TRAITEMENT.ACCES_REFUSE, 'Droit refusé : parametres/CONSULTER');

function application({ parametres = true, inactifs = [], refusees = [] } = {}) {
  const ged = {
    lister: vi.fn(async () => [{ id: 1, titre: 'Kbis', categorie: 'ADM', coffre: false }]),
    parametres: vi.fn(async () => ({ categories: [{ code: 'ADM', coffre: true }] })),
  };
  const liste = { segments: vi.fn(async (_, colonne) => (colonne === 'etat' ? [{ valeur: 'PANNE', nombre: 2 }] : [{ valeur: 'CDD', nombre: 1 }])) };
  return {
    ged,
    moduleActif: (c) => !inactifs.includes(c),
    acces: (n) => !refusees.includes(n),
    peut: (n) => n !== 'parametres' || parametres,
    services: async () => ({ ged, liste }),
  };
}

const widget = (app, code) => catalogueWidgets(app).find((w) => w.code === code);

describe('widgets de l\'accueil', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('Alertes : avec le droit « parametres », l\'alerte « hors coffre » est calculée', async () => {
    const app = application();
    const alertes = await widget(app, 'alertes').charger();
    expect(app.ged.parametres).toHaveBeenCalled();
    expect(alertes.map((a) => a.niveau)).toEqual(['erreur', 'alerte', 'info']);
  });

  it('Alertes : sans le droit, le paramétrage de la GED n\'est pas lu et les autres alertes sortent', async () => {
    const app = application({ parametres: false });
    const alertes = await widget(app, 'alertes').charger();
    expect(app.ged.parametres).not.toHaveBeenCalled();
    expect(alertes.map((a) => a.niveau)).toEqual(['erreur', 'info']);
  });

  it('un refus de droit devient un texte du dictionnaire, les autres erreurs passent', async () => {
    api.crm.rappels.mockRejectedValueOnce(refus());
    await expect(widget(application(), 'crm-rappels').charger()).rejects.toThrow(texte('navigation_btp.widgets.acces_refuse'));
    api.crm.rappels.mockRejectedValueOnce(new Error('panne'));
    await expect(widget(application(), 'crm-rappels').charger()).rejects.toThrow('panne');
  });

  it('À prendre : 8 notes au plus de la vue « a_prendre », avec leur lien', async () => {
    api.crm.notes.mockResolvedValue({ notes: Array.from({ length: 10 }, (_, i) => ({ id: i + 1, objet: `Note ${i + 1}`, service: 'Administration', echeance: null, element: { libelle: 'Chantier' } })) });
    const w = widget(application(), 'crm-a-prendre');
    const elements = await w.charger();
    expect(api.crm.notes).toHaveBeenCalledWith({ vue: 'a_prendre', taille: 8, tri: 'recentes' });
    expect(w.url).toBe('/crm?vue=a_prendre');
    expect(elements).toHaveLength(8);
    expect(elements[0]).toEqual({ niveau: 'info', texte: 'Note 1', detail: 'Administration · Chantier', url: '/crm/note/1' });
    expect(WIDGETS_DEFAUT.map((d) => d.code)).toContain('crm-a-prendre');
  });

  it('notes au-delà des 8 montrées : dernier élément « Voir les N notes » vers la vue (B1225B, M5)', async () => {
    api.crm.notes.mockResolvedValue({ total: 12, notes: Array.from({ length: 8 }, (_, i) => ({ id: i + 1, objet: `Note ${i + 1}`, service: null, echeance: null, element: null })) });
    const elements = await widget(application(), 'crm-a-prendre').charger();
    expect(elements).toHaveLength(9);
    expect(elements.at(-1)).toMatchObject({ url: '/crm?vue=a_prendre' });
    expect(elements.at(-1).texte).toContain('12');
  });

  it('À prendre : absent si le CRM est inactif ou sans le droit « crm »', () => {
    expect(widget(application({ inactifs: ['crm'] }), 'crm-a-prendre')).toBeUndefined();
    expect(widget(application({ refusees: ['crm'] }), 'crm-a-prendre')).toBeUndefined();
  });

  it('Mes tâches : vue « mes », widget par défaut, absent sans CRM ou sans le droit « crm » (T1223c, lot 14)', async () => {
    api.crm.notes.mockResolvedValue({ notes: [{ id: 7, objet: 'Chiffrer', service: null, echeance: '2000-01-01T00:00:00Z', element: null }] });
    const w = widget(application(), 'crm-mes');
    const [e] = await w.charger();
    expect(api.crm.notes).toHaveBeenCalledWith({ vue: 'mes', taille: 8, tri: 'recentes' });
    expect(w.url).toBe('/crm?vue=mes');
    expect(e).toMatchObject({ niveau: 'erreur', texte: 'Chiffrer', url: '/crm/note/7' });
    expect(WIDGETS_DEFAUT.map((d) => d.code)).toContain('crm-mes');
    expect(widget(application({ inactifs: ['crm'] }), 'crm-mes')).toBeUndefined();
    expect(widget(application({ refusees: ['crm'] }), 'crm-mes')).toBeUndefined();
  });

  it('sans le droit « listes » : ni le titre ni les barres ne mènent à une liste (T1223a, lot 9)', async () => {
    const avec = widget(application(), 'documents-statut');
    expect(avec.url).toBe('/liste/documents?vue=1');
    expect((await avec.charger()).series[0].url).toBe('/liste/documents?vue=1');
    const sans = widget(application({ refusees: ['listes'] }), 'documents-statut');
    expect(sans.url).toBeNull();
    expect((await sans.charger()).series.map((x) => x.url)).toEqual([null]);
    expect(widget(application({ refusees: ['listes'] }), 'crm-a-prendre').url).toBe('/crm?vue=a_prendre');
  });
});
