import { test, expect, type Page } from '@playwright/test';
import { seConnecter, TAG_API } from './outils/connexion';
import {
  suffixe, patienterSurLimiteDebit, attendreDocument, attendreMessage, attendreStatut, attendreTotalHt, onglet, enregistrer, valider, transformer,
  actionDocument, dialogue, ligneGrille, saisirDansDialogue,
} from './outils/documents';
import {
  creerPieceAchat, pieceOuverte, saisirReferenceExterne, transformerPartiellement, reglerEcheance, echeanceOuverte, validerEtAccepter, type PieceAchat,
} from './outils/achats';

/**
 * Chaîne complète des achats (campagne T1223d, scénario S8) : commande de deux lignes, réception en deux fois, ligne
 * soldée à la main puis commande close, retour → avoir au prix de la commande, facture et règlement.
 */
test.describe.serial('Chaîne complète des achats', { tag: TAG_API }, () => {
  test.describe.configure({ timeout: 60000 });

  const s = suffixe();
  const vis = { libelle: `Vis e2e ${s}`, qte: '10', unite: 'u', pv: '9,80' };
  const colle = { libelle: `Colle e2e ${s}`, qte: '5', unite: 'u', pv: '6,30' };

  let page: Page;
  let commande: PieceAchat;
  let livraison: PieceAchat;
  let retour: PieceAchat;

  const ouvrir = async (p: PieceAchat) => { await page.goto(`/document/${p.id}`); await attendreDocument(page); };

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await patienterSurLimiteDebit(page);
    await seConnecter(page, 'admin');
  });

  test.afterAll(async () => { await page.close(); });

  test('Transformation d’un brouillon refusée, puis lignes choisies avec leur montant', async () => {
    commande = await creerPieceAchat(page, 'A_COMMANDE', { objet: `Commande quincaillerie e2e ${s}`, lignes: [vis, colle] });
    await attendreTotalHt(page, '129,50');
    await actionDocument(page, 'Transformer…');
    await expect(dialogue(page)).toContainText(/validez-le d'abord/);
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await validerEtAccepter(page);
    await actionDocument(page, 'Transformer…');
    await dialogue(page).getByRole('checkbox', { name: 'Choisir les lignes et les quantités' }).check();
    await dialogue(page).getByRole('button', { name: /Bon de livraison fournisseur/ }).click();
    const lignes = dialogue(page);
    await expect(lignes).toContainText(/Montant HT des lignes choisies : 129,50/);
    await lignes.locator('tbody tr').filter({ hasText: colle.libelle }).getByRole('checkbox').uncheck();
    await expect(lignes).toContainText(/Montant HT des lignes choisies : 98,00/);
    await lignes.getByRole('button', { name: 'Annuler', exact: true }).click();
  });

  test('Ligne soldée à la main, puis solde annulé', async () => {
    await transformerPartiellement(page, /Bon de livraison fournisseur/, { [vis.libelle]: '6', [colle.libelle]: null });
    livraison = await pieceOuverte(page);
    await valider(page);
    await attendreStatut(page, 'Validé');

    await ouvrir(commande);
    await onglet(page, 'Lignes');
    await ligneGrille(page, colle.libelle).locator('td.col-libelle').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Solder la ligne…' }).click();
    await saisirDansDialogue(page, 'Article arrêté par le fournisseur', 'Solder');
    await attendreMessage(page, 'Ligne soldée');
    await onglet(page, 'Lignes');
    await expect(ligneGrille(page, colle.libelle).locator('.solde-ferme')).toHaveText('soldée');
    await ligneGrille(page, colle.libelle).locator('td.col-libelle').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Annuler le solde de la ligne' }).click();
    await attendreMessage(page, /Solde annulé/);
    await onglet(page, 'Lignes');
    await expect(ligneGrille(page, colle.libelle).locator('.solde-ferme')).toHaveCount(0);
  });

  test('Commande close : plus rien à recevoir', async () => {
    await actionDocument(page, '🏁 Clore la commande…');
    await saisirDansDialogue(page, 'Fin de chantier', 'Clore');
    await attendreMessage(page, /Commande close/);
    await attendreStatut(page, 'Soldé');
  });

  test('Retour transformé en avoir au prix de la commande', async () => {
    await ouvrir(livraison);
    await transformer(page, /Facture fournisseur/);
    const facture = await pieceOuverte(page);
    await attendreTotalHt(page, '58,80');
    await saisirReferenceExterne(page, `F-QUI-${s}`);
    await enregistrer(page);
    await valider(page);
    await attendreStatut(page, 'Validé');

    await ouvrir(livraison);
    await transformerPartiellement(page, /Bon de retour fournisseur/, { [vis.libelle]: '2' });
    retour = await pieceOuverte(page);
    await valider(page);
    await attendreStatut(page, 'Validé');
    await transformer(page, /Avoir fournisseur/);
    const avoir = await pieceOuverte(page);
    expect(avoir.numero).toMatch(/^AF\d{4}-\d+$/);
    await attendreTotalHt(page, '19,60');
    await saisirReferenceExterne(page, `AV-QUI-${s}`);
    await enregistrer(page);
    await valider(page);
    await attendreStatut(page, 'Validé');

    // Facture de 58,80 HT (70,56 TTC) réglée en entier : l'avoir reste à imputer sur une facture suivante.
    await ouvrir(facture);
    await onglet(page, 'Règlements');
    await page.locator('#vue-reglements').getByRole('link', { name: /Règlements du tiers/ }).click();
    await reglerEcheance(page, facture.numero, '70,56', `VIR-QUI-${s}`);
    await expect(echeanceOuverte(page, facture.numero)).toHaveCount(0);
  });
});
