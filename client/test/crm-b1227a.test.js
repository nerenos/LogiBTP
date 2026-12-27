import { describe, it, expect } from 'vitest';
import { texteHtml } from '@logibtp/socle/dictionnaire';
import { marqueProtegee } from '../src/app/crm/crm.js';

describe('campagne B1227A : note privée ou personnelle signalée dans les listes', () => {
  it('cadenas avec la règle au survol, rien sur une note ordinaire', () => {
    expect(marqueProtegee({ prive: false, rgpd: false })).toBe('');
    expect(marqueProtegee({ prive: true })).toContain(texteHtml('crm_btp.note.prive_titre'));
    expect(marqueProtegee({ rgpd: true })).toContain(texteHtml('crm_btp.note.rgpd_titre'));
    expect(marqueProtegee({ masquee: 'PRIVEE', prive: true })).toContain(texteHtml('crm_btp.note.prive_titre'));
    expect(marqueProtegee({ masquee: 'RGPD', prive: true, rgpd: true })).toContain(texteHtml('crm_btp.note.rgpd_titre'));
  });
});
