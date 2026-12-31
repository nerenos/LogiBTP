import dns from 'node:dns';
import { defineConfig, devices } from '@playwright/test';
import { TAG_API } from './e2e/outils/connexion';

// Comptes et adresse des tests : e2e/.env (hors dépôt, modèle e2e/.env.exemple), facultatif.
try { process.loadEnvFile('e2e/.env'); } catch { /* fichier absent : variables du système seules */ }

/* Sociétés par sous-domaine (demo.localhost) : le navigateur résout « *.localhost », pas Node sous Windows (ENOTFOUND
   sur les appels de page.request) ; la résolution de ces seuls noms est ramenée à localhost. */
const hote = (nom: string) => (/\.localhost$/i.test(nom) ? 'localhost' : nom);
const { lookup } = dns;
const lookupPromesse = dns.promises.lookup;
dns.lookup = ((nom: string, ...reste: unknown[]) => (lookup as Function)(hote(nom), ...reste)) as typeof dns.lookup;
dns.promises.lookup = ((nom: string, ...reste: unknown[]) => (lookupPromesse as Function)(hote(nom), ...reste)) as typeof dns.promises.lookup;

/**
 * See https://playwright.dev/docs/test-configuration.
 */
export default defineConfig({
  testDir: './e2e',
  /* Run tests in files in parallel */
  fullyParallel: true,
  /* Fail the build on CI if you accidentally left test.only in the source code. */
  forbidOnly: !!process.env.CI,
  /* CI GitHub : ni API ni base ni comptes de test ; les scénarios étiquetés TAG_API se jouent sur un poste seulement. */
  grepInvert: process.env.CI ? new RegExp(TAG_API) : undefined,
  /* Retry on CI only */
  retries: process.env.CI ? 2 : 0,
  /* Opt out of parallel tests on CI. */
  workers: process.env.CI ? 1 : undefined,
  /* Reporter to use. See https://playwright.dev/docs/test-reporters */
  reporter: 'html',
  /* Shared settings for all the projects below. See https://playwright.dev/docs/api/class-testoptions. */
  use: {
    /* Base URL to use in actions like `await page.goto('')`. */
    baseURL: process.env.BASE_URL || 'http://localhost:5173',

    /* Collect trace when retrying the failed test. See https://playwright.dev/docs/trace-viewer */
    trace: 'on-first-retry',

    /* Service worker du client construit (aperçu : npm run apercu) bloqué : sinon les requêtes passent par lui et
       échappent à page.route (patienterSurLimiteDebit ne rejoue plus les 429). Sans effet sur le serveur Vite. */
    serviceWorkers: 'block',
  },

  /* Configure projects for major browsers */
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },

    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },

    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },

    /* Test against mobile viewports. */
    // {
    //   name: 'Mobile Chrome',
    //   use: { ...devices['Pixel 5'] },
    // },
    // {
    //   name: 'Mobile Safari',
    //   use: { ...devices['iPhone 12'] },
    // },

    /* Test against branded browsers. */
    // {
    //   name: 'Microsoft Edge',
    //   use: { ...devices['Desktop Edge'], channel: 'msedge' },
    // },
    // {
    //   name: 'Google Chrome',
    //   use: { ...devices['Desktop Chrome'], channel: 'chrome' },
    // },
  ],

  /* Run your local dev server before starting the tests */
  // webServer: {
  //   command: 'npm run start',
  //   url: 'http://localhost:3000',
  //   reuseExistingServer: !process.env.CI,
  // },
});
