import { describe, it, expect, beforeEach, vi } from 'vitest';
import { suivreTraitement, boutonTraitement, traitementActif, marquerTraitementsActifs, ErreurTraitement, etatTraitementHtml, libelleEtatTraitement, iconeEtatTraitement } from '../src/ui/suivi-traitement.js';
import { ETAT_TRAITEMENT } from '../src/codes.js';
import { existe, texte } from '../src/dictionnaire/index.js';

class SourceFausse {
  static toutes = [];
  constructor(url) { this.url = url; SourceFausse.toutes.push(this); }
  close() {}
  envoyer(o) { this.onmessage({ data: JSON.stringify(o) }); }
}
const evenement = (id, etat) => ({ sujet: 'traitements', donnees: { id, code: 'x', etat, pourcentage: null } });
const attendre = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => { SourceFausse.toutes = []; vi.stubGlobal('EventSource', SourceFausse); });

describe('suivreTraitement', () => {
  it('attente, cours puis terminé : avancement relayé, résultat décodé', async () => {
    const etats = [
      { id: 'a', etat: 'EN_ATTENTE' },
      { id: 'a', etat: 'EN_COURS', faits: 2, total: 4, pourcentage: 50 },
      { id: 'a', etat: 'TERMINE', resultat: '{"lignes":4}' },
    ];
    const lire = vi.fn(async () => etats.shift());
    const vus = [];
    const p = suivreTraitement({ id: 'a', code: 'x' }, { lire, surAvancement: (t) => vus.push(t.etat), message: false });
    await attendre();
    expect(traitementActif('x')).toBe(true);
    const src = SourceFausse.toutes[0];
    src.envoyer(evenement('autre', 'EN_COURS'));
    await attendre();
    expect(lire).toHaveBeenCalledTimes(1);
    src.envoyer(evenement('a', 'EN_COURS')); await attendre();
    src.envoyer(evenement('a', 'TERMINE'));
    const t = await p;
    expect(vus).toEqual(['EN_ATTENTE', 'EN_COURS', 'TERMINE']);
    expect(t.resultat).toEqual({ lignes: 4 });
    expect(traitementActif('x')).toBe(false);
  });

  it('erreur : rejet avec le code de la tâche', async () => {
    const lire = async () => ({ id: 'b', etat: ETAT_TRAITEMENT.ERREUR, erreur_code: 'TRAITEMENT_ECHEC', erreur_message: 'échec' });
    const p = suivreTraitement({ id: 'b', code: 'x' }, { lire, message: false });
    await expect(p).rejects.toBeInstanceOf(ErreurTraitement);
    await p.catch((e) => { expect(e.code).toBe('TRAITEMENT_ECHEC'); expect(e.message).toBe('échec'); });
  });

  it('arrêt : rejet avec l\'état comme code', async () => {
    const p = suivreTraitement({ id: 'c', code: 'x' }, { lire: async () => ({ id: 'c', etat: 'ARRETE' }), message: false });
    await p.catch((e) => expect(e.code).toBe('ARRETE'));
  });

  it('événement perdu rattrapé par la relecture à la reconnexion', async () => {
    const etats = [{ id: 'd', etat: 'EN_COURS' }, { id: 'd', etat: 'TERMINE' }];
    const lire = vi.fn(async () => etats.shift());
    const p = suivreTraitement({ id: 'd', code: 'x' }, { lire, message: false });
    await attendre();
    const src = SourceFausse.toutes[0];
    src.onopen(); // première ouverture
    src.onopen(); // reconnexion
    expect((await p).etat).toBe('TERMINE');
    expect(lire).toHaveBeenCalledTimes(2);
  });

  it('message de fin par notifier (événement de l\'historique)', async () => {
    const recus = [];
    vi.stubGlobal('dispatchEvent', (e) => recus.push(e.detail));
    await suivreTraitement({ id: 'e', code: 'x' }, { lire: async () => ({ id: 'e', etat: 'TERMINE' }), libelle: 'Export' });
    vi.unstubAllGlobals();
    expect(recus).toHaveLength(1);
    expect(recus[0].niveau).toBe('succes');
    expect(recus[0].message).toBe('Export : traitement terminé.');
  });
});

describe('boutonTraitement', () => {
  it('inactif pendant la tâche, réactivé à la fin', async () => {
    const bouton = { disabled: false, classList: { toggle() {} }, setAttribute() {}, removeAttribute() {}, addEventListener() {} };
    let fin;
    const lire = () => new Promise((r) => { fin = () => r({ id: 'f', etat: 'TERMINE' }); });
    const { clic } = boutonTraitement(bouton, { code: 'btn', lancer: async () => ({ id: 'f' }), lire, message: false });
    expect(bouton.disabled).toBe(false);
    const p = clic();
    await attendre();
    expect(bouton.disabled).toBe(true);
    expect(traitementActif('btn')).toBe(true);
    fin(); await p;
    expect(bouton.disabled).toBe(false);
  });

  it('tâche active connue d\'ailleurs : bouton grisé', () => {
    const bouton = { disabled: false, classList: { toggle() {} }, setAttribute() {}, removeAttribute() {}, addEventListener() {} };
    marquerTraitementsActifs([{ id: 'z', code: 'ext', etat: 'EN_COURS' }]);
    boutonTraitement(bouton, { code: 'ext', lancer: async () => ({}) });
    expect(bouton.disabled).toBe(true);
    marquerTraitementsActifs([{ id: 'z', code: 'ext', etat: 'TERMINE' }]);
    expect(bouton.disabled).toBe(false);
  });
});

describe('dictionnaire du suivi', () => {
  it('textes et icônes de chaque état présents', () => {
    for (const etat of Object.values(ETAT_TRAITEMENT)) {
      expect(existe(`socle.traitement.etats.${etat}`)).toBe(true);
      expect(existe(`socle.traitement.messages.${etat}`) || etat === 'EN_ATTENTE' || etat === 'EN_COURS').toBe(true);
      expect(iconeEtatTraitement(etat)).not.toBe('');
      expect(libelleEtatTraitement(etat)).not.toContain('socle.');
    }
    for (const etat of ['TERMINE', 'ERREUR', 'INTERROMPU', 'ARRETE']) expect(existe(`socle.traitement.titres.${etat}`)).toBe(true);
    expect(texte('socle.traitement.voir_resultat')).not.toContain('socle.');
    expect(etatTraitementHtml({ etat: 'EN_COURS', pourcentage: 40 })).toContain('40 %');
  });
});
