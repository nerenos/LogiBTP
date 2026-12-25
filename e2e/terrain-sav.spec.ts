import { test, expect, type Page } from '@playwright/test';
import { seConnecter, TAG_API } from './outils/connexion';
import { suffixe, patienterSurLimiteDebit, attendreMessage, attendreDocument, dialogue, onglet, confirmer } from './outils/documents';
import { depotE2e, quantiteDepot, pieceStockValidee, STOCK, type Lieu } from './outils/stock';
import { choisirOption } from './outils/sous-traitance';
import { pageTechnicien, signer, lire } from './outils/terrain';

/**
 * SAV sur le terrain (T1223d, S14-1 à S14-3) : équipement hors garantie enregistré par son numéro de série et une
 * désignation (sans article) ; demande d'intervention du technicien sur cet équipement ; bon d'une heure avec deux
 * parpaings pris au dépôt ; stock décrémenté ; facture brouillon de deux lignes, au prix des articles ; intervention
 * dans l'historique de l'équipement.
 */
test.describe.serial("SAV : demande, bon d'intervention, facture", { tag: TAG_API }, () => {
  test.describe.configure({ timeout: 90000 });

  const s = suffixe();
  const numero = `PORTE-${s}`;
  const objet = `Porte bloquée e2e ${s}`;
  let page: Page;
  let terrain: Page;
  let depot: Lieu;
  let depart = 0;
  let equipement = 0;
  let ordre = 0;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await patienterSurLimiteDebit(page);
    await seConnecter(page, 'admin');
    terrain = await pageTechnicien(browser, page);
  });

  test.afterAll(async () => { await terrain?.context().close(); await page.close(); });

  test('Préparation : stock du véhicule, article de main-d’œuvre SAV', async () => {
    depot = await depotE2e(page, 'Véhicule SAV e2e');
    await pieceStockValidee(page, 'S_ENTREE', { objet: `Entrée SAV e2e ${s}`, lieux: { Destination: depot.code }, lignes: [{ ...STOCK.PARPAING, qte: '10' }] });
    depart = await quantiteDepot(page, depot, STOCK.PARPAING.code);
    const r = await page.request.put('/api/execution/sav-parametres', { data: { article: 'MOPLB' } });
    expect(r.ok()).toBe(true);
  });

  test('Équipement installé sans article, chantier du client, garantie échue', async () => {
    await page.goto('/sav/equipement/nouveau');
    // Page de création encore dans le DOM à l'ouverture de la fiche créée.
    const fiche = page.locator('.page-parametres.page-equipement').last();
    await fiche.locator('[data-numero]').fill(numero);
    await fiche.locator('[data-libelle]').fill('Porte sectionnelle');
    await choisirOption(page, fiche.locator('[data-lieu]').getByRole('combobox'), STOCK.CHANTIER);
    await fiche.locator('[data-pose]').fill('2023-01-10');
    await fiche.locator('[data-mois]').fill('12');
    await fiche.locator('[data-enregistrer]').click();
    await expect(page).toHaveURL(/\/sav\/equipement\/\d+$/);
    equipement = Number(page.url().split('/').pop());
    await expect(fiche).toContainText('Garantie échue');
  });

  test('Demande d’intervention du technicien sur l’équipement', async () => {
    await terrain.goto('/terrain?onglet=sav');
    await terrain.locator('[data-nouvelle]').click();
    const d = dialogue(terrain);
    await d.locator('[data-objet]').fill(objet);
    await choisirOption(terrain, d.locator('[data-chantier]').getByRole('combobox'), STOCK.CHANTIER);
    const combo = d.locator('[data-equipement]').getByRole('combobox');
    await combo.click();
    await combo.fill(numero);
    await terrain.getByRole('option', { name: new RegExp(`^${numero}`) }).click();
    await d.getByRole('button', { name: 'Créer', exact: true }).click();
    await expect(terrain).toHaveURL(/\/terrain\/sav\/\d+$/);
    ordre = Number(terrain.url().split('/').pop());
    const carte = terrain.locator('[data-carte-equipement]');
    await expect(carte).toContainText(`${numero} Porte sectionnelle`);
    await expect(carte).toContainText('Garantie échue');
  });

  test('Bon : une heure, deux parpaings du véhicule, signature ; stock décrémenté', async () => {
    const zone = terrain.locator('[data-sav]');
    await zone.locator('[data-constat]').fill('Seuil descellé');
    await zone.locator('[data-travaux]').fill('Seuil repris');
    await zone.locator('[data-heures]').fill('1h');
    await choisirOption(terrain, zone.locator('[data-depot]').getByRole('combobox'), depot.code);
    // Article en stock du dépôt choisi seulement
    await choisirOption(terrain, zone.locator('[data-article]').getByRole('combobox'), STOCK.PARPAING.code);
    await zone.locator('[data-quantite]').fill('2');
    await zone.locator('[data-ajouter-piece]').click();
    await expect(zone.locator('[data-pieces] li')).toHaveCount(1);
    await zone.locator('[data-courriel]').fill('');
    await zone.locator('[data-nom]').fill('Client e2e');
    await signer(terrain);
    await zone.locator('[data-signer]').click();
    await expect(zone.locator('[data-resultat]')).toContainText('Compte rendu enregistré.', { timeout: 30000 });
    await expect(zone.locator('[data-resultat]')).not.toContainText('à sortir du stock');
    expect(await quantiteDepot(page, depot, STOCK.PARPAING.code)).toBe(depart - 2);
  });

  test('Facture brouillon de deux lignes, sans seconde sortie de stock', async () => {
    await page.goto(`/document/${ordre}`);
    await attendreDocument(page);
    await onglet(page, 'Entête');
    const bloc = page.locator('[data-facturation-sav]');
    await expect(bloc).toContainText('1,00 h de temps, 1 pièce(s) du stock', { timeout: 15000 });
    await expect(bloc.locator('[data-equipement-sav] input')).toHaveValue(new RegExp(numero));
    await expect(bloc).not.toContainText('sous garantie');
    const creation = page.waitForResponse((r) => r.url().endsWith(`/documents/${ordre}/facturation-sav`) && r.request().method() === 'POST');
    await bloc.locator('[data-facturer]').click();
    await confirmer(page);
    const { ent_id: facture } = await (await creation).json();
    await attendreMessage(page, /Facture brouillon .* créée/);
    const { lignes } = await lire<{ lignes: { lig_art_id: number | null; lig_code: string; lig_qte: string; lig_unt_code: string; lig_montant_ht: string }[] }>(page, `/documents/${facture}`);
    const prix = lignes.filter((l) => l.lig_art_id);
    expect(prix.map((l) => [l.lig_code.split(':').pop(), Number(l.lig_qte), l.lig_unt_code])).toEqual([['MOPLB', 1, 'h'], [STOCK.PARPAING.code, 2, 'u']]);
    for (const l of prix) expect(Number(l.lig_montant_ht)).toBeGreaterThan(0);
    expect(await quantiteDepot(page, depot, STOCK.PARPAING.code)).toBe(depart - 2);
  });

  test('Historique de l’équipement', async () => {
    await page.goto(`/sav/equipement/${equipement}`);
    const ligne = page.locator('.page-parametres.page-equipement tr').filter({ hasText: objet });
    await expect(ligne).toContainText('Seuil repris');
    await expect(ligne).toContainText('Terminée');
  });
});
