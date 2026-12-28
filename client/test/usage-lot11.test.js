// Campagnes B1227B et B1228A, lot 11 : gênes d'écran.
import { describe, it, expect } from 'vitest';
import { colonnesAnalyse, COLONNES_ANALYSE } from '../src/app/analyse-coefs.js';
import { htmlReserves } from '../src/app/structure/reserves.js';
import { marquerEmiseFe } from '../src/app/documents/completude-fe.js';
import { rendreValidationDemandee } from '../src/app/documents/demande-validation.js';
import { ETAT_EMISSION_FE } from '../src/app/codes.js';
import { texte, texteHtml, pluriel } from '@logibtp/socle/dictionnaire';

describe('lot 11', () => {
  it('analyse d\'un achat : ni prix client ni marge', () => {
    const cles = colonnesAnalyse({ tyd_famille: 'A' }).map((c) => c.cle);
    expect(cles).toContain('ds');
    expect(cles).not.toContain('client');
    expect(cles).not.toContain('margeBrute');
    expect(colonnesAnalyse({ tyd_famille: 'V' })).toHaveLength(COLONNES_ANALYSE.length);
  });

  it('réception avec réserves sans détail : ne dit pas « Aucune réserve »', () => {
    expect(htmlReserves([], { receptions: [{ reserves: true, levees_le: null }] })).toContain(texteHtml('structure_btp.reserves.aucune_detaillee'));
    expect(htmlReserves([], { receptions: [{ reserves: false }] })).toContain(texteHtml('structure_btp.reserves.aucune'));
  });

  it('facture émise : « déjà émise », plus « prête à l\'émission »', () => {
    const el = { textContent: '' };
    const zone = { querySelector: () => el };
    marquerEmiseFe({ envoiFeEtat: { etat: ETAT_EMISSION_FE.A_EMETTRE } }, zone);
    expect(el.textContent).toBe('');
    marquerEmiseFe({ envoiFeEtat: { etat: ETAT_EMISSION_FE.EMISE } }, zone);
    expect(el.textContent).toBe(texte('document_btp.page.completude_fe.complete_emise'));
  });

  it('brouillon en attente de validation : dit par qui ; rien une fois validé', () => {
    const zone = { hidden: true, textContent: '', replaceChildren() { this.textContent = ''; } };
    const page = (v) => ({ validationDemandee: { le: '2026-12-28T08:00:00Z', attend: 'Direction' }, editeur: { saisie: { document: { ent_verrouille: v } } } });
    rendreValidationDemandee(page(false), zone);
    expect(zone.hidden).toBe(false);
    expect(zone.textContent).toContain('Direction');
    rendreValidationDemandee(page(true), zone);
    expect(zone.hidden).toBe(true);
  });

  it('nombre de restaurants accordé', () => {
    expect(pluriel('pointage.restaurants_page.nombre', 1)).toBe('1 restaurant');
    expect(pluriel('pointage.restaurants_page.nombre', 3)).toBe('3 restaurants');
  });
});
