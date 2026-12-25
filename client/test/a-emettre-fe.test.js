import { describe, it, expect } from 'vitest';
import { NIVEAU_COMPLETUDE } from '@logibtp/facture-electronique';
import { motifErreur } from '@logibtp/facture-electronique/ui';
import { aEmettreFeHtml, anomaliesFe, pretePourEmission } from '../src/app/facture-electronique/a-emettre-fe.js';
import { ECART_EMISSION_FE } from '../src/app/codes.js';

const piece = (p) => ({ id: 7, numero: 'FA-7', date: '2026-12-01', tiers: 'Client', ttc: 120, pastille: 'ERREUR', erreur: null, emettable: true, completude: [], emission: [], ...p });
const bloquant = { regle: ECART_EMISSION_FE.CONTROLE_IMPOSSIBLE, niveau: NIVEAU_COMPLETUDE.BLOQUANT, donnee: null, ligne: '3' };

describe('factures à émettre', () => {
  it('une anomalie bloquante retire « Émettre » et se lit en clair', () => {
    const p = piece({ emission: [bloquant] });
    expect(pretePourEmission(p)).toBe(false);
    expect(anomaliesFe(p)[0]).toMatchObject({ bloquant: true });
    expect(anomaliesFe(p)[0].libelle).toContain('ligne 3');
    expect(aEmettreFeHtml([p], { peutModifier: true })).not.toContain('data-emettre');
  });

  it('pièce prête : bouton selon le droit, motif du dernier refus de la plateforme en clair', () => {
    const p = piece({ erreur: 'OtherTechnicalError : Rejected' });
    expect(aEmettreFeHtml([p], { peutModifier: true })).toContain('data-emettre="7"');
    expect(aEmettreFeHtml([p])).not.toContain('data-emettre');
    expect(aEmettreFeHtml([p])).toContain('Autre erreur technique : Rejected');
    expect(aEmettreFeHtml([])).toContain('data-a-emettre-vide');
  });

  it('motif d\'un flux : code traduit, texte déjà lisible ou code inconnu gardés', () => {
    expect(motifErreur('REQUETE_REFUSEE : Bad Request')).toBe('Demande refusée par la plateforme : Bad Request');
    expect(motifErreur('Schéma invalide : BT-1')).toBe('Schéma invalide : BT-1');
    expect(motifErreur('CODE_PA : x')).toBe('CODE_PA : x');
    expect(motifErreur(null)).toBe('');
  });
});
