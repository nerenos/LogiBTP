// Dates affichées par les seuls formateurs du socle (T1223d, R8) : aucun formateur local dans les écrans du client et des modules.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const RACINE = join(import.meta.dirname, '../..');
const DOSSIERS = ['client/src', ...readdirSync(join(RACINE, 'modules')).map((m) => `modules/${m}/js/ui`)].filter((d) => existsSync(join(RACINE, d)));
const INTERDITS = [
  [/reverse\(\)\.join\('\/'\)/, 'formatJour'],
  [/slice\(8, 10\)\}\/\$\{/, 'formatJour'],
  [/replace\('T', ' '\)/, 'formatJourHeure'],
  [/toLocale(?:Date|Time)?String\('fr-FR'/, 'formatDate, formatDateHeure ou formatNombre'],
];

describe('Formateurs de dates', () => {
  it('aucun écran n’a son propre formateur', () => {
    const ecarts = DOSSIERS.flatMap((d) => readdirSync(join(RACINE, d), { recursive: true })
      .filter((f) => f.endsWith('.js') && !f.includes('node_modules'))
      .flatMap((f) => {
        const chemin = join(RACINE, d, f);
        return readFileSync(chemin, 'utf8').split('\n').flatMap((ligne, i) => INTERDITS.filter(([r]) => r.test(ligne))
          .map(([, nom]) => `${relative(RACINE, chemin)}:${i + 1} : employer ${nom} du socle`));
      }));
    expect(ecarts).toEqual([]);
  });
});
