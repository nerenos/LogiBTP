import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { lireCas } from '@logibtp/socle/testing';
import { calculerDocument } from '../src/index.js';
import { PanneauxDocument } from '../ui/panneaux.js';
import { EditeurDocument, LIBELLES_PIED } from '../ui/editeur-document.js';

// Situation à l'écran (T1231a, M16) : précédent et période annoncés HT ; le pied des lignes ne dit pas « à payer ».
const dossier = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../tests/cas');
const calcul = (prefixe) => calculerDocument(lireCas(dossier).find(({ fichier }) => fichier.startsWith(prefixe)).cas.entree);

function totauxDuPied(r) {
  const ed = Object.create(EditeurDocument.prototype);
  for (const [nom, value] of Object.entries({ montantsMasques: false, pieceStock: false, fige: true })) Object.defineProperty(ed, nom, { value });
  Object.defineProperty(ed, 'resultat', { value: r });
  Object.defineProperty(ed, 'saisie', { value: { document: { ent_precision_montant: 2 } } });
  const parId = new Map(r.lignes.map((l) => [l.lig_id, { item: l, calcule: l, profondeur: 0 }]));
  return ed.structurePied(r.pied, { parId, replies: new Set(), decalage: 0, tvaDetaillee: false })
    .filter((x) => x.virtuelle?.type === 'total')
    .map((x) => [x.virtuelle.cle, x.calcule.lig_libelle_affiche]);
}
const libelles = (r) => totauxDuPied(r).map(([, l]) => l);

describe('situation : libellés des montants', () => {
  it('« Déjà facturé » et « À facturer » annoncés HT dans les totaux', () => {
    const r = calcul('14_situation_precedent');
    const zone = { innerHTML: '', classList: { toggle() {} } };
    const p = Object.create(PanneauxDocument.prototype);
    p.editeur = { resultat: r, saisie: { document: { ent_precision_montant: 2 } } };
    p.rendreTotaux(zone);
    expect(zone.innerHTML).toContain('<th>Déjà facturé HT</th>');
    expect(zone.innerHTML).toContain('<th>À facturer HT sur cette situation</th>');
  });

  it('pied des lignes sans poste après la TVA : « Cumul TTC » au lieu de « Net à payer »', () => {
    expect(libelles(calcul('14_situation_precedent'))).toEqual(['Total HT', 'Cumul TTC']);
  });

  it('avec une retenue après la TVA : cumul TTC et cumul net distincts', () => {
    expect(libelles(calcul('20_situation_remise_pied'))).toEqual(['Total HT', 'Total HT net', 'Cumul TTC', 'Cumul net']);
  });

  it('hors situation : « Net à payer » inchangé', () => {
    expect(libelles(calcul('03_pied_remise')).at(-1)).toBe(LIBELLES_PIED.NET);
  });
});
