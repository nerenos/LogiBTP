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

describe('totaux d\'une situation (campagne T1223d, RT-N2)', () => {
  const rendre = (resultat, compact) => {
    const zone = { innerHTML: '', classList: { toggle() {} } };
    const p = panneaux();
    p.editeur = { resultat, saisie: { document: { ent_precision_montant: 2 } } };
    p.rendreTotaux(zone, { compact });
    return zone.innerHTML.slice(zone.innerHTML.indexOf('class="net">') + 12).replace(/<[^>]*>/g, ' ').replace(/[\s\u00a0\u202f]+/g, ' ').trim();
  };
  const situation = calculerDocument(lireCas(dossier).find(({ fichier }) => fichier.startsWith('20_situation_remise_pied')).cas.entree);
  const facture = calculerDocument(lireCas(dossier).find(({ fichier }) => fichier.startsWith('03_pied_remise')).cas.entree);

  it.each([[false], [true]])('« Cumul TTC » au lieu de « Net à payer » (compact : %s)', (compact) => {
    expect(rendre(situation, compact)).toMatch(/^Cumul TTC [\d ]+,\d\d/);
    expect(rendre(facture, compact)).toMatch(/^Net à payer /);
  });

  it('aperçu de l\'échéancier : aucune échéance', () => {
    const div = { innerHTML: '' };
    const p = panneaux();
    p.editeur = { resultat: situation, definition: {}, saisie: { document: { ent_date: '2026-12-24' } } };
    p.reglementEffectif = () => ({ condition: null, origine: 'DEFAUT', mode: null });
    p.rendreEcheancier(div);
    expect(div.innerHTML).not.toContain('<table');
    expect(div.innerHTML).toContain('sans échéance');
  });
});
