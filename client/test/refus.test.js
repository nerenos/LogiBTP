import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { ErreurApi, ACTION_DROIT } from '@logibtp/socle';
import { existe, motifRefus } from '@logibtp/socle/dictionnaire';
import { ROUTES } from '../src/app/pages/index.js';
import { peutCreerEquipe, peutModifierEquipe, servicesCreation } from '../src/app/ressources/equipes.js';

const racine = fileURLToPath(new URL('../..', import.meta.url));

/** Codes littéraux de `ExceptionMetier.AccesRefuse("…")` du serveur, hors tests. */
function codesServeur() {
  const codes = new Set();
  const lire = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) { if (!/^(bin|obj|node_modules|js|dist)$|Tests$/.test(e.name)) lire(path.join(d, e.name)); } else if (e.name.endsWith('.cs')) {
        for (const m of fs.readFileSync(path.join(d, e.name), 'utf8').matchAll(/AccesRefuse\("([^"]+)"\)/g)) codes.add(m[1]);
      }
    }
  };
  lire(path.join(racine, 'src'));
  lire(path.join(racine, 'modules'));
  return [...codes].sort();
}

describe('refus lisibles (T1223d, lot 1.5)', () => {
  it('chaque droit refusé par le serveur a son motif métier', () => {
    const codes = codesServeur();
    expect(codes.length).toBeGreaterThan(20);
    expect(codes.filter((c) => !existe(`refus.${c}`))).toEqual([]);
    expect(Object.values(ACTION_DROIT).filter((c) => ['CONSULTER', 'MODIFIER', 'VALIDER', 'CREER', 'SUPPRIMER', 'DEVERROUILLER', 'FORCER', 'PARAMETRER'].includes(c) && !existe(`refus.${c}`))).toEqual([]);
  });

  it('chaque nœud racine du catalogue des droits a son motif', () => {
    const source = fs.readFileSync(path.join(racine, 'src/LogiBTP.Api/Btp/SpecialisationDroitsBtp.cs'), 'utf8');
    const noeuds = [...source.matchAll(/^\s*(?:n\.Add\()?new\("([a-z_]+)", "/gm)].map((m) => m[1]);
    expect(noeuds).toContain('comptabilite');
    expect(noeuds.filter((n) => !motifRefus(n))).toEqual([]);
    expect(ROUTES.filter((r) => r.droit && !motifRefus(r.droit)).map((r) => r.nom)).toEqual([]);
  });

  it('un 403 affiche le motif, jamais le code', () => {
    const e = new ErreurApi(403, 'ACCES_REFUSE', 'Droit VALIDER_CONGES refusé', { refus: 'VALIDER_CONGES' });
    expect(e.message).toMatch(/profils RH/);
    expect(e.message).not.toContain('VALIDER_CONGES');
  });
});

describe('équipes : écran grisé selon les droits (S13-1)', () => {
  const equipe = { id: 1, srv_id: 4 };
  it('SAISIE sans service : ni création ni modification', () => {
    const d = { creer: false, modifier: false, services: [] };
    expect([peutCreerEquipe(d), peutModifierEquipe(d, equipe), peutModifierEquipe(d, { srv_id: null })]).toEqual([false, false, false]);
  });
  it('responsable : les équipes de ses services', () => {
    const d = { creer: false, modifier: false, services: [4] };
    expect([peutCreerEquipe(d), peutModifierEquipe(d, equipe), peutModifierEquipe(d, { srv_id: 5 })]).toEqual([true, true, false]);
    expect(servicesCreation(d)).toEqual([4]);
  });
  it('droit « Équipes (toutes) » ou droits non lus : rien de grisé', () => {
    for (const d of [{ creer: true, modifier: true, services: [] }, null]) {
      expect([peutCreerEquipe(d), peutModifierEquipe(d, equipe), servicesCreation(d)]).toEqual([true, true, null]);
    }
  });
});
