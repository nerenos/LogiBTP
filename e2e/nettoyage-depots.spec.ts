import { test, expect } from '@playwright/test';
import { seConnecter, TAG_API } from './outils/connexion';
import { patienterSurLimiteDebit } from './outils/documents';

/**
 * Outil e2e (pas un scénario), joué seulement à la demande : les dépôts laissés par les anciens passages (un par
 * exécution, libellé suffixé d'un nombre) perdent la marque « Dépôt de stock » sur leur fiche chantier. Rien n'est
 * supprimé ; les dépôts nommés que les scénarios réemploient restent.
 *
 *   E2E_NETTOYER_DEPOTS=1 npx playwright test e2e/nettoyage-depots.spec.ts --project=chromium
 */
const ANCIEN_DEPOT_E2E = /^Dépôt (magasin |demandes |ordres |inventaire )?e2e \d+$/;

test('Nettoyage des dépôts e2e', { tag: TAG_API }, async ({ page }) => {
  test.skip(!process.env.E2E_NETTOYER_DEPOTS, 'Outil joué à la demande (E2E_NETTOYER_DEPOTS=1)');
  test.setTimeout(900000);
  await patienterSurLimiteDebit(page);
  await seConnecter(page, 'admin');
  const reponse = await page.request.get('/api/stock/lieux');
  expect(reponse.ok()).toBeTruthy();
  const anciens = ((await reponse.json()) as { id: number; libelle: string; depot: boolean }[])
    .filter((l) => l.depot && ANCIEN_DEPOT_E2E.test(l.libelle));
  for (const l of anciens) {
    await page.goto(`/fiche/chantier/${l.id}`);
    const marque = page.getByRole('group', { name: 'Stock' }).getByRole('checkbox').first();
    await expect(marque).toBeChecked({ timeout: 15000 });
    await marque.uncheck();
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect.poll(async () => {
      const lieux = (await (await page.request.get('/api/stock/lieux')).json()) as { id: number; depot: boolean }[];
      return lieux.find((x) => x.id === l.id)?.depot ?? false;
    }, { timeout: 15000 }).toBe(false);
  }
});
