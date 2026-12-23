import { test, expect, type Page } from '@playwright/test';
import { seConnecter, TAG_API } from './outils/connexion';
import { suffixe, patienterSurLimiteDebit } from './outils/documents';
import { depotE2e, quantiteDepot, motifQuantite, pieceStockValidee, quantiteEnStock, STOCK, type Lieu } from './outils/stock';

/**
 * Stock, partie 1 : mouvements d'un dépôt réemployé d'un passage à l'autre (quantités relatives au stock au départ).
 * Entrée de 1 000 parpaings et 40 plaques → transfert de 300 parpaings vers un chantier (consommés) → sortie de 100
 * parpaings et 15 plaques → état du stock : 600 parpaings, 25 plaques.
 */
test.describe.serial('Stock : entrée, transfert et sortie d’un dépôt', { tag: TAG_API }, () => {
  test.describe.configure({ timeout: 90000 });

  const s = suffixe();
  let page: Page;
  let depot: Lieu;
  const depart = { parpaing: 0, plaque: 0 };

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await patienterSurLimiteDebit(page);
    await seConnecter(page, 'admin');
  });

  test.afterAll(async () => { await page.close(); });

  test('Dépôt de stock', async () => {
    depot = await depotE2e(page, 'Dépôt e2e mouvements');
    expect(depot.code).not.toBe('');
    depart.parpaing = await quantiteDepot(page, depot, STOCK.PARPAING.code);
    depart.plaque = await quantiteDepot(page, depot, STOCK.PLAQUE.code);
  });

  test('Entrée de stock dans le dépôt', async () => {
    await pieceStockValidee(page, 'S_ENTREE', {
      objet: `Entrée e2e ${s}`, lieux: { Destination: depot.code },
      lignes: [{ ...STOCK.PARPAING, qte: '1000' }, { ...STOCK.PLAQUE, qte: '40' }],
    });
    // Pièce de stock : lignes en unité de stock (T1223a, lot 10) : parpaing à l'unité, plaque au m²
    await expect(await quantiteEnStock(page, depot, STOCK.PARPAING.libelle)).toContainText(motifQuantite(depart.parpaing + 1000, 'u'));
    await expect(await quantiteEnStock(page, depot, STOCK.PLAQUE.libelle)).toContainText(motifQuantite(depart.plaque + 40, 'm2', 2));
  });

  test('Transfert du dépôt vers un chantier qui consomme', async () => {
    await pieceStockValidee(page, 'S_TRANSFERT', {
      objet: `Transfert e2e ${s}`, lieux: { 'Origine (vide : entrée)': depot.code, 'Destination (vide : sortie)': STOCK.CHANTIER },
      lignes: [{ ...STOCK.PARPAING, qte: '300' }],
    });
    await expect(await quantiteEnStock(page, depot, STOCK.PARPAING.libelle)).toContainText(motifQuantite(depart.parpaing + 700, 'u'));
  });

  test('Sortie de stock du dépôt', async () => {
    await pieceStockValidee(page, 'S_SORTIE', {
      objet: `Sortie e2e ${s}`, lieux: { Origine: depot.code },
      lignes: [{ ...STOCK.PARPAING, qte: '100' }, { ...STOCK.PLAQUE, qte: '15' }],
    });
    await expect(await quantiteEnStock(page, depot, STOCK.PARPAING.libelle)).toContainText(motifQuantite(depart.parpaing + 600, 'u'));
    await expect(await quantiteEnStock(page, depot, STOCK.PLAQUE.libelle)).toContainText(motifQuantite(depart.plaque + 25, 'm2', 2));
  });
});
