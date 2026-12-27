import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ACTION_DROIT } from '@logibtp/socle';
import { texte } from '@logibtp/socle/dictionnaire';

vi.mock('@logibtp/socle/ui', async (original) => ({ ...await original(), confirmer: vi.fn(async () => true) }));

const { confirmer } = await import('@logibtp/socle/ui');
const { api } = await import('../src/app/api.js');
const { PageDocument } = await import('../src/app/pages/document.js');
const { peutSupprimerDocuments } = await import('../src/app/pages/liste.js');

/** Page réduite à ce que lit « Supprimer ». */
function page({ droits = [ACTION_DROIT.SUPPRIMER], modifiable = true, id = 12, apiPerdue = false } = {}) {
  const p = Object.create(PageDocument.prototype);
  Object.defineProperty(p, 'modifiee', { value: false, writable: true });
  Object.assign(p, {
    app: { apiPerdue, message: vi.fn(), publier: vi.fn(), fermerPage: vi.fn(async () => {}), utilisateur: () => 'essai' },
    editeur: { definition: { type: { tyd_code: 'A_DA', tyd_libelle: 'Demande d\'achat' }, droits }, saisie: { document: { ent_id: id, ent_numero: 'DA-1' } }, magasin: { pile: [{}] } },
    pieceModifiable: modifiable,
  });
  return p;
}

beforeEach(() => { vi.clearAllMocks(); api.supprimerDocument = vi.fn(async () => {}); });

describe('suppression d\'un brouillon', () => {
  it('proposée avec le droit SUPPRIMER sur un brouillon modifiable enregistré', () => {
    expect(page().peutSupprimer()).toBe(true);
    expect(page({ droits: [ACTION_DROIT.VALIDER] }).peutSupprimer()).toBe(false);
    expect(page({ modifiable: false }).peutSupprimer()).toBe(false);
    expect(page({ id: -5 }).peutSupprimer()).toBe(false);
  });
  it('brouillon numéroté de son auteur : droit CREER, sauf numérotation continue ou indice suivant (B1226B-M17)', () => {
    const mien = (doc = {}, type = {}) => {
      const p = page({ droits: [ACTION_DROIT.CREER] });
      Object.assign(p.editeur.saisie.document, { ent_cree_par: 'essai', ent_indice: 'A', ...doc });
      Object.assign(p.editeur.definition.type, type);
      return p.peutSupprimer();
    };
    expect(mien()).toBe(true);
    expect(mien({ ent_cree_par: 'autre' })).toBe(false);
    expect(mien({ ent_indice: 'B' })).toBe(false);
    expect(mien({}, { tyd_numerotation_continue: true })).toBe(false);
    expect(mien({ ent_numero: null }, { tyd_numerotation_continue: true })).toBe(true);
  });
  it('confirmée : pièce supprimée, page fermée', async () => {
    const p = page();
    await p.supprimerPiece();
    expect(api.supprimerDocument).toHaveBeenCalledWith(12);
    expect(p.app.fermerPage).toHaveBeenCalledWith('/liste/documents');
    expect(p.app.message).toHaveBeenCalledWith(texte('document_btp.page.suppression.faite', { piece: 'Demande d\'achat DA-1' }), 'succes');
  });
  it('abandonnée, ou serveur injoignable : rien', async () => {
    confirmer.mockResolvedValueOnce(false);
    await page().supprimerPiece();
    await page({ apiPerdue: true }).supprimerPiece();
    expect(api.supprimerDocument).not.toHaveBeenCalled();
  });
  it('refus du serveur : la page reste', async () => {
    api.supprimerDocument.mockRejectedValueOnce(new Error('transformé'));
    const p = page();
    await expect(p.supprimerPiece()).rejects.toThrow('transformé');
    expect(p.app.fermerPage).not.toHaveBeenCalled();
  });
  it('liste : selon SUPPRIMER sur les documents ou un type', () => {
    const app = (noeuds) => ({ droits: { lignes: Object.fromEntries(noeuds.map((n) => [n, {}])) }, peut: (n) => noeuds.includes(n) });
    expect(peutSupprimerDocuments(app(['documents/A/A_DA']))).toBe(true);
    expect(peutSupprimerDocuments(app(['documents']))).toBe(true);
    expect(peutSupprimerDocuments(app(['crm']))).toBe(false);
  });
});

const lire = (chemin) => readFileSync(new URL(chemin, import.meta.url), 'utf8');

describe('fenêtre « Lignes à transformer »', () => {
  it('fait passer l’alerte d’excédent à la ligne', () => {
    expect(lire('../src/styles.css')).toMatch(/small\[data-excedent\] \{[^}]*white-space: normal;/);
  });
});

describe('menu des actions du document', () => {

  it('garde l’icône et le libellé de « Supprimer » ensemble (la ligne du menu écarte ses enfants)', () => {
    expect(lire('../src/app/pages/document.js')).toMatch(/data-action="supprimer"[^\n]*<span>\$\{iconeHtml\('supprimer'\)\}[^\n]*<\/span><\/button>/);
  });

  it('reste calé à droite malgré la règle générale des menus déroulants', () => {
    expect(lire('../src/styles.css')).toContain('.menu-deroulant-contenu.menu-actions-document { left: auto; right: 0;');
  });
});
