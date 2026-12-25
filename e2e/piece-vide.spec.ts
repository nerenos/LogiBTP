import { test, expect } from '@playwright/test';
import { seConnecter, TAG_API } from './outils/connexion';
import { attendreMessage, patienterSurLimiteDebit } from './outils/documents';

// Campagne T1223d, plan 6, lot 4 (Q4, Q5) : « Nouveau » puis départ sans rien enregistrer.
test('Devis créé puis quitté sans saisie : retiré, et gardé s’il a été enregistré', { tag: TAG_API }, async ({ page }) => {
  await patienterSurLimiteDebit(page);
  await seConnecter(page, 'admin');
  const creer = async () => {
    await page.goto('/document/nouveau?type=V_DEVIS');
    await expect(page).toHaveURL(/\/document\/\d+/, { timeout: 15000 });
    await expect(page.locator('[data-action="enregistrer"]')).toBeEnabled({ timeout: 15000 });
    return Number(new URL(page.url()).pathname.split('/').pop());
  };
  const quitter = async () => {
    await page.locator('a[href="/"]').first().click();
    await expect(page).toHaveURL(/\/$/);
  };
  const vide = await creer();
  await quitter();
  await attendreMessage(page, /rien n’a été enregistré/);
  await expect.poll(async () => (await page.request.get(`/api/documents/${vide}`)).status(), { timeout: 30000 }).toBe(404);

  const garde = await creer();
  await page.locator('[data-action="enregistrer"]').click();
  await expect.poll(async () => (await (await page.request.get(`/api/documents/${garde}`)).json()).document?.ent_version, { timeout: 30000 }).toBe(2);
  // Sans nouvelle modification, « Enregistrer » ne crée pas de version.
  await page.locator('[data-action="enregistrer"]').click();
  await attendreMessage(page, /Rien à enregistrer/);
  await quitter();
  // Relue jusqu'à une réponse : la limite de débit (429) peut refuser la première lecture.
  await expect(async () => {
    const lu = await page.request.get(`/api/documents/${garde}`);
    expect(lu.status(), await lu.text()).toBe(200);
    expect((await lu.json()).document.ent_version).toBe(2);
  }).toPass({ intervals: [1000], timeout: 30000 });
  await expect(async () => {
    const retrait = await page.request.delete(`/api/documents/${garde}`);
    expect(retrait.ok(), await retrait.text()).toBeTruthy();
  }).toPass({ intervals: [1000], timeout: 30000 });
});
