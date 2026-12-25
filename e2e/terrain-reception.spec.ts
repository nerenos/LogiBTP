import { test, expect, type Page } from '@playwright/test';
import { seConnecter, TAG_API } from './outils/connexion';
import { suffixe, patienterSurLimiteDebit, valider } from './outils/documents';
import { creerOrdre, type Piece } from './outils/execution';
import { TECHNICIEN, pageTechnicien, signer, lire } from './outils/terrain';

/**
 * Réception d'un ordre de pose sur le terrain (T1223d, S11-3) : l'étape « Réception » de l'ordre ouvre la réception
 * signée, avec une réserve ; l'étape ne se termine pas d'un geste (refus du serveur) ; la réserve à lever est signalée
 * sur le marché du chantier.
 */
test.describe.serial('Réception de pose signée depuis l’ordre', { tag: TAG_API }, () => {
  test.describe.configure({ timeout: 90000 });

  /** Chantier de la démonstration qui a un marché de vente. */
  const CHANTIER = 'CH-2026-002';
  const s = suffixe();
  const reserve = `Joint à reprendre e2e ${s}`;
  let page: Page;
  let terrain: Page;
  let po: Piece;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await patienterSurLimiteDebit(page);
    await seConnecter(page, 'admin');
    terrain = await pageTechnicien(browser, page);
  });

  test.afterAll(async () => { await terrain?.context().close(); await page.close(); });

  test('Ordre de pose confié au technicien', async () => {
    po = await creerOrdre(page, 'E_PO', { objet: `Pose e2e ${s}`, chantier: CHANTIER, besoins: [{ libelle: `Pose châssis e2e ${s}`, qte: '1', unite: 'u', nature: 'MO_POSE' }] });
    await valider(page);
    const salaries = await lire<{ id: number; nom: string; prenom: string }[]>(page, '/stock/magasin/salaries');
    const technicien = salaries.find((x) => x.nom === TECHNICIEN.nom && x.prenom === TECHNICIEN.prenom)!;
    const r = await page.request.put(`/api/execution/documents/${po.id}`, { data: { etat: 'A_FAIRE', ressource: { type: 'SALARIE', id: String(technicien.id) } } });
    expect(r.ok(), await r.text()).toBe(true);
  });

  test('L’étape « Réception » ne se termine pas sans réception signée', async () => {
    const etapes = async () => (await lire<{ ordres: { ent_id: number; etapes: { code: string }[] }[] }>(terrain, `/terrain/etapes?ordres=${po.id}`)).ordres.find((o) => o.ent_id === po.id);
    expect((await etapes())?.etapes.some((e) => e.code === 'RECEPTION')).toBe(true);
    const r = await terrain.request.post('/api/terrain/etapes/valider', { data: { ent_id: po.id, code: 'RECEPTION' } });
    expect(r.ok()).toBe(false);
  });

  test('Réception avec une réserve, signée par le client', async () => {
    // Étapes d'avant la réception terminées : elle devient l'étape en cours de l'ordre.
    for (const code of ['PREPARATION', 'POSE']) {
      const r = await terrain.request.post('/api/terrain/etapes/valider', { data: { ent_id: po.id, code } });
      expect(r.ok(), await r.text()).toBe(true);
    }
    await terrain.goto('/terrain?onglet=ordres');
    await terrain.locator(`a[href="/terrain/reception/${po.id}"]`).first().click({ timeout: 15000 });
    const zone = terrain.locator('[data-reception]');
    await zone.locator('[data-etat="AVEC_RESERVES"]').click();
    await zone.locator('textarea[data-reserves]').fill(reserve);
    await zone.locator('[data-nom]').fill('Client e2e');
    await zone.locator('[data-courriel]').fill('');
    await signer(terrain);
    await zone.locator('[data-signer]').click();
    await expect(zone.locator('[data-resultat]')).not.toBeEmpty({ timeout: 30000 });
    // Ordre terminé par la réception : réserves lues au bureau.
    expect(JSON.stringify(await lire(page, `/execution/documents/${po.id}/reserves`))).toContain(reserve);
  });

  test('Réserve à lever signalée sur le marché du chantier', async () => {
    const refs = await lire<{ chantiers: { id: number; code: string }[]; marches: { id: number; cha_id: number; sens: string }[] }>(page, '/structure/referentiels');
    const chantier = refs.chantiers.find((c) => c.code === CHANTIER)!;
    const marche = refs.marches.find((m) => m.cha_id === chantier.id && m.sens !== 'ST');
    expect(marche, 'marché de vente du chantier (données de démonstration)').toBeTruthy();
    await page.goto(`/fiche/marche/${marche!.id}?onglet=retenue`);
    await expect(page.getByText(/réserves? de la réception de pose (reste|restent) à lever/)).toBeVisible({ timeout: 15000 });
  });
});
