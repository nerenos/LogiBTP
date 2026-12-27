import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { formatDateHeure, formatHeure } from '@logibtp/socle/ui';
import { plageNote, finDecalee, reportPropose, saisieDepuisAdresse, saisieDeNote, rangVise, echeanceNote, versChampDate } from '../src/app/crm/crm.js';
import { lireBrouillonNote, ecrireBrouillonNote, effacerBrouillonNote } from '../src/app/crm/brouillon-note.js';
import { urlRendezVous } from '../src/app/pages/crm-agenda.js';

const instant = (local) => new Date(local).toISOString();

describe('campagne B1227A : fin des rendez-vous', () => {
  const rdv = { etat: 'A_FAIRE', echeance: instant('2026-11-02T09:00:00'), fin: instant('2026-11-02T10:30:00') };
  it('début et fin affichés, durée gardée quand le début est déplacé', () => {
    expect(plageNote(rdv)).toContain(formatDateHeure(rdv.echeance));
    expect(plageNote(rdv)).toContain(formatHeure(rdv.fin));
    expect(plageNote({ echeance: null })).toBe('');
    expect(finDecalee(rdv, instant('2026-11-03T14:00:00'))).toBe(instant('2026-11-03T15:30:00'));
    expect(finDecalee({ ...rdv, fin: null }, instant('2026-11-03T14:00:00'))).toBeNull();
  });
  it('rendez-vous en cours : pas en retard avant sa fin', () => {
    const h = (d) => new Date(Date.now() + d * 3600000).toISOString();
    expect(echeanceNote({ etat: 'A_FAIRE', echeance: h(-1), fin: h(1) }).classe).toBe('');
    expect(echeanceNote({ etat: 'A_FAIRE', echeance: h(-1) }).classe).toBe('crm-retard');
  });
  it('nouveau rendez-vous depuis un jour de l’agenda ; fin relue d’une note', () => {
    const r = Object.fromEntries(new URL(urlRendezVous('2026-11-04'), 'http://x').searchParams);
    const s = saisieDepuisAdresse(r, { tous_services: [], types: [], individu_id: 3 });
    expect([versChampDate(s.echeance), versChampDate(s.fin)]).toEqual(['2026-11-04T09:00', '2026-11-04T10:00']);
    expect(saisieDeNote({ note: rdv, liens: [], destinataires: [] }).fin).toBe(rdv.fin);
  });
});

describe('campagne B1227A : rappel reporté', () => {
  it('demain à la même heure, sinon à 9 h', () => {
    const jour = new Date('2026-12-31T16:00:00');
    expect(versChampDate(reportPropose({ type: 'DATE', quand: instant('2026-12-30T14:15:00') }, jour))).toBe('2027-01-01T14:15');
    expect(versChampDate(reportPropose({ type: 'AVANT', quand: null }, jour))).toBe('2027-01-01T09:00');
  });
});

describe('campagne B1227A : brouillon d’une nouvelle note', () => {
  beforeEach(() => {
    const m = new Map();
    vi.stubGlobal('localStorage', { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) });
  });
  afterEach(() => vi.unstubAllGlobals());
  it('gardé par compte et par adresse, effacé à la demande', () => {
    ecrireBrouillonNote('anne', 'nature=TACHE', { saisie: { objet: 'Appeler' }, liens: [{ id: '4' }] });
    expect(lireBrouillonNote('anne', 'nature=TACHE')).toMatchObject({ saisie: { objet: 'Appeler' }, liens: [{ id: '4' }] });
    expect(lireBrouillonNote('luc', 'nature=TACHE')).toBeNull();
    expect(lireBrouillonNote('anne', '')).toBeNull();
    effacerBrouillonNote('anne', 'nature=TACHE');
    expect(lireBrouillonNote('anne', 'nature=TACHE')).toBeNull();
  });
  it('rien pour une saisie vide ou protégée', () => {
    ecrireBrouillonNote('anne', '', { saisie: { objet: ' ', message_html: '<p><br></p>' } });
    expect(lireBrouillonNote('anne', '')).toBeNull();
    ecrireBrouillonNote('anne', '', { saisie: { objet: 'Appeler' } });
    ecrireBrouillonNote('anne', '', { saisie: { objet: 'Arrêt', rgpd: true } });
    expect(lireBrouillonNote('anne', '')).toBeNull();
  });
});

describe('campagne B1227A : flèches dans les résultats', () => {
  it('↓ entre dans les résultats, ↑ et Échap reviennent au champ (-1)', () => {
    expect([rangVise('ArrowDown', -1, 2), rangVise('ArrowDown', 0, 2), rangVise('ArrowDown', 1, 2)]).toEqual([0, 1, 1]);
    expect([rangVise('ArrowUp', 1, 2), rangVise('ArrowUp', 0, 2), rangVise('Escape', 1, 2)]).toEqual([0, -1, -1]);
    expect([rangVise('ArrowUp', -1, 2), rangVise('Escape', -1, 2), rangVise('ArrowDown', -1, 0), rangVise('Enter', 0, 2)]).toEqual([null, null, null, null]);
  });
});
