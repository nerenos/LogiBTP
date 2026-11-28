import { test, expect, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ouvrirConnecte, TAG_API } from './outils/connexion';
import { patienterSurLimiteDebit } from './outils/documents';

/**
 * Audit d'accessibilité (axe-core, WCAG 2.1 AA) : n'échoue pas sur un défaut, écrit un rapport pour l'agent ui-auditor.
 * - test-results/a11y/rapport.json : résultats bruts regroupés par règle ;
 * - test-results/a11y/rapport.md : synthèse condensée (règle, impact, nombre, pages, premiers sélecteurs).
 * Périmètre actuel : liste des salariés, fiche salarié (chaque onglet), en thème clair et sombre.
 * Lancement (API démarrée, client en aperçu : npm run apercu --workspace client, BASE_URL de e2e/.env) :
 *   npx playwright test e2e/audit-a11y.spec.ts --project=chromium --trace off
 */

const TAGS_WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];
const THEMES = ['light', 'dark'] as const;
const DOSSIER = join('test-results', 'a11y');
const EXEMPLES_PAR_REGLE = 5;

type Noeud = { cible: string; html: string; resume: string };
type Constat = { page: string; theme: string; regle: string; impact: string; aide: string; url: string; noeuds: Noeud[] };

const constats: Constat[] = [];
const pagesAuditees: string[] = [];

async function scanner(page: Page, nom: string, theme: string) {
  const r = await new AxeBuilder({ page }).withTags(TAGS_WCAG).analyze();
  pagesAuditees.push(`${nom} (${theme})`);
  for (const v of r.violations) {
    constats.push({
      page: nom, theme, regle: v.id, impact: v.impact ?? 'inconnu', aide: v.help, url: v.helpUrl,
      noeuds: v.nodes.map((n) => ({ cible: n.target.join(' '), html: n.html.slice(0, 200), resume: (n.failureSummary ?? '').slice(0, 300) })),
    });
  }
}

/** Attend la fin des chargements (requêtes de l'API) avant de scanner. */
async function stabiliser(page: Page) {
  await page.waitForLoadState('networkidle').catch(() => undefined);
}

const ORDRE_IMPACT = ['critical', 'serious', 'moderate', 'minor', 'inconnu'];

function ecrireRapport() {
  mkdirSync(DOSSIER, { recursive: true });
  const parRegle = new Map<string, Constat[]>();
  for (const c of constats) parRegle.set(c.regle, [...(parRegle.get(c.regle) ?? []), c]);
  const regles = [...parRegle.entries()].sort(([, a], [, b]) => ORDRE_IMPACT.indexOf(a[0].impact) - ORDRE_IMPACT.indexOf(b[0].impact));

  writeFileSync(join(DOSSIER, 'rapport.json'), JSON.stringify({ pages: pagesAuditees, regles: Object.fromEntries(regles) }, null, 2));

  const l: string[] = [`# Audit axe — ${new Date().toISOString().slice(0, 10)}`, '', `Pages : ${pagesAuditees.join(', ')}`, ''];
  if (!regles.length) l.push('Aucune violation détectée par axe.');
  for (const [regle, cs] of regles) {
    const noeuds = cs.flatMap((c) => c.noeuds.map((n) => ({ ...n, ou: `${c.page} (${c.theme})` })));
    const uniques = [...new Map(noeuds.map((n) => [n.cible, n])).values()];
    l.push(`## ${regle} — ${cs[0].impact} — ${noeuds.length} nœud(s), ${uniques.length} sélecteur(s) distinct(s)`);
    l.push(`${cs[0].aide} (${cs[0].url})`, '');
    l.push(`Pages : ${[...new Set(cs.map((c) => `${c.page} (${c.theme})`))].join(', ')}`, '');
    for (const n of uniques.slice(0, EXEMPLES_PAR_REGLE)) {
      l.push(`- \`${n.cible}\` — ${n.ou}`, `  - \`${n.html.replace(/`/g, "'")}\``, `  - ${n.resume.replace(/\n/g, ' ')}`);
    }
    if (uniques.length > EXEMPLES_PAR_REGLE) l.push(`- … ${uniques.length - EXEMPLES_PAR_REGLE} autre(s) : voir rapport.json`);
    l.push('');
  }
  writeFileSync(join(DOSSIER, 'rapport.md'), l.join('\n'));
}

test.describe.serial('Audit accessibilité', { tag: TAG_API }, () => {
  test.afterAll(ecrireRapport);

  for (const theme of THEMES) {
    test(`Salariés : liste et fiche (${theme})`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.emulateMedia({ colorScheme: theme });

      await patienterSurLimiteDebit(page);
      await ouvrirConnecte(page, '/liste/salaries');
      const lignes = page.locator('table tbody tr');
      // Défaut du client (dev comme aperçu) : une ouverture sur quatre à six, la liste s'arrête après /api/structure/referentiels
      // sans appeler /api/listes (adresse sans ?vue=) ; la page est rechargée tant que la liste n'apparaît pas.
      await expect(async () => {
        if (!(await lignes.first().isVisible())) {
          await lignes.first().waitFor({ timeout: 8000 }).catch(async () => { await page.reload(); throw new Error('liste non affichée'); });
        }
      }).toPass({ timeout: 45000 });
      await stabiliser(page);
      await scanner(page, 'Liste des salariés', theme);

      await lignes.first().locator('td').nth(1).dblclick();
      await expect(page).toHaveURL(/\/fiche\/salarie\/\d+/);
      await expect(page.locator('[data-champ]').first()).toBeVisible({ timeout: 15000 });
      await stabiliser(page);
      // Onglets de la fiche (module Fiche : .fiche-onglets [data-section]), rendus à nouveau à chaque clic.
      const onglets = page.locator('.fiche-onglets [data-section]');
      const sections = await onglets.evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.section!));
      if (!sections.length) await scanner(page, 'Fiche salarié', theme);
      for (const section of sections) {
        const onglet = page.locator(`.fiche-onglets [data-section="${section}"]`);
        const titre = (await onglet.getAttribute('data-titre')) ?? (await onglet.innerText()).trim();
        await onglet.click();
        await expect(onglet).toHaveClass(/actif/);
        await stabiliser(page);
        await scanner(page, `Fiche salarié — ${titre}`, theme);
      }
    });
  }
});
