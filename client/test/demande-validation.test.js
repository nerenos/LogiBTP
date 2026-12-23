import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ACTION_DROIT } from '@logibtp/socle';
import { texte } from '@logibtp/socle/dictionnaire';
import { analyser } from '@logibtp/navigation';
import { controlerNote, LONGUEUR_OBJET, NATURE_NOTE } from '@logibtp/crm';

vi.mock('@logibtp/socle/ui', async (original) => ({ ...await original(), confirmer: vi.fn(async () => true) }));

const { confirmer } = await import('@logibtp/socle/ui');
const { api } = await import('../src/app/api.js');
const { PageDocument } = await import('../src/app/pages/document.js');
const { saisieDepuisAdresse } = await import('../src/app/crm/crm.js');
const { urlDemandeValidation, proposerDemandeApresRefus } = await import('../src/app/documents/demande-validation.js');
const { ERREUR_RECEPTION } = await import('../src/app/codes.js');

const TYPE = { tyd_code: 'V_DEVIS', tyd_famille: 'V', tyd_libelle: 'Devis' };
const DOCUMENT = { ent_id: 12, ent_groupe_id: 10, ent_numero: 'DV2026-00012', ent_srv_id: 3, ent_precision_montant: 2 };
const espaces = (t) => t.replace(/[\u00a0\u202f]/g, ' ');

/** Page réduite à ce que lisent « Valider » et « Demander la validation ». */
function page({ droits = [ACTION_DROIT.MODIFIER], type = {}, regles = {}, document = {}, crm = true, creer = true, apiPerdue = false, modifiable = true, modifiee = false, attente = null } = {}) {
  const boutons = { valider: {}, 'demander-validation': {} };
  const p = Object.create(PageDocument.prototype);
  Object.defineProperty(p, 'modifiee', { value: modifiee, writable: true });
  Object.assign(p, {
    app: {
      apiPerdue, message: vi.fn(), naviguer: vi.fn(), moduleActif: (m) => m !== 'crm' || crm,
      peut: (noeud, action) => noeud !== 'crm' || action !== ACTION_DROIT.CREER || creer,
    },
    editeur: { definition: { type: { ...TYPE, ...type }, regles, droits }, saisie: { document: { ...DOCUMENT, ...document } }, resultat: { document: { ent_total_ht: '1234.5' } } },
    pieceModifiable: modifiable, attente, boutons,
    enregistrer: vi.fn(async () => { p.modifiee = false; p.attente = null; }),
    $: (s) => boutons[/data-action="([^"]+)"/.exec(s)[1]],
  });
  return p;
}
const rendu = (options) => {
  const p = page(options);
  p.rendreValidation();
  return { valider: p.boutons.valider, demander: p.boutons['demander-validation'] };
};

beforeEach(() => { vi.clearAllMocks(); });

describe('boutons de la validation', () => {
  it('avec le droit de valider : « Valider » seul', () => {
    const { valider, demander } = rendu({ droits: [ACTION_DROIT.VALIDER] });
    expect(valider).toMatchObject({ hidden: false, disabled: false, textContent: texte('document_btp.page.actions.valider') });
    expect(demander.hidden).toBe(true);
  });
  it.each([['ordre', 'E'], ['achat', 'A'], ['pièce de stock', 'S'], ['sous-traitance', 'T']])('%s : « Valider » reste avec le droit', (_, famille) => {
    expect(rendu({ droits: [ACTION_DROIT.VALIDER], type: { tyd_famille: famille } }).valider.hidden).toBe(false);
  });
  it('définition en cache sans droits : « Valider » reste', () => {
    const p = page();
    delete p.editeur.definition.droits;
    p.rendreValidation();
    expect(p.boutons.valider.hidden).toBe(false);
    expect(p.boutons['demander-validation'].hidden).toBe(true);
  });
  it('sans le droit : la demande prend la place de « Valider »', () => {
    const { valider, demander } = rendu();
    expect(valider.hidden).toBe(true);
    expect(demander).toMatchObject({ hidden: false, disabled: false, title: texte('document_btp.page.actions.demander_validation_aide') });
  });
  it('règle APPROBATION : « Approuver » avec le droit, remplacé sans lui', () => {
    const regles = { APPROBATION: true };
    expect(rendu({ regles, droits: [ACTION_DROIT.VALIDER] }).valider).toMatchObject({ hidden: false, textContent: texte('document_btp.page.actions.approuver') });
    const { valider, demander } = rendu({ regles });
    expect([valider.hidden, demander.hidden]).toEqual([true, false]);
  });
  it.each([
    ['CRM inactif', { crm: false }],
    ['sans le droit de créer une note', { creer: false }],
    ['pièce créée hors ligne', { document: { ent_id: -5 } }],
    ['pièce non modifiable', { modifiable: false }],
  ])('%s : ni « Valider » ni demande', async (_, options) => {
    const { valider, demander } = rendu(options);
    expect([valider.hidden, demander.hidden]).toEqual([true, true]);
    const p = page(options);
    await p.demanderValidation();
    expect(p.app.naviguer).not.toHaveBeenCalled();
  });
  it('serveur injoignable : demande désactivée, avec son explication', async () => {
    expect(rendu({ apiPerdue: true }).demander).toMatchObject({ hidden: false, disabled: true, title: texte('document_btp.page.demande_validation.hors_ligne') });
    const p = page({ apiPerdue: true });
    await p.demanderValidation();
    expect(p.app.naviguer).not.toHaveBeenCalled();
  });
});

describe('actions', () => {
  it('valider() sans le droit (raccourci personnalisé) : refusé avant toute action', async () => {
    const valider = vi.spyOn(api, 'valider');
    const p = page({ modifiee: true });
    await p.valider();
    expect(p.app.message).toHaveBeenCalledWith(texte('document_btp.page.demande_validation.sans_droit'), 'avertissement');
    expect(confirmer).not.toHaveBeenCalled();
    expect(p.enregistrer).not.toHaveBeenCalled();
    expect(valider).not.toHaveBeenCalled();
  });
  it('pièce enregistrée : note ouverte sans rien demander', async () => {
    const p = page();
    await p.demanderValidation();
    expect(confirmer).not.toHaveBeenCalled();
    expect(p.app.naviguer).toHaveBeenCalledWith(expect.stringMatching(/^\/crm\/note\/nouveau\?/), { nouvelleFenetre: true });
  });
  it.each([['modifications en cours', { modifiee: true }], ['saisie gardée sur ce poste', { attente: { id: 12 } }]])('%s : enregistrement proposé d\'abord', async (_, options) => {
    const p = page(options);
    await p.demanderValidation();
    expect(p.enregistrer).toHaveBeenCalledTimes(1);
    expect(p.app.naviguer).toHaveBeenCalledTimes(1);

    confirmer.mockResolvedValueOnce(false);
    const refus = page(options);
    await refus.demanderValidation();
    expect(refus.enregistrer).not.toHaveBeenCalled();
    expect(refus.app.naviguer).not.toHaveBeenCalled();
  });
  it('serveur perdu pendant l\'enregistrement : pas de note', async () => {
    const p = page({ modifiee: true });
    p.enregistrer.mockImplementation(async () => { p.modifiee = false; p.attente = { id: 12 }; });
    await p.demanderValidation();
    expect(p.app.naviguer).not.toHaveBeenCalled();
    expect(p.app.message).toHaveBeenCalledWith(texte('document_btp.page.demande_validation.hors_ligne'), 'avertissement');
  });
});

describe('note préremplie', () => {
  const maintenant = new Date('2026-12-23T10:00:00Z');
  const ctx = { individu_id: 7, tous_services: [{ id: 3 }, { id: 4, responsable_id: 21 }], types: [{ id: 5, code: 'VALIDATION' }, { id: 6, code: 'NOTE' }] };
  const requete = (document = {}, type = {}) => analyser(urlDemandeValidation({ document: { ...DOCUMENT, ...document }, type: { ...TYPE, ...type }, totalHt: '1234.5' }, maintenant)).requete;
  const saisie = (...a) => saisieDepuisAdresse(requete(...a), ctx);

  it('tâche à prendre par le service de la pièce, rattachée à son groupe d\'indices, à deux jours', () => {
    const s = saisie();
    expect(s).toMatchObject({
      nature: NATURE_NOTE.TACHE, tno_id: 5, srv_id: 3, responsable_id: null, liens: [{ type_element: 'document', id_element: '10', principal: true }],
    });
    expect(espaces(s.objet)).toBe('Validation demandée : Devis DV2026-00012, 1 234,50 € HT');
    expect(new Date(s.echeance) - maintenant).toBe(2 * 86400000);
    expect(controlerNote(s)).toEqual([]);
  });
  it('sans groupe : la pièce ; sans service : à choisir avant d\'enregistrer', () => {
    const s = saisie({ ent_groupe_id: null, ent_srv_id: null });
    expect(s.liens[0].id_element).toBe('12');
    expect([s.srv_id, s.responsable_id]).toEqual([null, null]);
    expect(controlerNote(s)).toEqual(['NOTE_RESPONSABLE']);
  });
  it('objet limité à la longueur de la colonne', () => {
    expect(saisie({}, { tyd_libelle: 'x'.repeat(300) }).objet).toHaveLength(LONGUEUR_OBJET);
    expect(saisieDepuisAdresse({ objet: 'x'.repeat(300) }, ctx).objet).toHaveLength(LONGUEUR_OBJET);
  });
  it('service inactif et échéance illisible ignorés', () => {
    expect(saisieDepuisAdresse({ srv: '99', echeance: 'demain' }, ctx)).toMatchObject({ srv_id: null, echeance: null });
  });
  it('adresse sans `a_prendre` : une tâche garde son auteur comme responsable', () => {
    expect(saisieDepuisAdresse({ nature: NATURE_NOTE.TACHE }, ctx).responsable_id).toBe(7);
    expect(saisieDepuisAdresse({}, ctx)).toMatchObject({ nature: NATURE_NOTE.ACTION, responsable_id: null, objet: '', srv_id: null, echeance: null });
  });
  it('service avec un responsable : la demande lui est confiée (T1223a, lot 8)', () => {
    expect(saisie({ ent_srv_id: 4 })).toMatchObject({ tno_id: 5, srv_id: 4, responsable_id: 21 });
  });
  it('type inconnu ou retiré : sans type', () => {
    expect(saisieDepuisAdresse({ type: 'INCONNU' }, ctx).tno_id).toBeNull();
    expect(saisieDepuisAdresse({ type: 'VALIDATION' }, { ...ctx, types: [{ id: 5, code: 'VALIDATION', actif: false }] }).tno_id).toBeNull();
  });
});

describe('pièce sans service : service du demandeur (T1223c, lot 10)', () => {
  const services = [{ id: 1, responsable_id: 30 }, { id: 8, parent_id: 1, responsable_id: 7 }];
  const logistique = { id: 8, libelle: 'Logistique', responsable_id: 21 };
  const ctx = (mes, plus = {}) => ({ individu_id: 7, services: mes, tous_services: [{ id: 3, responsable_id: 40 }, ...mes], types: [], ...plus });
  const saisie = (c, document = { ent_srv_id: null }, refs = services) => {
    const { requete } = analyser(urlDemandeValidation({ document: { ...DOCUMENT, ...document }, type: TYPE, totalHt: '10' }));
    return saisieDepuisAdresse(requete, c, refs);
  };
  const proposes = (...a) => { const s = saisie(...a); return [s.srv_id, s.responsable_id]; };

  it('réception d’une magasinière : son service et le responsable de celui-ci', () => {
    expect(proposes(ctx([logistique]))).toEqual([8, 21]);
  });
  it('plusieurs services : le premier par libellé', () => {
    expect(proposes(ctx([logistique, { id: 9, libelle: 'Études', responsable_id: 22 }]))).toEqual([9, 22]);
  });
  it('demandeur responsable de son service : responsable du service parent', () => {
    expect(proposes(ctx([{ ...logistique, responsable_id: 7 }]))).toEqual([8, 30]);
  });
  it('sans parent connu, ou parent au même responsable : à prendre par le service', () => {
    const mien = ctx([{ ...logistique, responsable_id: 7 }]);
    expect(proposes(mien, undefined, [])).toEqual([8, null]);
    expect(proposes(mien, undefined, [{ id: 1, responsable_id: 7 }, services[1]])).toEqual([8, null]);
  });
  it('demandeur sans service : note à compléter', () => {
    expect(proposes(ctx([]))).toEqual([null, null]);
  });
  it('pièce d’exécution : son service est gardé', () => {
    expect(proposes(ctx([logistique]), { ent_srv_id: 3 })).toEqual([3, 40]);
  });
});

describe('transformer un brouillon (T1223a, lot 8)', () => {
  const brouillon = (options) => {
    const p = page(options);
    p.app.publier = vi.fn();
    p.demanderValidation = vi.fn();
    return p;
  };
  it('sans le droit de valider : la demande de validation est proposée', async () => {
    const transformer = vi.spyOn(api, 'transformer');
    const p = brouillon();
    await p.transformer();
    expect(confirmer).toHaveBeenCalledWith(texte('document_btp.page.transformer_brouillon.demander', { type: 'Devis' }), expect.any(Object));
    expect(p.demanderValidation).toHaveBeenCalledTimes(1);
    expect(transformer).not.toHaveBeenCalled();
    confirmer.mockResolvedValueOnce(false);
    const refus = brouillon();
    await refus.transformer();
    expect(refus.demanderValidation).not.toHaveBeenCalled();
  });
  it('avec le droit : valider d\'abord ; sans CRM : ce qui manque est nommé', async () => {
    const p = brouillon({ droits: [ACTION_DROIT.VALIDER] });
    await p.transformer();
    expect(p.app.message).toHaveBeenCalledWith(texte('document_btp.page.transformer_brouillon.valider'), 'avertissement');
    const q = brouillon({ crm: false });
    await q.transformer();
    expect(q.app.message).toHaveBeenCalledWith(texte('document_btp.page.transformer_brouillon.sans_droit', { type: 'Devis' }), 'avertissement');
    expect(confirmer).not.toHaveBeenCalled();
  });
});

describe('réception au-delà de la commande (T1223c, lot 6)', () => {
  const refus = { code: ERREUR_RECEPTION.DEPASSEE_MAGASINIER, message: 'Réception au-delà de la commande' };
  const piece = { document: DOCUMENT, type: TYPE, totalHt: '10' };
  beforeEach(() => confirmer.mockClear());

  it('propose la demande préremplie', async () => {
    const { app } = page();
    expect(await proposerDemandeApresRefus(app, refus, piece)).toBe(true);
    expect(confirmer).toHaveBeenCalledOnce();
    expect(app.naviguer).toHaveBeenCalledWith(expect.stringContaining('/crm/note/nouveau'), { nouvelleFenetre: true });
  });

  it('laisse un autre refus, ou un compte sans CRM, à l’affichage de l’erreur', async () => {
    expect(await proposerDemandeApresRefus(page().app, { code: 'ACCES_REFUSE' }, piece)).toBe(false);
    expect(await proposerDemandeApresRefus(page({ crm: false }).app, refus, piece)).toBe(false);
    expect(confirmer).not.toHaveBeenCalled();
  });
});
