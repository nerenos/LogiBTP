import { expect, type Browser, type Page } from '@playwright/test';
import { compteDeTest, connecterCompte } from './connexion';
import { patienterSurLimiteDebit } from './documents';

/** Technicien des scénarios du terrain (réception, SAV) : salarié de la base de démonstration, compte créé au premier passage. */
export const TECHNICIEN = Object.freeze({ nom: 'Mercier', prenom: 'Grégoire', compte: process.env.E2E_TECHNICIEN_ID || 'e2e_sav' });

/** Page de téléphone du technicien, connecté (compte préparé par la page de l'administrateur) ; à fermer avec son contexte. */
export async function pageTechnicien(browser: Browser, admin: Page): Promise<Page> {
  const preparer = () => compteDeTest(admin, { identifiant: TECHNICIEN.compte, personne: `${TECHNICIEN.prenom} ${TECHNICIEN.nom}`, profil: 'ADMIN' });
  // Deux scénarios lancés ensemble au premier passage : le compte créé par l'autre entre-temps est repris.
  const { mdp } = await preparer().catch(preparer);
  const contexte = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await contexte.newPage();
  await patienterSurLimiteDebit(page);
  await connecterCompte(page, TECHNICIEN.compte, mdp);
  return page;
}

/** Signature tracée dans la première zone de signature de la page. */
export async function signer(page: Page) {
  const zone = page.locator('[data-signature] canvas');
  await zone.scrollIntoViewIfNeeded();
  const b = (await zone.boundingBox())!;
  await page.mouse.move(b.x + 20, b.y + 20);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height - 15, { steps: 5 });
  await page.mouse.move(b.x + b.width - 25, b.y + 20, { steps: 5 });
  await page.mouse.up();
}

/** Lecture de l'API par la page connectée, reprise après la limite de débit (429). */
export async function lire<T>(page: Page, chemin: string): Promise<T> {
  let r = await page.request.get(`/api${chemin}`);
  for (let essai = 0; r.status() === 429 && essai < 6; essai += 1) {
    await page.waitForTimeout(5000);
    r = await page.request.get(`/api${chemin}`);
  }
  expect(r.ok(), `GET ${chemin} : ${r.status()}`).toBe(true);
  return r.json() as Promise<T>;
}
