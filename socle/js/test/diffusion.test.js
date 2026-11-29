import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ecouter } from '../src/diffusion.js';

class SourceFausse {
  static toutes = [];
  constructor(url) { this.url = url; this.fermee = false; SourceFausse.toutes.push(this); }
  close() { this.fermee = true; }
  envoyer(o) { this.onmessage({ data: JSON.stringify(o) }); }
}

describe('diffusion du socle', () => {
  beforeEach(() => { SourceFausse.toutes = []; vi.stubGlobal('EventSource', SourceFausse); });

  it('partage la connexion d\'un sujet et la ferme avec le dernier abonné', () => {
    const a = vi.fn(); const b = vi.fn();
    const sa = ecouter('traitements', a); const sb = ecouter('traitements', b);
    expect(SourceFausse.toutes).toHaveLength(1);
    expect(SourceFausse.toutes[0].url).toBe('/api/diffusion?sujets=traitements');
    SourceFausse.toutes[0].envoyer({ sujet: 'traitements', donnees: { id: 1 } });
    expect(a).toHaveBeenCalledTimes(1); expect(b).toHaveBeenCalledTimes(1);
    sa(); expect(SourceFausse.toutes[0].fermee).toBe(false);
    sb(); expect(SourceFausse.toutes[0].fermee).toBe(true);
    ecouter('traitements', a)(); expect(SourceFausse.toutes).toHaveLength(2);
  });

  it('ignore un message illisible', () => {
    const a = vi.fn(); const s = ecouter('crm', a);
    SourceFausse.toutes[0].onmessage({ data: 'pas du json' });
    expect(a).not.toHaveBeenCalled(); s();
  });

  it('appelle surReconnexion à chaque réouverture, pas à la première', () => {
    const rec = vi.fn(); const s = ecouter('planning', () => {}, { surReconnexion: rec });
    const src = SourceFausse.toutes[0];
    src.onopen(); expect(rec).not.toHaveBeenCalled();
    src.onopen(); src.onopen(); expect(rec).toHaveBeenCalledTimes(2);
    s(); src.onopen(); expect(rec).toHaveBeenCalledTimes(2);
  });
});
