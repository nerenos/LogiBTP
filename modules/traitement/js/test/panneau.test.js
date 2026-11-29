import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { existe, icone } from '@logibtp/socle/dictionnaire';
import { ETAT_TRAITEMENT } from '@logibtp/socle';
import { compter, trier, actionsPermises, filtrer, demandeurs, remplacer, estActive, estFinale } from '../src/index.js';

const t = (id, etat, extra = {}) => ({ id, code: 'X', etat, demandeur: 'ana', demande_le: '2026-11-29T10:00:00Z', ...extra });

describe('état du panneau', () => {
  it('compte les tâches en cours et en attente seulement', () => {
    const c = compter([t(1, 'EN_COURS'), t(2, 'EN_ATTENTE'), t(3, 'EN_ATTENTE'), t(4, 'TERMINE'), t(5, 'ERREUR')]);
    expect(c).toEqual({ total: 3, en_cours: 1, en_attente: 2 });
    expect(compter([]).total).toBe(0);
  });
  it('trie : en cours, en attente par ancienneté, puis finies de la plus récente', () => {
    const l = trier([
      t('f1', 'TERMINE', { fini_le: '2026-11-29T11:00:00Z' }),
      t('a2', 'EN_ATTENTE', { demande_le: '2026-11-29T10:05:00Z' }),
      t('f2', 'ERREUR', { fini_le: '2026-11-29T12:00:00Z' }),
      t('a1', 'EN_ATTENTE', { demande_le: '2026-11-29T10:01:00Z' }),
      t('c', 'EN_COURS'),
    ]);
    expect(l.map((x) => x.id)).toEqual(['c', 'a1', 'a2', 'f2', 'f1']);
  });
  it('actions permises selon l\'état, l\'arrêt possible et le droit du serveur', () => {
    expect(actionsPermises(t(1, 'EN_ATTENTE', { peut_arreter: true }))).toMatchObject({ arreter: true, relancer: false });
    expect(actionsPermises(t(1, 'EN_COURS', { peut_arreter: true, arretable: true })).arreter).toBe(true);
    expect(actionsPermises(t(1, 'EN_COURS', { peut_arreter: true, arretable: false })).arreter).toBe(false);
    expect(actionsPermises(t(1, 'EN_COURS', { peut_arreter: true, arretable: true, arret_demande: true }))).toMatchObject({ arreter: false, arret_demande: true });
    expect(actionsPermises(t(1, 'EN_ATTENTE', { peut_arreter: false })).arreter).toBe(false);
    expect(actionsPermises(t(1, 'ERREUR', { peut_relancer: true }))).toMatchObject({ arreter: false, relancer: true, resultat: false });
    expect(actionsPermises(t(1, 'TERMINE', { peut_relancer: false, peut_arreter: true }))).toMatchObject({ arreter: false, relancer: false, resultat: true });
  });
  it('états actifs et finaux couvrent tous les états', () => {
    for (const e of Object.values(ETAT_TRAITEMENT)) expect(estActive({ etat: e }) !== estFinale({ etat: e })).toBe(true);
  });
  it('filtres, demandeurs et remplacement', () => {
    const l = [t(1, 'EN_COURS', { demandeur: 'bob' }), t(2, 'TERMINE'), t(3, 'TERMINE', { demandeur: 'bob' })];
    expect(filtrer(l, { etat: 'TERMINE' }).map((x) => x.id)).toEqual([2, 3]);
    expect(filtrer(l, { etat: 'TERMINE', demandeur: 'bob' }).map((x) => x.id)).toEqual([3]);
    expect(filtrer(l, {})).toHaveLength(3);
    expect(demandeurs(l)).toEqual(['ana', 'bob']);
    expect(remplacer(l, { id: 1, etat: 'TERMINE' }).find((x) => x.id === 1)).toMatchObject({ etat: 'TERMINE', demandeur: 'bob' });
    expect(remplacer(l, t(9, 'EN_ATTENTE'))).toHaveLength(4);
  });
});

describe('textes, icônes et conventions du panneau', () => {
  const dossier = new URL('../ui/', import.meta.url);
  const sources = readdirSync(dossier).filter((f) => f.endsWith('.js')).map((f) => [f, readFileSync(new URL(f, dossier), 'utf8')]);
  it('toute clé de texte statique existe', () => {
    for (const [f, s] of sources) for (const m of s.matchAll(/\b(?:texte|texteHtml)\('([a-z_.]+)'/g)) expect(existe(m[1]), `${f} : ${m[1]}`).toBe(true);
  });
  it('les clés composées existent', () => {
    for (const c of ['arreter', 'relancer']) { expect(existe(`traitement.${c}`)).toBe(true); expect(existe(`traitement.${c}_titre`)).toBe(true); }
    for (const c of ['traitement', 'etat', 'demandeur', 'demande', 'fini']) expect(existe(`traitement.colonnes.${c}`)).toBe(true);
    for (const c of ['etat', 'demandeur', 'tous']) expect(existe(`traitement.filtres.${c}`)).toBe(true);
    for (const e of Object.values(ETAT_TRAITEMENT)) expect(existe(`socle.traitement.etats.${e}`)).toBe(true);
  });
  it('toute icône utilisée existe', () => {
    for (const [f, s] of sources) for (const m of s.matchAll(/iconeHtml\('([a-z_]+)'/g)) expect(icone(m[1]), `${f} : ${m[1]}`).not.toBe('');
  });
  it('aucune fenêtre, liste, touche ni couleur en dur', () => {
    for (const [f, s] of sources) {
      expect(s, f).not.toMatch(/\b(?:window\.)?(?:confirm|alert|prompt)\(/);
      expect(s, f).not.toMatch(/<select|createElement\('select'\)/);
      expect(s, f).not.toMatch(/e\.key\s*===/);
      expect(s, f).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
    }
    expect(readFileSync(new URL('../ui/traitement.css', import.meta.url), 'utf8')).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });
});

describe('interface', () => {
  it('le module d\'interface se charge et déclare ses raccourcis', async () => {
    const ui = await import('../ui/index.js');
    expect(ui.GROUPE_RACCOURCIS_TRAITEMENTS).toBe('traitements');
    expect(typeof ui.PanneauTraitements).toBe('function');
    expect(typeof ui.IconeTraitements).toBe('function');
  });
});
