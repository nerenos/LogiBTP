import { describe, it, expect } from 'vitest';
import { VUE_AGENDA, joursAgenda, decalerAgenda, bornesAgenda, repartirAgenda } from '../src/index.js';

const instant = (local) => new Date(local).toISOString();

describe('agenda du CRM (B1227A, M10)', () => {
  it('semaine du lundi au dimanche, y compris depuis un dimanche et à cheval sur deux années', () => {
    expect(joursAgenda('2026-12-27')).toEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
    expect(joursAgenda('2026-12-28')[0]).toBe('2026-12-28');
    expect(joursAgenda('2027-01-01').at(-1)).toBe('2027-01-03');
    expect(joursAgenda('2026-12-27', VUE_AGENDA.JOUR)).toEqual(['2026-12-27']);
  });

  it('période voisine et bornes de lecture', () => {
    expect(decalerAgenda('2026-12-27', VUE_AGENDA.SEMAINE, 1)).toBe('2027-01-03');
    expect(decalerAgenda('2026-12-27', VUE_AGENDA.JOUR, -1)).toBe('2026-12-26');
    expect(bornesAgenda(['2026-12-26', '2026-12-27'])).toEqual({ du: instant('2026-12-26T00:00:00'), au: instant('2026-12-28T00:00:00') });
  });

  it('notes par jour : ordre du début, rendez-vous sur plusieurs jours, fin à minuit', () => {
    const jours = ['2026-11-02', '2026-11-03', '2026-11-04'];
    const notes = [
      { id: 1, echeance: instant('2026-11-02T14:00:00') },
      { id: 2, echeance: instant('2026-11-02T09:00:00'), fin: instant('2026-11-02T10:30:00') },
      { id: 3, echeance: instant('2026-11-02T20:00:00'), fin: instant('2026-11-03T08:00:00') },
      { id: 4, echeance: instant('2026-11-03T22:00:00'), fin: instant('2026-11-04T00:00:00') },
      { id: 5, echeance: null },
    ];
    expect(repartirAgenda(notes, jours).map((j) => j.notes.map((x) => [x.note.id, x.suite]))).toEqual([
      [[2, false], [1, false], [3, false]], [[3, true], [4, false]], [],
    ]);
  });
});
