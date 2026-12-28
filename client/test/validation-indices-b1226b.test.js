// Campagne B1226B, lot 6 : versions remplacées, statut de l'avoir, création différée du marché, indices, liens.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STATUT_DOCUMENT } from '@logibtp/document';
import { texte } from '@logibtp/socle/dictionnaire';
import { confirmerVersionRemplacee, rendreMentionEnvoi, statutsAffiches, versionRemplacee } from '../src/app/documents/indices.js';
import { creationDifferee } from '../src/app/structure/marche-commande.js';
import { indicesHtml, lienPieceLiee, ligneChangee } from '../src/app/documents/tracabilite.js';
import { envoiFeHtml } from '../src/app/documents/envoi-fe.js';
import { VUES_LISTE } from '../src/app/vues-liste.js';

const I = (cle, p) => texte(`document_btp.page.indices.${cle}`, p);

describe('version remplacée par un nouvel indice', () => {
  const piece = { ent_id: 5, ent_verrouille: true, ent_is_reference: false, ent_std_id: 2, ent_numero: 'ST-1', ent_indice: 'A' };
  it('REMPLACE, ou validée et plus de référence ; ni brouillon, ni annulée', () => {
    expect(versionRemplacee(piece, 'VALIDE')).toBe(true);
    expect(versionRemplacee({ ...piece, ent_is_reference: true }, STATUT_DOCUMENT.REMPLACE)).toBe(true);
    expect(versionRemplacee({ ...piece, ent_is_reference: true }, 'VALIDE')).toBe(false);
    expect(versionRemplacee({ ...piece, ent_verrouille: false }, 'BROUILLON')).toBe(false);
    expect(versionRemplacee(piece, 'ANNULE')).toBe(false);
  });

  it('impression et courriel : confirmation, seulement pour une version remplacée', async () => {
    const confirmer = vi.fn(async () => false);
    expect(await confirmerVersionRemplacee({ document: piece, statut: 'VALIDE', action: 'edition', confirmer })).toBe(false);
    expect(confirmer).toHaveBeenCalledWith(I('edition', { numero: 'ST-1', indice: 'A' }));
    expect(await confirmerVersionRemplacee({ document: { ...piece, ent_is_reference: true }, statut: 'VALIDE', action: 'edition', confirmer })).toBe(true);
    expect(confirmer).toHaveBeenCalledOnce();
  });

  it('statut affiché : « Remplacé », « Avoir d\'annulation » ; les autres statuts et le code restent', () => {
    const statuts = [{ std_id: 2, std_code: 'VALIDE', std_libelle: 'Validé' }, { std_id: 3, std_code: 'ANNULE', std_libelle: 'Annulé' }];
    expect(statutsAffiches(statuts, piece).map((s) => [s.std_code, s.std_libelle])).toEqual([['VALIDE', I('statut_remplace')], ['ANNULE', 'Annulé']]);
    const avoir = { ...piece, ent_is_reference: true, ent_std_id: 3, ent_nature_avoir: 'ANNULATION' };
    expect(statutsAffiches(statuts, avoir)[1].std_libelle).toBe(I('statut_avoir'));
    expect(statutsAffiches(statuts, { ...avoir, ent_nature_avoir: null })).toEqual(statuts);
    // B1227B-M1 : même état que la liste.
    expect(statutsAffiches(statuts, { ...piece, ent_is_reference: true }, 'LIVREE_PARTIEL')[0].std_libelle).toBe('Livrée en partie');
    expect(statutsAffiches(statuts, { ...piece, ent_is_reference: true }, 'VALIDE')).toEqual(statuts);
  });

  it('totaux des listes de factures sans les versions remplacées', () => {
    const vue = VUES_LISTE.find((v) => v.definition.theme === 'factures');
    expect(vue.definition.colonnes.find((c) => c.code === 'total_ht').total_filtres).toEqual([{ colonne: 'etat', op: '<>', valeur: 'REMPLACE' }]);
  });

  it('situations : montants cumulés, aucun total (B1227A-M4) ; factures : indicateurs de l\'échu (B1227A-M6)', () => {
    const vue = (theme) => VUES_LISTE.find((v) => v.definition.theme === theme).definition;
    expect(vue('situations').colonnes.filter((c) => c.total)).toEqual([]);
    for (const t of ['factures', 'achats_factures', 'st_factures']) {
      expect(vue(t).indicateurs.map((i) => i.code)).toEqual(['echu', 'echu_30', 'echu_60', 'echu_plus']);
      expect(vue(t).colonnes.map((c) => c.code)).toEqual(expect.arrayContaining(['reste_du', 'echeance', 'retard_jours']));
    }
  });
});

describe('mention « aucun courriel envoyé »', () => {
  let page; let zone;
  beforeEach(() => { page = { editeur: { saisie: { document: { ent_id: 5, ent_version: 1 } } } }; zone = { hidden: false, innerHTML: '' }; });
  const rendre = (o) => rendreMentionEnvoi(page, { zone, statut: 'ENVOYE', moduleActif: true, envois: async () => [], ...o });
  it('pièce « Envoyé » sans courriel ni facture électronique', async () => {
    await rendre({});
    expect(zone.hidden).toBe(false);
    expect(zone.innerHTML).toContain('data-jamais-envoyee');
  });
  it.each([
    ['courriel envoyé', { envois: async () => [{ id: 1 }] }], ['courriels illisibles', { envois: async () => { throw new Error('403'); } }],
    ['facture électronique partie', { envoyeeFe: async () => true }], ['autre statut', { statut: 'VALIDE' }],
  ])('rien : %s', async (_, o) => { await rendre(o); expect(zone.hidden).toBe(true); });
});

describe('chantier et marché créés après la dernière confirmation', () => {
  it('rien avant creer() ; puis chantier, puis marché sur ce chantier', async () => {
    const creerChantier = vi.fn(async () => ({ id: 40 }));
    const creerMarche = vi.fn(async () => ({ id: 50 }));
    const d = creationDifferee({ creerChantier, creerMarche });
    const cha = await d.creerChantier({ libelle: 'C' });
    await d.creerMarche({ libelle: 'M', cha_id: cha.id });
    expect(creerChantier).not.toHaveBeenCalled();
    expect(creerMarche).not.toHaveBeenCalled();
    expect(await d.creer()).toBe(50);
    expect(creerMarche).toHaveBeenCalledWith({ libelle: 'M', cha_id: 40 });
  });
  it('chantier existant : marché seul', async () => {
    const creerChantier = vi.fn();
    const creerMarche = vi.fn(async () => ({ id: 51 }));
    const d = creationDifferee({ creerChantier, creerMarche });
    await d.creerMarche({ cha_id: 7 });
    expect(await d.creer()).toBe(51);
    expect(creerChantier).not.toHaveBeenCalled();
    expect(creerMarche).toHaveBeenCalledWith({ cha_id: 7 });
  });
});

describe('suivi : indices et pièces liées', () => {
  const l = (o) => ({ numero: '1.2', code: 'B', libelle: 'Béton', qte: 10, pu: 5, montant_ht: 50, ...o });
  it('motif et lignes changées, lien vers les autres indices', () => {
    const html = indicesHtml([
      { ent_id: 1, indice: 'A', statut: 'Remplacé', date: '2026-12-01', reference: false, courant: false, total_ht: 50, motif: null, lignes: [], autres_changements: 0 },
      { ent_id: 2, indice: 'B', statut: 'Brouillon', date: '2026-12-02', reference: true, courant: true, total_ht: 60, motif: 'Quantité <fausse>',
        lignes: [{ avant: l(), apres: l({ qte: 12, montant_ht: 60 }) }], autres_changements: 0 },
    ]);
    expect([...html.matchAll(/data-document="(\d+)"/g)].map((m) => m[1])).toEqual(['1']);
    expect(html).toContain('Quantité &lt;fausse&gt;');
    expect(html.match(/<details>.*<\/details>/s)[0].match(/<li>/g)).toHaveLength(1);
    expect(indicesHtml([])).toBe('');
  });
  it('ligne ajoutée, retirée, modifiée', () => {
    expect(ligneChangee({ avant: null, apres: l() })).toContain('1.2 Béton');
    expect(ligneChangee({ avant: l(), apres: null })).not.toBe(ligneChangee({ avant: null, apres: l() }));
    const t = ligneChangee({ avant: l(), apres: l({ qte: 12 }) });
    expect(t).toContain('12');
    expect(t).not.toContain(texte('documents_btp.tracabilite.indices.prix', { avant: '5,00', apres: '5,00' }));
  });
  it('facture annulée, avoir et facture de remplacement dans les deux sens', () => {
    expect(lienPieceLiee({ lien: 'COPIE' }, { cible: true, statutPiece: 'ANNULE' })).toBe('REMPLACEE_PAR');
    expect(lienPieceLiee({ lien: 'COPIE', statut_code: 'ANNULE' }, { cible: false, statutPiece: 'BROUILLON' })).toBe('REMPLACE');
    expect(lienPieceLiee({ lien: 'COPIE', statut_code: 'VALIDE' }, { cible: true, statutPiece: 'VALIDE' })).toBe('COPIE');
    expect(lienPieceLiee({ lien: 'ANNULATION' }, { cible: true })).toBe('ANNULATION');
    expect(lienPieceLiee({ lien: 'ANNULATION' }, { cible: false })).toBe('FACTURE_ANNULEE');
  });
});

describe('facture électronique après la validation', () => {
  const etat = { applicable: true, pastille: 'A_EMETTRE', etat: 'A_EMETTRE', emettable: true };
  it('envoi suivi : « envoi en cours », sans « Émettre »', () => {
    const html = envoiFeHtml(etat, { peutModifier: true, enCours: true });
    expect(html).toContain(texte('document_btp.page.envoi_fe.en_cours'));
    expect(html).not.toContain('data-action-fe="emettre"');
    expect(envoiFeHtml(etat, { peutModifier: true })).toContain('data-action-fe="emettre"');
  });
  it('numéro d\'engagement : signalé et complétable tant que la facture n\'est pas partie', () => {
    const e = { ...etat, pastille: 'ERREUR', etat: 'ECHEC', engagement_modifiable: true, engagement_manquant: true };
    expect(envoiFeHtml(e, { peutModifier: true })).toContain('data-action-fe="engagement"');
    expect(envoiFeHtml(e, { peutModifier: false })).toContain('data-engagement-fe');
    expect(envoiFeHtml(e, { peutModifier: false })).not.toContain('data-action-fe="engagement"');
  });
});
