// Campagne T1231a, lot 6 : règlement daté d'avance (M5), situation facturée en brouillon (M7), client et adresse du
// projet (M9), « Nouveau » d'une liste filtrée (M17), PA non saisi (M20).

import { describe, it, expect, vi } from 'vitest';
import { texte } from '@logibtp/socle/dictionnaire';

vi.mock('../src/app/api.js', () => ({ api: {} }));
const { confirmerDateReglement } = await import('../src/app/documents/date-reglement.js');
const { facturationSituation, rattachementDemande } = await import('../src/app/structure/structure.js');
const { mentionFacturation } = await import('../src/app/fiches/fiche-structure.js');
const { PanneauxBtp } = await import('../src/app/panneaux-btp.js');
const { EditeurDevisBtp } = await import('../src/app/editeur-btp.js');
const { FiltreRattachement } = await import('../src/app/structure/filtre-rattachement.js');
const { creationType } = await import('../src/app/pages/liste.js');
const { calculerDocument } = await import('../src/calcul/index.js');

describe('M5 : règlement daté après aujourd’hui', () => {
  const jour = '2026-12-31';
  it('demande confirmation en citant la date, sans jamais refuser', async () => {
    const demandes = [];
    const demander = (accord) => async (m) => { demandes.push(m); return accord; };
    expect(await confirmerDateReglement('2027-12-31', { jour, demander: demander(true) })).toBe(true);
    expect(await confirmerDateReglement('2027-01-01', { jour, demander: demander(false) })).toBe(false);
    expect(demandes[0]).toContain('31/12/2027');
  });
  it('ne demande rien jusqu’à aujourd’hui, ni sans date', async () => {
    const demander = vi.fn();
    for (const date of [jour, '2026-01-01', null, '']) expect(await confirmerDateReglement(date, { jour, demander })).toBe(true);
    expect(demander).not.toHaveBeenCalled();
  });
});

describe('M7 : situation et sa facture', () => {
  const lien = (x) => `<a href="/document/${x.ent_id}">${x.numero ?? `#${x.ent_id}`}</a>`;
  it('facture en brouillon : annoncée avec son lien, « Facturer » masqué', () => {
    const x = { valide: true, facturee: false, facture_brouillon: { ent_id: 9, numero: null } };
    expect(facturationSituation(x).facturable).toBe(false);
    expect(mentionFacturation(x, lien)).toContain(`${texte('fiches_btp.structure.gestion.facture_brouillon')} <a href="/document/9">#9</a>`);
  });
  it('facture validée : « facturée » ; sans facture : « Facturer » proposé sur une situation validée', () => {
    expect(mentionFacturation({ valide: true, facturee: true, facture_brouillon: null }, lien)).toContain(texte('fiches_btp.structure.gestion.facturee'));
    expect(facturationSituation({ valide: true, facturee: true }).facturable).toBe(false);
    expect(facturationSituation({ valide: true, facturee: false }).facturable).toBe(true);
    expect(facturationSituation({ valide: false, facturee: false }).facturable).toBe(false);
  });
});

const projet = { id: 4, code: 'PRJ-1', libelle: 'Maison', tiers_id: 55, adresse: '3 rue des Lilas', code_postal: '69000', ville: 'Lyon' };

function panneaux(document, { famille = 'V', lignes = [] } = {}) {
  const p = Object.create(PanneauxBtp.prototype);
  const saisie = { document, lignes };
  p.structure = { projets: [projet] };
  p.editeur = { saisie, definition: { type: { tyd_famille: famille } }, magasin: { lectureSeule: false, modifier: (f) => f(saisie) } };
  p.suivreTiers = async () => {};
  return p;
}

describe('M9 : client et adresse du projet', () => {
  it('pièce de vente sans client : client puis adresse du projet', () => {
    const p = panneaux({ ent_projet_id: 4 });
    p.appliquerProjet();
    const d = p.editeur.saisie.document;
    expect(d.ent_tiers_id).toBe(55);
    expect(d.ent_intervenants).toMatchObject([{ fonction: 'CLIENT', per_id: 55 }]);
    expect(d.ent_adresse_livraison).toMatchObject({ origine: 'LIBRE', adresse: { ligne1: '3 rue des Lilas', code_postal: '69000', ville: 'Lyon' } });
  });
  it('rien de saisi n’est remplacé', () => {
    const adresse = { origine: 'LIBRE', adresse: { ligne1: 'ailleurs' } };
    const p = panneaux({ ent_projet_id: 4, ent_tiers_id: 12, ent_adresse_livraison: adresse });
    p.appliquerProjet();
    expect(p.editeur.saisie.document).toEqual({ ent_projet_id: 4, ent_tiers_id: 12, ent_adresse_livraison: adresse });
  });
  it('pas pour les achats ; chantier rattaché : son adresse, pas celle du projet', () => {
    const achat = panneaux({ ent_projet_id: 4 }, { famille: 'A' });
    achat.appliquerProjet();
    expect(achat.editeur.saisie.document).toEqual({ ent_projet_id: 4 });
    const avecChantier = panneaux({ ent_projet_id: 4, ent_chantier_id: 2 });
    avecChantier.appliquerProjet();
    expect(avecChantier.editeur.saisie.document.ent_tiers_id).toBe(55);
    expect(avecChantier.editeur.saisie.document.ent_adresse_livraison).toBeUndefined();
  });
});

describe('M17 : « Nouveau » d’une liste filtrée', () => {
  const refs = { chantiers: [{ id: 2, aff_id: 7, prj_id: 4, code: 'CH-1' }], marches: [{ id: 3, cha_id: 2 }] };
  it('le filtre appliqué est transmis à la nouvelle pièce', () => {
    const filtre = new FiltreRattachement({ classList: { add: () => {} } }, { liste: {}, refs });
    filtre.filtresPour('documents', [], { chantier: 'CH-1' });
    expect(filtre.rattachement()).toEqual({ chantier: 2 });
    const urls = [];
    creationType({ code: 'V_DEVIS', libelle: 'Devis' }, { naviguer: (u) => urls.push(u) }, () => filtre.rattachement()).action();
    creationType({ code: 'V_DEVIS', libelle: 'Devis' }, { naviguer: (u) => urls.push(u) }).action();
    expect(urls).toEqual(['/document/nouveau?type=V_DEVIS&chantier=2', '/document/nouveau?type=V_DEVIS']);
  });
  it('la page document l’applique comme un rattachement saisi', () => {
    expect(rattachementDemande({ type: 'V_DEVIS', chantier: '2' }, {}, refs)).toMatchObject({ ent_chantier_id: 2, ent_affaire_id: 7, ent_projet_id: 4 });
    expect(rattachementDemande({ projet: '4' }, {}, refs)).toMatchObject({ ent_projet_id: 4, ent_chantier_id: null });
    expect(rattachementDemande({ marche: '3' }, {}, refs)).toMatchObject({ ent_marche_id: 3, ent_chantier_id: 2 });
    expect(rattachementDemande({ type: 'V_DEVIS' }, {}, refs)).toBeNull();
  });
});

describe('M20 : PA non saisi', () => {
  const ligne = (plus) => ({ lig_id: 1, lig_tyl_id: 3, lig_ordre: 1, lig_qte: 2, lig_qte_type: 'A', lig_coef_fg: 1, lig_coef_benef: 1, ...plus });

  function editeur(saisie) {
    const ed = Object.create(EditeurDevisBtp.prototype);
    const { lignes } = calculerDocument({ document: {}, lignes: [saisie], metres: [], variables: [] });
    Object.assign(ed, { estCompose: () => false, ecartLigne: () => null, composanteEnEcart: () => false });
    return { ed, r: { item: saisie, calcule: lignes[0] } };
  }

  it('PV imposé sans PA : cellule vide avec explication, valeurs calculées inchangées', () => {
    const { ed, r } = editeur(ligne({ lig_pv: 420, lig_pv_fixe: true, lig_pa: null }));
    expect(Number(r.calcule.lig_pa)).toBe(420);
    expect(ed.valeurPa(r)).toBe('');
    expect(ed.titrePa(r)).toBe(texte('document_btp.editeur.pa_non_saisi'));
  });
  it('pièce rechargée (PA enregistré égal au PV) : toujours vide ; PA saisi ensuite : affiché', () => {
    const relue = editeur(ligne({ lig_pv: 420, lig_pv_fixe: true, lig_pa: 420 }));
    expect(relue.ed.valeurPa(relue.r)).toBe('');
    const saisie = editeur(ligne({ lig_pv: 420, lig_pv_fixe: true, lig_pa: 300 }));
    expect(saisie.ed.valeurPa(saisie.r)).toBe('300,00');
    expect(saisie.ed.titrePaAbsent(saisie.r)).toBe('');
  });
});

describe('M20 : cellule PA de la grille', () => {
  it('saisie ouverte sur une cellule vide, puis PA pris en compte', () => {
    const l = { lig_id: 1, lig_tyl_id: 3, lig_ordre: 1, lig_qte: 2, lig_qte_type: 'A', lig_pv: 420, lig_pv_fixe: true, lig_pa: 420, lig_coef_fg: 1, lig_coef_benef: 1 };
    const saisie = { document: {}, lignes: [l], metres: [], variables: [] };
    const ed = Object.create(EditeurDevisBtp.prototype);
    const modifs = [];
    Object.assign(ed, {
      definition: { type: { tyd_famille: 'V' }, unites: [], taux_tva: [], droits: [] }, natures: [], comptes: [], chantiers: [],
      magasin: { saisie, lectureSeule: false }, regles: { estLigneDePrix: () => true },
      modifierLigne: (...a) => modifs.push(a), estCompose: () => false, calculee: () => calculerDocument(saisie).lignes[0],
    });
    Object.defineProperty(ed, 'saisie', { get: () => saisie });
    const pa = ed.colonnes().find((c) => c.cle === 'pa');
    expect(pa.editable(l)).toBe(true);
    expect(pa.champ({ item: l })).toBe('lig_pa');
    expect(pa.lire(l)).toBe('');
    l.lig_pa = 300;
    expect(pa.lire(l)).toBe('300');
  });
});
