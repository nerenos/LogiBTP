// T1231a, M8 : facture reçue contestée (le refus du paiement est côté serveur : jeu 01_reste.json du module Règlements).
import { describe, expect, it } from 'vitest';
import { texte } from '@logibtp/socle/dictionnaire';
import { actionsLitige, bandeauLitigeHtml } from '../src/app/documents/litige.js';
import { mentionLitige } from '../src/app/documents/exigibilite.js';

const definition = (tyd_code, droits = ['MODIFIER']) => ({ type: { tyd_code }, droits });

describe('facture en litige', () => {
  it('contester une facture reçue, brouillon ou validée ; lever seulement si posé', () => {
    const piece = { ent_id: 3 };
    expect(actionsLitige({ definition: definition('A_FACTURE'), document: piece, statut: 'BROUILLON' })).toEqual({ contester: true, lever: false });
    expect(actionsLitige({ definition: definition('T_FACTURE_AVT'), document: { ...piece, ent_litige_le: '2026-12-31' }, statut: 'VALIDE' })).toEqual({ contester: true, lever: true });
    expect(actionsLitige({ definition: definition('V_FACTURE'), document: piece, statut: 'VALIDE' })).toEqual({ contester: false, lever: false });
    expect(actionsLitige({ definition: definition('A_FACTURE', []), document: piece, statut: 'VALIDE' })).toEqual({ contester: false, lever: false });
  });

  it('bandeau et pastille : motif échappé ; rien sans litige', () => {
    expect(bandeauLitigeHtml({})).toBe('');
    const html = bandeauLitigeHtml({ ent_litige_le: '2026-12-31T10:00:00Z', ent_litige_par: 'adm', ent_litige_motif: 'Quantités <fausses>', ent_litige_montant: 12.5 });
    expect(html).toContain('31/12/2026');
    expect(html).toContain('Quantités &lt;fausses&gt;');
    expect(html).toContain('12,50');
    expect(mentionLitige({ litige: null })).toBe('');
    expect(mentionLitige({ litige: 'Prix' })).toContain(texte('reglements_btp.en_litige'));
  });
});
