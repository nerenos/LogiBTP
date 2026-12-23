import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lireCas } from '@logibtp/socle/testing';
import { calculerDocument } from '../src/index.js';
import { PanneauxDocument } from '../ui/panneaux.js';

// Totaux : les postes posés après la TVA (retenue de garantie…) expliquent l'écart TTC / net à payer (T1223c).
const dossier = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/cas');
const panneaux = () => Object.create(PanneauxDocument.prototype);

describe('totaux : postes du pied après la TVA', () => {
  const { cas } = lireCas(dossier).find(({ fichier }) => fichier.startsWith('03_pied_remise_tva_retenue'));
  const res = calculerDocument(cas.entree);

  it('liste chaque poste TTC avec son libellé et son montant, et leur somme donne le net', () => {
    const postes = panneaux().postesApresTva(res);
    // Retenue de garantie seule : le cautionnement (hors cumul) ne réduit pas le net.
    expect(postes.map((p) => p.libelle)).toEqual(['Retenue de garantie']);
    postes.forEach((p) => expect(p.libelle).not.toMatch(/[<>]/));
    const somme = postes.reduce((s, p) => s + Number(p.montant), 0);
    expect(Number(res.document.ent_total_ttc) + somme).toBeCloseTo(Number(res.document.ent_net_a_payer), 2);
  });

  it('aucun poste quand le pied ne porte rien après la TVA', () => {
    expect(panneaux().postesApresTva({ pied: [{ genre: 'total', cle: 'NET', lignes: [] }], lignes: [] })).toEqual([]);
  });
});
