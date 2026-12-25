import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { texte } from '@logibtp/socle/dictionnaire';

const { api } = await import('../src/app/api.js');
const { PageDocument, verrouEndormi, HEURES_INACTIVITE_VERROU } = await import('../src/app/pages/document.js');

// Campagne T1223d, plan 6, lot 4.
function page({ creee = null, modifiee = false, attente = null, apiPerdue = false } = {}) {
  const p = Object.create(PageDocument.prototype);
  Object.defineProperty(p, 'modifiee', { value: modifiee, writable: true });
  Object.assign(p, {
    app: { apiPerdue, message: vi.fn(), publier: vi.fn(), utilisateur: () => 'essai' }, creee, attente, verrouDetenu: null, pieceModifiable: true,
    editeur: { definition: { type: { tyd_code: 'V_DEVIS', tyd_libelle: 'Devis' } }, resultat: { document: {}, lignes: [] }, saisie: { document: { ent_id: 12, ent_numero: 'DV-1' } }, magasin: { pile: [{}] } },
  });
  return p;
}

beforeEach(() => { api.retirerDocumentVide = vi.fn(async () => {}); api.enregistrer = vi.fn(async () => { throw new Error('envoyé'); }); });

describe('pièce créée puis quittée sans enregistrement (Q4)', () => {
  it('retirée, listes prévenues', async () => {
    const p = page({ creee: 12 });
    expect(await p.quitter()).toBe(true);
    expect(api.retirerDocumentVide).toHaveBeenCalledWith(12);
    expect(p.app.publier).toHaveBeenCalled();
    expect(p.app.message).toHaveBeenCalledWith(texte('document_btp.page.vide_retiree', { piece: 'Devis DV-1' }));
  });

  it('gardée : pièce ouverte depuis une liste, saisie gardée sur le poste, hors ligne', async () => {
    for (const o of [{}, { creee: 12, attente: {} }, { creee: 12, apiPerdue: true }]) await page(o).quitter();
    expect(api.retirerDocumentVide).not.toHaveBeenCalled();
  });

  it('refus du serveur (elle a servi) : page quittée sans message', async () => {
    api.retirerDocumentVide = vi.fn(async () => { throw new Error('DOCUMENT_NON_VIDE'); });
    const p = page({ creee: 12 });
    expect(await p.quitter()).toBe(true);
    expect(p.app.message).not.toHaveBeenCalled();
  });
});

describe('« Enregistrer » sans modification (Q5)', () => {
  it('rien n\'est envoyé', async () => {
    const p = page();
    await p.enregistrer();
    expect(api.enregistrer).not.toHaveBeenCalled();
    expect(p.app.message).toHaveBeenCalledWith(texte('document_btp.page.rien_a_enregistrer'), 'info');
  });
});

describe('verrou d\'une fenêtre sans activité (Q14)', () => {
  it('rendu après douze heures, même durée que le serveur', () => {
    const heure = 3600000;
    expect(verrouEndormi(0, 11 * heure)).toBe(false);
    expect(verrouEndormi(0, 12 * heure)).toBe(true);
    const serveur = readFileSync(new URL('../../modules/document/dotnet/LogiBTP.Documents.Web/VerrouDocument.cs', import.meta.url), 'utf8');
    expect(Number(/HeuresInactivite = (\d+)/.exec(serveur)[1])).toBe(HEURES_INACTIVITE_VERROU);
  });
});
