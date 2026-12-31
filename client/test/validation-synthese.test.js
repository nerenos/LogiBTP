import { describe, it, expect } from 'vitest';
import { resumeValidation, messageValidation, lignesAvecDetail } from '../src/app/pointage/validation-synthese.js';

const lundi = '2026-12-28';
const lea = { id: 1, nom: 'MARTIN', prenom: 'Léa' };
const paul = { id: 2, nom: 'GIRARD', prenom: 'Paul' };
const lignes = [
  { salarie: lea, jours: [420, 480, 0, 0, 0, 0, 0], jours_vides: ['2026-12-30'] },
  { salarie: paul, jours: [60, 0, 0, 0, 0, 0, 0], jours_vides: [] },
];
const base = { lignes, lundi, aujourdhui: '2026-12-30' };
const nom = (s) => `${s.nom} ${s.prenom}`;

describe('résumé avant validation des pointages', () => {
  it('semaine entière : salarié seul nommé, jours avec heures, total, jours à venir verrouillés', () => {
    const r = resumeValidation({ ...base, salaries: [1] });
    expect(r).toMatchObject({ du: '2026-12-28', au: '2027-01-03', nombre: 1, seul: lea, inconnus: 0, total: 900 });
    expect(r.jours).toEqual([{ date: '2026-12-28', minutes: 420 }, { date: '2026-12-29', minutes: 480 }]);
    expect(r.aVenir).toEqual(['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    const m = messageValidation(r, nom);
    expect(m).toContain('MARTIN Léa');
    expect(m).toContain('15:00');
    expect(m).toContain('Les jours à venir seront verrouillés eux aussi');
    expect(m).toContain('Jours travaillés sans pointage ni absence');
  });

  it('période à la journée : heures, jours vides et jours à venir limités à la période', () => {
    const r = resumeValidation({ ...base, salaries: [1, 2], du: '2026-12-28', au: '2026-12-28' });
    expect(r).toMatchObject({ nombre: 2, seul: null, total: 480, aVenir: [], vides: [] });
    const m = messageValidation(r, nom);
    expect(m).toContain('2 salarié(s)');
    expect(m).not.toContain('à venir');
  });

  it('salarié hors de la liste signalé, sans heures dit ; période hors semaine : rien', () => {
    const r = resumeValidation({ ...base, salaries: [3] });
    expect(r).toMatchObject({ nombre: 1, inconnus: 1, total: 0, seul: null });
    expect(messageValidation(r, nom)).toContain('Aucune heure retenue');
    expect(resumeValidation({ ...base, salaries: [1], du: '2026-12-30', au: '2026-12-29' })).toBeNull();
    expect(resumeValidation({ ...base, salaries: [1], au: '2027-01-04' })).toBeNull();
  });
});

describe('détail de la semaine ouverte', () => {
  const detail = { lundi, salarie: { id: 3 }, valide: null, saisie: [{ date: '2026-12-29', minutes: 60 }, { date: '2026-12-29', minutes: 30 }] };
  it('ajouté seulement pour la même semaine et un salarié hors de la liste', () => {
    expect(lignesAvecDetail(lignes, detail, lundi).at(-1).jours).toEqual([0, 90, 0, 0, 0, 0, 0]);
    expect(lignesAvecDetail(lignes, detail, '2027-01-04')).toBe(lignes);
    expect(lignesAvecDetail(lignes, { ...detail, salarie: lea }, lundi)).toBe(lignes);
  });
});
