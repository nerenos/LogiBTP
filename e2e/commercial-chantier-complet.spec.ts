import { test, expect, type Page } from '@playwright/test';
import { seConnecter, TAG_API } from './outils/connexion';
import {
  suffixe, patienterSurLimiteDebit, attendreMessage, confirmer, dialogue, attendreDocument, idDocument, numeroDocument,
  attendreStatut, attendreTotalHt, onglet, enregistrer, actionDocument, valider, confirmerValidation, transformer, ligneGrille, saisirCellule,
  saisirCelluleVerifiee, texteCellule, ajouterLigne, creerDevis, totalEntete, vueColonnes,
} from './outils/documents';

/**
 * Chantier complet (campagne T1223d, scénario S10) : devis accepté, commande dans un marché à 5 % de retenue, acompte de
 * 20 %, trois situations et leurs factures d'avancement, avenant de 520 € HT, facture fausse annulée par avoir et situation
 * reprise à l'indice B, situation finale. Montants de l'audit, au centime :
 * marché de 7 828 € HT (6 392 € à 10 %, 1 436 € à 20 %), acompte 1 565,60 soumis à la TVA et déduit en HT par taux, à
 * l'avancement cumulé (391,40, 391,40, 367,02 pour la 3 bis, 415,78) : le total HT d'une facture est net de l'acompte ;
 * nets 1 641,45, 1 641,45, 1 941,21 (3 bis) et 1 886,77 (TVA arrondie par section de commande puis additionnée : un centime
 * d'écart possible avec un calcul par taux sur toute la facture) ; facturé 8 348 € HT ; retenue avant acompte, 466,32 (5 % de
 * 9 326,40 TTC).
 */
test.describe.serial('Cycle commercial : chantier complet, acompte, avenant, avoir et situation finale', { tag: TAG_API }, () => {
  test.describe.configure({ timeout: 150000 });

  const s = suffixe();
  const gros = { libelle: `Rénovation e2e ${s}`, qte: '10', unite: 'm2', pv: '639,2' };
  const second = { libelle: `Équipement e2e ${s}`, qte: '10', unite: 'm2', pv: '143,6' };
  const avenant = { libelle: `Travaux en plus e2e ${s}`, qte: '1', unite: 'u', pv: '520' };
  let page: Page;
  let marche = { id: 0, code: '' };
  let chantier = 0;
  const retenues: number[] = [];

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await patienterSurLimiteDebit(page);
    await seConnecter(page, 'admin');
  });

  test.afterAll(async () => { await page.close(); });

  const texteNet = async (libelle: string) => (await totalEntete(page, libelle).innerText()).replace(/\s+/g, ' ').trim();

  async function gestion() {
    await page.goto(`/fiche/marche/${marche.id}`);
    await page.getByRole('tab', { name: 'Gestion', exact: true }).click();
    await expect(page.getByRole('button', { name: /Nouvelle situation$/ })).toBeVisible();
  }

  /** Situation du marché, un pourcentage cumulé par ligne, validée. */
  async function situation(pourcents: Record<string, string>, totalHt: string) {
    await gestion();
    await page.getByRole('button', { name: /Nouvelle situation$/ }).click();
    await attendreMessage(page, /Situation ST\d{4}-\d+ créé/);
    await attendreDocument(page);
    await avancer(pourcents, totalHt);
  }

  async function avancer(pourcents: Record<string, string>, totalHt: string) {
    await onglet(page, 'Lignes');
    for (const [libelle, pct] of Object.entries(pourcents)) await saisirCellule(page, ligneGrille(page, libelle), '% cumul', pct);
    await enregistrer(page);
    // Libellés en clair, sans écart de calcul à arbitrer (S10-7)
    await expect(page.locator('#vue-lignes')).not.toContainText('&#');
    await expect(page.getByText(/écarts? de calcul/)).toHaveCount(0);
    await attendreTotalHt(page, totalHt);
    // État cumulé : rien à payer (RT-N2)
    await expect(totalEntete(page, 'Cumul TTC')).toBeVisible();
    await expect(totalEntete(page, 'Net à payer')).toHaveCount(0);
    await valider(page);
    await attendreStatut(page, 'Validé');
  }

  /** Facture de la situation ouverte : le net du brouillon, celui de la fenêtre de validation et celui de la pièce sont le même (S10-1). */
  async function facturer(totalHt: string, retenue: string, net: string) {
    await transformer(page, /Facture d'avancement/);
    await attendreMessage(page, 'Facture d\'avancement créé');
    await attendreTotalHt(page, totalHt);
    expect(await texteNet('Net à payer')).toBe(net);
    await actionDocument(page, 'Valider');
    const d = dialogue(page);
    await expect(d).toContainText('5,00 % du TTC');
    expect((await d.innerText()).replace(/\s+/g, ' ')).toContain(`Net à payer : ${net}`);
    expect((await d.innerText()).replace(/\s+/g, ' ')).toContain(`5,00 % du TTC : ${retenue}`);
    await d.getByRole('button', { name: 'Valider', exact: true }).click();
    await attendreStatut(page, 'Validé');
    expect(await texteNet('Net à payer')).toBe(net);
    return { id: idDocument(page), numero: (await numeroDocument(page)).numero };
  }

  test('Devis à deux taux de TVA, accepté, et commande dans un marché à 5 % de retenue', async () => {
    await creerDevis(page, { objet: `Rénovation local e2e ${s}`, ligne: gros });
    await saisirCelluleVerifiee(page, await ajouterLigne(page, second), 'TVA', 'T20');
    await saisirCelluleVerifiee(page, ligneGrille(page, gros.libelle), 'TVA', 'T10');
    await enregistrer(page);
    await attendreTotalHt(page, '7 828,00');
    await valider(page);
    await actionDocument(page, 'Accepté par le client');
    await attendreStatut(page, 'Accepté');
    await transformer(page, /Commande client/);
    await actionDocument(page, 'Valider');
    const d = dialogue(page);
    await d.getByRole('group', { name: 'Nouveau chantier' }).getByRole('textbox', { name: 'Libellé', exact: true }).fill(`Chantier complet e2e ${s}`);
    await d.getByRole('button', { name: 'Valider la commande', exact: true }).click();
    await confirmerValidation(page);
    await attendreStatut(page, 'Validé');
    const ratt = page.getByRole('group', { name: 'Rattachement' });
    marche = {
      id: Number((await ratt.locator('a[href^="/fiche/marche/"]').getAttribute('href'))!.split('/').pop()),
      code: await ratt.getByRole('textbox', { name: 'Marché', exact: true }).inputValue(),
    };
    chantier = Number((await ratt.locator('a[href^="/fiche/chantier/"]').getAttribute('href'))!.split('/').pop());

    await page.goto(`/fiche/marche/${marche.id}`);
    await page.getByRole('button', { name: 'Modifier', exact: true }).click();
    const retenue = page.locator('.fiche-champ[data-champ="retenue_pct"] input');
    await retenue.fill('5');
    await retenue.press('Tab');
    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Modifier', exact: true })).toBeVisible();
  });

  test('Acompte de 20 % demandé, reçu validé', async () => {
    await gestion();
    const bloc = page.locator('[data-acomptes]');
    await bloc.locator('[data-a="valeur"]').fill('20');
    await bloc.locator('[data-demander]').click();
    await attendreMessage(page, /Demande d'acompte créée/);
    await gestion();
    await expect(bloc.locator('tbody tr')).toContainText(/1\s565,60/);
    await bloc.locator('[data-emettre]').click();
    await attendreMessage(page, /Reçu d'acompte créé/);
    await gestion();
    const recu = bloc.locator('tbody tr td').nth(5).locator('a');
    await page.goto((await recu.getAttribute('href'))!);
    await attendreDocument(page);
    await valider(page);
  });

  test('Situations n° 1 (25 %) et n° 2 (50 %), factures nettes de la retenue et de l’acompte', async () => {
    await situation({ [gros.libelle]: '25', [second.libelle]: '25' }, '1 957,00');
    await facturer('1 565,60', '109,43', '1 641,45');
    await situation({ [gros.libelle]: '50', [second.libelle]: '50' }, '3 914,00');
    await facturer('1 565,60', '109,43', '1 641,45');
    retenues.push(109.43, 109.43);
  });

  test('Avenant de 520 € HT créé depuis le marché', async () => {
    await gestion();
    await page.getByRole('button', { name: /Avenant$/ }).click();
    await attendreDocument(page);
    // Vue par défaut d'une commande : prix net seulement ; « Complet » pour saisir le PV
    await onglet(page, 'Lignes');
    await vueColonnes(page, /^Complet/);
    await saisirCelluleVerifiee(page, await ajouterLigne(page, avenant), 'TVA', 'T10');
    await enregistrer(page);
    await attendreTotalHt(page, '520,00');
    // Commande sans devis accepté : validée, déjà comptée au marché
    await valider(page);
    await attendreStatut(page, 'Validé');
    await gestion();
    await expect(page.locator('table.tableau-gestion').first().locator('tfoot')).toContainText(/8\s348,00/);
  });

  test('Facture fausse : avoir, situation reprise à l’indice B, facture n° 3 bis', async () => {
    await situation({ [gros.libelle]: '75', [second.libelle]: '75', [avenant.libelle]: '100' }, '6 391,00');
    const fausse = await facturer('2 061,22', '138,03', '2 159,19');
    await actionDocument(page, 'Annuler par avoir…');
    await expect(dialogue(page)).toContainText(fausse.numero);
    await confirmer(page);
    await attendreMessage(page, /avoir\(s\) d'annulation créé\(s\) ; dernière situation remise en cours/);
    await expect(dialogue(page)).toContainText('Ouvrir la situation remise en cours ?');
    const [fenetre] = await Promise.all([page.context().waitForEvent('page'), confirmer(page)]);
    await attendreStatut(page, 'Annulé');
    await fenetre.close();

    // Avoir en négatif dans la liste (S10-6)
    await page.goto(`/liste/factures?marche=${marche.code}`);
    await expect(page.locator('table tbody tr').filter({ hasText: /AV\d{4}-\d+/ })).toContainText(/[-−]2\s061,22/);

    await page.goto(`/liste/situations?marche=${marche.code}`);
    await page.locator('table tbody tr').filter({ hasText: 'Brouillon' }).dblclick();
    await attendreDocument(page);
    expect((await numeroDocument(page)).indice).toBe('B');
    await onglet(page, 'Lignes');
    expect(await texteCellule(page, ligneGrille(page, gros.libelle), '% cumul')).toContain('75');
    await avancer({ [avenant.libelle]: '50' }, '6 131,00');
    await facturer('1 849,98', '123,73', '1 941,21');
    retenues.push(123.73);
  });

  test('Situation finale depuis le menu : marché facturé à 100 %, mêmes montants partout', async () => {
    // Menu ＋ : le marché d'abord (Q20) ; abandon : aucune situation vide
    const brouillons = page.locator('table tbody tr').filter({ hasText: 'Brouillon' });
    await page.goto('/document/nouveau?type=V_SITUATION');
    await expect(dialogue(page)).toContainText('choisir le marché');
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL(/\/liste\/situations/);
    await page.goto(`/liste/situations?marche=${marche.code}`);
    await expect(page.locator('table tbody tr').filter({ hasText: /ST\d{4}-\d+/ }).first()).toBeVisible();
    await expect(brouillons).toHaveCount(0);

    await page.goto('/document/nouveau?type=V_SITUATION');
    await dialogue(page).getByRole('searchbox').fill(marche.code);
    await dialogue(page).getByText(marche.code, { exact: true }).first().dblclick();
    await attendreDocument(page);
    await avancer({ [gros.libelle]: '100', [second.libelle]: '100', [avenant.libelle]: '100' }, '8 348,00');
    await facturer('1 801,22', '123,73', '1 886,77');
    retenues.push(123.73);
    expect(retenues.reduce((t, r) => t + r, 0)).toBeCloseTo(466.32, 2);

    await gestion();
    const pied = page.locator('table.tableau-gestion').first().locator('tfoot th');
    const montants = (await pied.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim());
    expect(montants.slice(-2)).toEqual(['8 348,00', '0,00']);
    // Bandeau de la fiche au centime, égal au récapitulatif (C-N2)
    await expect(page.getByText(/^8\s348,00\s€ \(100 %\)$/)).toBeVisible();
    // Acompte entièrement déduit
    const acompte = page.locator('[data-acomptes] tbody tr td');
    await expect(acompte.nth(6)).toHaveText(/1\s565,60/);
    await expect(acompte.nth(7)).toHaveText('0,00');
  });

  test('Rentabilité : la facture de la situation reprise ne s’ajoute pas au budget (S10-9)', async () => {
    const recalcul = await page.request.post(`/api/rentabilite/chantiers/${chantier}/recalculer`);
    expect(recalcul.ok()).toBe(true);
    const detail = await (await page.request.get(`/api/rentabilite/chantiers/${chantier}`)).json() as { agregats: { indicateur: string; pv: string | number }[] };
    const total = (indicateur: string) => detail.agregats.filter((a) => a.indicateur === indicateur).reduce((t, a) => t + Number(a.pv), 0);
    expect([total('BUDGET'), total('FACTURE')]).toEqual([8348, 8348]);
  });
});
