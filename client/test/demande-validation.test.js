import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ACTION_DROIT } from '@logibtp/socle';
import { texte } from '@logibtp/socle/dictionnaire';
import { analyser } from '@logibtp/navigation';
import { controlerNote, LONGUEUR_OBJET, NATURE_NOTE } from '@logibtp/crm';

vi.mock('@logibtp/socle/ui', async (original) => ({ ...await original(), confirmer: vi.fn(async () => true) }));

const { confirmer } = await import('@logibtp/socle/ui');
const { api } = await import('../src/app/api.js');
const { PageDocument } = await import('../src/app/pages/document.js');
const { saisieDepuisAdresse, appliquerDemande, confierAuService, quiRecoit } = await import('../src/app/crm/crm.js');
const { etatNouvelIndice, urlDemandeValidation, proposerDemandeApresRefus } = await import('../src/app/documents/demande-validation.js');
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
    $: (s) => (s === '[data-valider-direct]' ? {} : boutons[/data-action="([^"]+)"/.exec(s)[1]]),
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

describe('« Nouvel indice » d\'une pièce validée (T1223d, Q10)', () => {
  const etat = ({ droits = [ACTION_DROIT.MODIFIER], type = {}, document = {}, enVigueur = true, ...options } = {}) =>
    etatNouvelIndice(page(options).app, { definition: { droits, type: { ...TYPE, ...type } }, document: { ...DOCUMENT, ent_verrouille: true, ...document }, enVigueur });
  it('avec le droit : dévalidation ; sans lui : demande', () => {
    expect(etat({ droits: [ACTION_DROIT.DEVALIDER] })).toEqual({ devalider: true, demander: false, active: false });
    expect(etat({ droits: [ACTION_DROIT.FORCER] }).devalider).toBe(true);
    expect(etat()).toEqual({ devalider: false, demander: true, active: true });
    expect(etat({ apiPerdue: true })).toEqual({ devalider: false, demander: true, active: false });
  });
  it.each([
    ['brouillon', { document: { ent_verrouille: false } }],
    ['pièce annulée ou remplacée', { enVigueur: false }],
    ['pièce comptable', { type: { tyd_numerotation_continue: true } }],
    ['CRM inactif', { crm: false }],
  ])('%s : aucune demande', (_, options) => {
    expect(etat(options)).toEqual({ devalider: false, demander: false, active: false });
  });
  it('note préremplie : objet propre, même chaîne', () => {
    const { requete } = analyser(urlDemandeValidation({ document: DOCUMENT, type: TYPE, totalHt: '10', nouvelIndice: true }));
    expect(espaces(requete.objet)).toBe('Nouvel indice demandé : Devis DV2026-00012, 10,00 € HT');
    expect(requete).toMatchObject({ type: 'VALIDATION', demande_document: '12' });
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
  it('la pièce est donnée à la note, qui demande au serveur à qui l’adresser (T1223d, lot 1.3)', () => {
    expect(requete().demande_document).toBe('12');
  });
  it('type inconnu ou retiré : sans type', () => {
    expect(saisieDepuisAdresse({ type: 'INCONNU' }, ctx).tno_id).toBeNull();
    expect(saisieDepuisAdresse({ type: 'VALIDATION' }, { ...ctx, types: [{ id: 5, code: 'VALIDATION', actif: false }] }).tno_id).toBeNull();
  });
});

describe('destinataires proposés par le serveur (T1223d, lot 1.3)', () => {
  const saisie = () => ({ srv_id: 3, responsable_id: null, destinataires: [] });
  const paul = { id: 21, libelle: 'Paul Roux' };
  const lea = { id: 30, libelle: 'Léa Blanc' };

  it('responsable qui peut valider : la tâche lui est confiée, sans autre destinataire', () => {
    const d = { srv_id: 8, responsable: paul, destinataires: [], en_cours: null };
    expect(appliquerDemande(saisie(), d)).toEqual({ srv_id: 8, responsable_id: 21, destinataires: [] });
    expect(quiRecoit(d)).toBe(texte('crm_btp.note.demande.responsable', { responsable: 'Paul Roux' }));
  });
  it('responsable qui ne peut pas valider : les valideurs en plus, nommés', () => {
    const d = { srv_id: 8, responsable: paul, destinataires: [lea], en_cours: null };
    expect(appliquerDemande(saisie(), d)).toEqual({ srv_id: 8, responsable_id: 21, destinataires: [30] });
    expect(quiRecoit(d)).toBe(texte('crm_btp.note.demande.responsable_et', { responsable: 'Paul Roux', noms: 'Léa Blanc' }));
  });
  it('aucun responsable : tous les valideurs, et la note est complète', () => {
    const d = { srv_id: 8, responsable: null, destinataires: [paul, lea], en_cours: null };
    const s = appliquerDemande(saisie(), d);
    expect(s).toEqual({ srv_id: 8, responsable_id: null, destinataires: [21, 30] });
    expect(quiRecoit(d)).toBe(texte('crm_btp.note.demande.valideurs', { noms: 'Paul Roux, Léa Blanc' }));
    expect(controlerNote({ nature: NATURE_NOTE.TACHE, etat: 'A_FAIRE', objet: 'x', echeance: '2026-12-26T10:00:00Z', ...s })).toEqual([]);
  });
  it('personne ne peut valider : dit, service de la note gardé', () => {
    const d = { srv_id: null, responsable: null, destinataires: [], en_cours: null };
    expect(appliquerDemande(saisie(), d).srv_id).toBe(3);
    expect(quiRecoit(d)).toBe(texte('crm_btp.note.demande.personne'));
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

describe('tâche confiée à un service (T1223d, plan 6, Q3)', () => {
  const tache = (v = {}) => ({ nature: NATURE_NOTE.TACHE, srv_id: 3, responsable_id: 7, ...v });
  it("le responsable posé d'office est retiré : la tâche est à prendre par le service", () => {
    const n = tache();
    expect(confierAuService(n, { parDefaut: 7 })).toBe(true);
    expect(n.responsable_id).toBeNull();
  });
  it('responsable choisi à la main, service retiré ou autre nature : inchangé', () => {
    for (const [n, parDefaut] of [[tache(), null], [tache({ responsable_id: 9 }), 7], [tache({ srv_id: null }), 7], [tache({ nature: NATURE_NOTE.ACTION }), 7]]) {
      const avant = n.responsable_id;
      expect(confierAuService(n, { parDefaut })).toBe(false);
      expect(n.responsable_id).toBe(avant);
    }
  });
});
