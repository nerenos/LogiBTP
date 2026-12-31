// T1231a, M18 : détail d'une entrée de l'historique (la comparaison et le masquage sont côté serveur).
import { describe, expect, it } from 'vitest';
import { texte } from '@logibtp/socle/dictionnaire';
import { changementsHtml, sansMontants, texteLigne, valeurEntete } from '../src/app/documents/changements-version.js';

const t = (cle, p) => texte(`documents_btp.tracabilite.changements.${cle}`, p);
const ligne = { numero: '1', designation: 'Tuiles', quantite: 10, unite: 'm2', prix: 10, coef_remise: 1, montant_ht: 100 };
const detail = (x) => ({ disponible: true, champs: [], avant: {}, apres: {}, lignes: [], autres_lignes: 0, ...x });

describe('détail d’une version', () => {
  it('objet et prix changés', () => {
    const html = changementsHtml(detail({ champs: ['ent_objet'], avant: { ent_objet: 'Toiture' }, apres: { ent_objet: 'Toiture <garage>' } }));
    expect(html).toContain('Toiture → Toiture &lt;garage&gt;');
    expect(html).toContain(t('champs.ent_objet'));
    const texteModifiee = texteLigne({ avant: ligne, apres: { ...ligne, prix: 12, montant_ht: 120 } });
    expect(texteModifiee).toContain(`${t('colonnes.prix')} 10,00 → 12,00`);
    expect(texteModifiee).not.toContain(t('colonnes.quantite'));
  });

  it('ligne ajoutée, retirée, remise', () => {
    expect(texteLigne({ avant: null, apres: { ...ligne, coef_remise: 0.9 } })).toContain(`${t('colonnes.coef_remise')} 10 %`);
    expect(texteLigne({ avant: ligne, apres: null })).toContain('1 Tuiles');
  });

  it('montants masqués : changement annoncé sans valeur', () => {
    const masquee = { ...ligne, prix: null, coef_remise: null, montant_ht: null };
    expect(texteLigne({ avant: masquee, apres: masquee })).toContain(t('montants_masques'));
    expect(changementsHtml(detail({ champs: ['ent_total_ht'], avant: { ent_total_ht: null }, apres: { ent_total_ht: null } }))).toContain(t('montants_masques'));
  });

  it('retour client ou ordre sans le droit : montants retirés, changements gardés', () => {
    const d = sansMontants(detail({ champs: ['ent_total_ht'], avant: { ent_total_ht: 71 }, apres: { ent_total_ht: 83 },
      lignes: [{ avant: { ...ligne, prix: 71, montant_ht: 71 }, apres: { ...ligne, prix: 83, montant_ht: 83 } }, { avant: null, apres: { ...ligne, prix: 83 } }] }));
    const html = changementsHtml(d);
    expect(html).not.toMatch(/71|83/);
    expect(html).toContain(t('montants_masques'));
    expect(d.lignes[1].avant).toBeNull();
  });

  it('sans détail ou sans changement, et valeurs d’entête', () => {
    expect(changementsHtml(detail({ disponible: false }))).toContain('class="aide"');
    expect(changementsHtml(detail({}))).toContain(t('aucun').slice(0, 10));
    expect(valeurEntete('ent_date', '2026-12-31')).toBe('31/12/2026');
    expect(valeurEntete('ent_total_ht', null)).toBe(t('vide'));
  });
});
