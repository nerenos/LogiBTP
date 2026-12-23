import { describe, it, expect, vi } from 'vitest';
import { ErreurApi } from '@logibtp/socle';
import { texte, texteHtml } from '@logibtp/socle/dictionnaire';

const { PageListe } = await import('../src/app/pages/liste.js');
const { messageAffiche } = await import('../src/app/erreurs.js');
const { copieDeHtml } = await import('../src/app/documents/copie-de.js');
const { envoiFeHtml } = await import('../src/app/documents/envoi-fe.js');
const { PASTILLE_EMISSION_FE, MOTIF_EMISSION_FE } = await import('../src/app/codes.js');

describe('divers interface (T1223c, lot 18)', () => {
  it('liste sans le droit « listes » : message, aucune lecture', async () => {
    const app = { acces: (n) => n !== 'listes', services: vi.fn(), majPage: vi.fn() };
    const page = Object.create(PageListe.prototype);
    Object.assign(page, { app, conteneur: { innerHTML: '' }, requete: {} });
    await page.ouvrir();
    expect(app.services).not.toHaveBeenCalled();
    expect(page.conteneur.innerHTML).toContain(texteHtml('pages_btp.liste.acces_refuse'));
    await expect(page.reprendre()).resolves.toBeUndefined();
  });
  it('une erreur technique devient un message générique, une erreur métier reste', () => {
    const generique = texte('navigation_btp.application.erreur_technique');
    expect(messageAffiche(new DOMException("Failed to execute 'remove' on 'Element'", 'NotFoundError'))).toBe(generique);
    expect(messageAffiche(new TypeError('x is undefined'))).toBe(generique);
    expect(messageAffiche(new Error('Document bloqué'))).toBe('Document bloqué');
    expect(messageAffiche(new ErreurApi(422, 'INCONNU_TEST', 'Refus métier'))).toBe('Refus métier');
  });
  it('entête d\'une copie : lien vers l\'origine', () => {
    const html = copieDeHtml(198, 'DV2026-00198');
    expect(html).toContain('data-copie-de="198"');
    expect(html).toContain('DV2026-00198');
    expect(copieDeHtml(null, 'x')).toBe('');
  });
  it('facture électronique en erreur : nombre d\'écarts bloquants et lien vers le détail', () => {
    const etat = { applicable: true, pastille: PASTILLE_EMISSION_FE.ERREUR, motif: MOTIF_EMISSION_FE.INCOMPLETE };
    const html = envoiFeHtml(etat, { bloquants: 5 });
    expect(html).toContain(texteHtml('document_btp.page.completude_fe.bloquants', { nombre: 5 }));
    expect(html).toContain('data-action-fe="detail"');
    expect(envoiFeHtml(etat)).not.toContain('data-action-fe="detail"');
  });
});
