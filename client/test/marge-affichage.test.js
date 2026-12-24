import { describe, it, expect, vi, beforeEach } from 'vitest';
import fs from 'node:fs';
import { ACTION_DROIT, D } from '@logibtp/socle';
import { texte } from '@logibtp/socle/dictionnaire';

vi.mock('../src/app/api.js', () => ({ api: { avertissements: vi.fn() } }));
vi.mock('@logibtp/socle/ui', async (original) => ({ ...await original(), confirmer: vi.fn(async () => true) }));

const { api } = await import('../src/app/api.js');
const { confirmer } = await import('@logibtp/socle/ui');
const { calculerDocument } = await import('../src/calcul/index.js');
const { EditeurDocument } = await import('@logibtp/document/ui');
const { PanneauxBtp } = await import('../src/app/panneaux-btp.js');
const { margeAffichee, margeHtml } = await import('../src/app/documents/marge-affichee.js');
const { confirmerAvertissements } = await import('../src/app/documents/avertissements.js');

const { cas } = JSON.parse(fs.readFileSync(new URL('../../tests/controles/02_marge_nette.json', import.meta.url), 'utf8'));
const entree = (nom) => structuredClone(cas.find((c) => c.nom === nom).entree);

/** Éditeur réduit à ce que lit la marge ; avancement et transformation par les règles de l'éditeur du module. */
function editeur({ nom = 'lignes simples', droits = [ACTION_DROIT.VALIDER], type = {}, document = {}, origine = null, transformee = false } = {}) {
  const saisie = entree(nom);
  Object.assign(saisie.document, document);
  for (const l of saisie.lignes) l.lig_origine_id = origine;
  saisie.transformee = transformee;
  const ed = { definition: { type: { tyd_famille: 'V', ...type }, droits }, saisie, resultat: calculerDocument(saisie), transforme: EditeurDocument.estTransforme(saisie) };
  Object.defineProperty(ed, 'estAvancement', Object.getOwnPropertyDescriptor(EditeurDocument.prototype, 'estAvancement'));
  return ed;
}

const totaux = (ed, options) => PanneauxBtp.prototype.lignesTotaux.call({ editeur: ed }, { ent_coef_fa: 1, ent_precision_montant: 2 }, options);
const texteSeul = (html) => html.replace(/<[^>]+>/g, '').replace(/[\u00a0\u202f]/g, ' ');

describe('marge nette dans les totaux de l\'entête', () => {
  it('avec le droit de valider : montant et taux', () => {
    const lignes = totaux(editeur());
    expect(lignes).toHaveLength(1);
    expect(lignes[0][0]).toBe(texte('document_btp.panneaux.marge_nette'));
    expect(texteSeul(lignes[0][1])).toBe('270,00 (18,37 %)');
  });
  it('aussi dans la barre sous la grille, avec la même visibilité', () => {
    expect(texteSeul(totaux(editeur(), { compact: true })[0][1])).toBe('270,00 (18,37 %)');
    expect(totaux(editeur({ droits: [] }), { compact: true })).toEqual([]);
  });
  it.each([
    ['sans le droit de valider', { droits: [ACTION_DROIT.MODIFIER] }],
    ['définition sans droits', { droits: undefined, sansDroits: true }],
    ['achat', { type: { tyd_famille: 'A' } }],
    ['sous-traitance', { type: { tyd_famille: 'T' } }],
    ['pièce transformée', { origine: 12, transformee: true }],
    ['situation', { type: { tyd_avancement: 'S' } }],
    ['document avec présentation d\'avancement', { document: { ent_avt_presentation: 'C' } }],
  ])('%s : aucune', (_, { sansDroits, ...options }) => {
    const ed = editeur(options);
    if (sansDroits) delete ed.definition.droits;
    expect(margeAffichee(ed)).toBeNull();
    expect(totaux(ed)).toEqual([]);
  });
  it('lignes collées ou copie : pièce directe malgré l\'origine de ses lignes', () => {
    expect(margeAffichee(editeur({ origine: 12 }))).not.toBeNull();
    expect(margeAffichee(editeur({ origine: 12, document: { ent_copie_de_id: 5 } }))).not.toBeNull();
  });
  it('détail de ligne : marge calculée en décimal', () => {
    const ed = editeur();
    const c = { ...ed.resultat.lignes.find((l) => l.lig_montant_ht), lig_montant_ht: '10000000000000000.11', lig_montant_pr: '10000000000000000' };
    const lignes = PanneauxBtp.prototype.calculDetail.call({ editeur: ed, regles: { estLigneDePrix: () => false } }, c);
    expect(texteSeul(lignes.at(-1)[1])).toBe('0,11');
  });
  it('taux inconnu : montant seul ; marge négative signalée', () => {
    expect(texteSeul(margeHtml({ marge: D('-50'), taux: null }))).toBe('-50,00');
    expect(margeHtml({ marge: D('-50'), taux: D('-0.1') })).toContain('marge-negative');
    expect(margeHtml({ marge: D('50'), taux: D('0.1') })).not.toContain('marge-negative');
    expect(texteSeul(margeHtml({ marge: D('0'), taux: null }))).toBe('0,00');
    // Lignes sans prix d'achat (T1223a, lot 12) : pas de taux trompeur.
    expect(texteSeul(margeHtml({ marge: D('0'), taux: D('0'), sansPa: 2 }))).toContain('Marge non calculable : 2 lignes sans prix');
    expect(texteSeul(margeHtml({ marge: D('0'), taux: D('0'), sansPa: 1 }))).toContain('Marge non calculable : 1 ligne sans prix');
  });
});

describe('marge nette à la confirmation', () => {
  beforeEach(() => { vi.clearAllMocks(); });
  const marge = { marge: D('270'), taux: D('0.18367') };
  const demander = (options) => confirmerAvertissements(1, ACTION_DROIT.VALIDER, 'Valider', options);

  it('sans avertissement : fenêtre avec la marge seule', async () => {
    api.avertissements.mockResolvedValue([]);
    confirmer.mockResolvedValueOnce(false);
    expect(await demander({ marge })).toBe(false);
    const { html, titre, ok } = confirmer.mock.calls[0][1];
    expect(texteSeul(html)).toBe('Marge nette : 270,00 (18,37 %)');
    expect([titre, ok]).toEqual(['Valider le document ?', 'Valider']);
  });
  it('marge au-dessus des avertissements', async () => {
    api.avertissements.mockResolvedValue([{ message: 'Remise <forte>' }]);
    await demander({ marge });
    const { html } = confirmer.mock.calls[0][1];
    expect(html.indexOf('270,00')).toBeLessThan(html.indexOf('Remise &lt;forte&gt;'));
  });
  // T1223d, Q17 : la marge perdue est un point à vérifier, pas une simple couleur.
  it('marge négative ou nulle : point à vérifier, sans doubler MARGE_MIN', async () => {
    const points = async (m, serveur = []) => {
      confirmer.mockClear();
      api.avertissements.mockResolvedValue(serveur);
      await demander({ marge: m });
      return confirmer.mock.calls[0][1];
    };
    const negative = { marge: D('-12.5'), taux: D('-0.05') };
    expect(await points(negative)).toMatchObject({ titre: expect.stringContaining('1'), html: expect.stringContaining(texte('documents_btp.avertissements.marge_negative')) });
    expect((await points({ marge: D(0), taux: D(0) })).html).toContain(texte('documents_btp.avertissements.marge_nulle'));
    expect((await points({ marge: D(0), taux: null })).html).not.toContain('liste-avertissements');
    expect((await points({ ...negative, sansPa: 2 })).html).not.toContain('liste-avertissements');
    expect((await points(negative, [{ code: 'MARGE_MIN', message: 'Marge nette de -5 % sous le minimum' }])).html).not.toContain(texte('documents_btp.avertissements.marge_negative'));
  });
  it('contrôle indisponible : la marge est tout de même rappelée', async () => {
    api.avertissements.mockRejectedValue(new Error('hors ligne'));
    await demander({ marge });
    expect(confirmer).toHaveBeenCalledTimes(1);
  });
  it('sans marge : pas de fenêtre sans avertissement, avertissements seuls sinon', async () => {
    api.avertissements.mockResolvedValue([]);
    expect(await demander({ marge: margeAffichee(editeur({ origine: 12, transformee: true })) })).toBe(true);
    expect(await confirmerAvertissements(1, 'TRANSFORMER', 'Transformer')).toBe(true);
    expect(confirmer).not.toHaveBeenCalled();
    api.avertissements.mockResolvedValue([{ message: 'Validité dépassée' }]);
    await confirmerAvertissements(1, 'TRANSFORMER', 'Transformer');
    expect(confirmer.mock.calls[0][1].html).not.toContain('Marge nette');
  });
});
