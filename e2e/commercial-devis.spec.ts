import { test, expect, type Page } from '@playwright/test';
import { seConnecter, connecterCompte, compteDeTest, TAG_API } from './outils/connexion';
import {
  TIERS, suffixe, patienterSurLimiteDebit, attendreMessage, confirmer, saisirDansDialogue, choisirDansListe, attendreDocument, idDocument, numeroDocument,
  attendreStatut, attendreTotalHt, onglet, enregistrer, actionDocument, valider, ligneGrille, saisirCellule, texteCellule, creerDevis, totalEntete, dialogue,
} from './outils/documents';
import { CRM, comboNote, enregistrerNote, ligneNote, ouvrirNotes, pageNote } from './outils/crm';
import { choisirDansCombo } from './outils/planning';

/**
 * Cycle commercial, partie 1 : de la demande du CRM au devis accepté.
 * Demande → projet → devis rattaché au projet → envoi → révision (indice B) → copie → retour à une version
 * précédente → validation par le client. Les étapes s'enchaînent (une seule page, ordre imposé).
 */
test.describe.serial('Cycle commercial : demande, projet et devis', { tag: TAG_API }, () => {
  test.describe.configure({ timeout: 90000 });

  const s = suffixe();
  const objetDemande = `Rénovation hall e2e ${s}`;
  const objetDevis = `Devis rénovation hall e2e ${s}`;
  const ligne = { libelle: `Maçonnerie hall e2e ${s}`, qte: '10', unite: 'm2', pv: '40' };

  let page: Page;
  let projet = '';
  let devis = { id: 0, numero: '', objet: objetDevis };
  let indiceB = 0;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await patienterSurLimiteDebit(page);
    await seConnecter(page, 'admin');
  });

  test.afterAll(async () => { await page.close(); });

  test('Création d’une demande dans le CRM', async () => {
    await page.goto('/crm/demande/nouveau');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Nouvelle demande');

    await page.getByRole('textbox', { name: 'Objet', exact: true }).fill(objetDemande);
    // Tiers : liste des tiers de l'annuaire (bouton « … » du champ)
    await page.getByRole('button', { name: /^Tiers/ }).click();
    await choisirDansListe(page, TIERS.CLIENT);
    await expect(page.getByRole('link', { name: TIERS.CLIENT })).toBeVisible();
    await page.getByRole('textbox', { name: 'Origine', exact: true }).fill('Appel d’offres');
    await page.getByRole('textbox', { name: 'Montant estimé (HT)', exact: true }).fill('25000');

    await page.getByRole('button', { name: 'Enregistrer', exact: true }).click();
    await attendreMessage(page, 'Demande enregistrée');
    await expect(page).toHaveURL(/\/crm\/demande\/\d+$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(new RegExp(`DEM-\\d{4}-\\d+ – ${objetDemande}`));
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Veille');
  });

  test('Création du projet depuis la demande', async () => {
    await page.getByRole('button', { name: /Créer le projet/ }).click();
    await confirmer(page);

    // La demande passe « Transformée en projet » et affiche le lien vers le projet créé
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Transformée en projet');
    const lien = page.getByRole('link', { name: /PRJ-\d{4}-\d+/ });
    await expect(lien).toBeVisible();
    projet = /PRJ-\d{4}-\d+/.exec(await lien.innerText())![0];

    // Fiche du projet : client et montant estimé repris de la demande
    await lien.click();
    await expect(page).toHaveURL(/\/fiche\/projet\/\d+/);
    await expect(page.getByRole('heading', { level: 2, name: `${projet} – ${objetDemande}` })).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(TIERS.CLIENT) })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Devis', exact: true })).toBeVisible();
  });

  test('Création d’un devis rattaché au projet', async () => {
    devis = await creerDevis(page, { objet: objetDevis, projet, ligne });

    expect(devis.numero).toMatch(/^DV\d{4}-\d+$/);
    expect((await numeroDocument(page)).indice).toBe('A');
    await attendreStatut(page, 'Brouillon');
    await attendreTotalHt(page, '400,00');
    // Rattachement au projet conservé à l'enregistrement
    await expect(page.getByRole('group', { name: 'Rattachement' }).getByRole('textbox', { name: 'Projet', exact: true })).toHaveValue(projet);
  });

  test('Saisie de l’entête au clavier : Tab et Maj+Tab gardent les valeurs', async () => {
    await onglet(page, 'Entête');
    const entete = page.locator('#entete');
    const notre = entete.getByRole('textbox', { name: 'Notre référence', exact: true });
    const externe = entete.getByRole('textbox', { name: 'Référence externe' });
    await notre.click();
    await page.keyboard.type(`N-${s}`);
    await page.keyboard.press('Tab');
    await expect(externe).toBeFocused();
    await page.keyboard.type(`X-${s}`);
    await page.keyboard.press('Shift+Tab');
    await expect(notre).toBeFocused();
    await expect(notre).toHaveValue(`N-${s}`);
    await expect(externe).toHaveValue(`X-${s}`);
    await enregistrer(page);
    await onglet(page, 'Lignes');
  });

  test('Passage du devis à « Validé », puis « Envoyé »', async () => {
    // Valider n'envoie pas : le client peut déjà accepter, « Marquer envoyé » note une remise en main propre
    await valider(page);
    await attendreStatut(page, 'Validé');
    await page.locator('[data-ouvrir-actions]').click();
    await expect(page.getByRole('menuitem', { name: 'Accepté par le client', exact: true })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Nouvel indice (dévalider)…', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await actionDocument(page, 'Marquer envoyé');
    await attendreStatut(page, 'Envoyé');
  });

  test('Création d’une révision du devis (indice B)', async () => {
    await actionDocument(page, 'Nouvel indice (dévalider)…');
    await saisirDansDialogue(page, 'Révision demandée par le client');
    await attendreMessage(page, /Nouvelle version \(indice B\)/);
    await attendreDocument(page);

    indiceB = idDocument(page);
    expect(indiceB).not.toBe(devis.id);
    expect(await numeroDocument(page)).toEqual({ numero: devis.numero, indice: 'B' });
    await attendreStatut(page, 'Brouillon');

    // Liste des devis du projet : l'indice A est remplacé, l'indice B en brouillon
    await page.goto(`/liste/devis?projet=${projet}`);
    const lignes = page.locator('table tbody tr').filter({ hasText: devis.numero });
    await expect(lignes).toHaveCount(2);
    await expect(lignes.filter({ hasText: 'Remplacé' })).toHaveCount(1);
    await expect(lignes.filter({ hasText: 'Brouillon' })).toHaveCount(1);
  });

  test('Copie d’un devis', async () => {
    await page.goto(`/liste/devis?projet=${projet}`);
    await page.locator('table tbody tr').filter({ hasText: devis.numero }).filter({ hasText: 'Brouillon' }).click();
    await page.getByRole('button', { name: 'Copier', exact: true }).click();
    await attendreMessage(page, /Copie créée en brouillon : DV\d{4}-\d+/);
    await attendreDocument(page);

    // Nouveau devis : autre numéro, indice A, brouillon, même objet et mêmes lignes
    const copie = await numeroDocument(page);
    expect(copie.numero).not.toBe(devis.numero);
    expect(copie.indice).toBe('A');
    await attendreStatut(page, 'Brouillon');
    await expect(page.getByRole('textbox', { name: 'Objet', exact: true })).toHaveValue(objetDevis);
    await attendreTotalHt(page, '400,00');
  });

  test('Retour sur une version précédente du devis', async () => {
    await page.goto(`/document/${indiceB}`);
    await attendreDocument(page);

    // Modification enregistrée : 12 m² au lieu de 10
    await onglet(page, 'Lignes');
    await saisirCellule(page, ligneGrille(page, ligne.libelle), 'Qté', '12');
    await enregistrer(page);
    await attendreTotalHt(page, '480,00');

    // Historique (onglet Suivi) : la version à 400,00 est rechargée puis enregistrée
    await onglet(page, 'Suivi');
    const version = page.locator('#vue-suivi tbody tr').filter({ hasText: 'Modification' }).filter({ hasText: '400,00' }).first();
    await version.getByRole('button', { name: /Restaurer/ }).click();
    await confirmer(page);
    await attendreMessage(page, /rechargée/);
    await enregistrer(page);
    await attendreTotalHt(page, '400,00');
    await onglet(page, 'Lignes');
    expect(await texteCellule(page, ligneGrille(page, ligne.libelle), 'Qté')).toBe('10,00');
  });

  test('Validation du devis par le client', async () => {
    await valider(page);
    await attendreStatut(page, 'Validé');
    await actionDocument(page, 'Accepté par le client');
    await attendreMessage(page, 'Document accepté par le client');
    await attendreStatut(page, 'Accepté');
    expect(await numeroDocument(page)).toEqual({ numero: devis.numero, indice: 'B' });
    // Un devis validé ne s'enregistre plus
    await expect(page.getByRole('button', { name: 'Enregistrer', exact: true })).toBeDisabled();
  });
});

/**
 * Validation demandée (campagne d'usage T1222a) : la salariée (profil SAISIE, sans le droit VALIDER) crée un devis et
 * demande sa validation par une tâche du CRM, à prendre par le service Administration (bureau) ; l'administrateur voit
 * la marge nette dans les totaux et dans la confirmation de validation.
 */
test.describe.serial('Cycle commercial : demander la validation, marge nette', { tag: TAG_API }, () => {
  test.describe.configure({ timeout: 120000 });

  const s = suffixe();
  const salariee = CRM.SALARIEE;
  const ligne = { libelle: `Maçonnerie validation e2e ${s}`, qte: '10', unite: 'm2', pv: '40' };
  let page: Page;
  let salarieePage: Page;
  let devis = { id: 0, numero: '', objet: `Devis à valider e2e ${s}` };

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await patienterSurLimiteDebit(page);
    await seConnecter(page, 'admin');
    const { mdp } = await compteDeTest(page, { identifiant: salariee.compte, personne: `${salariee.prenom} ${salariee.nom}`, profil: 'SAISIE' });
    const contexte = await browser.newContext({ serviceWorkers: 'block' });
    salarieePage = await contexte.newPage();
    await patienterSurLimiteDebit(salarieePage);
    await connecterCompte(salarieePage, salariee.compte, mdp);
  });

  test.afterAll(async () => {
    await salarieePage?.context().close();
    await page.close();
  });

  test('Devis d’un compte SAISIE : « Valider » absent, tâche « à prendre » du service', async () => {
    const p = salarieePage;
    devis = await creerDevis(p, { objet: devis.objet, ligne });
    await onglet(p, 'Entête');
    await expect(totalEntete(p, 'Marge nette')).toHaveCount(0);

    await p.locator('[data-ouvrir-actions]').click();
    const menu = p.locator('[data-menu-actions]:not([hidden])');
    await expect(menu.getByRole('menuitem', { name: 'Valider', exact: true })).toHaveCount(0);
    let fenetre: Page | undefined;
    p.once('popup', (f) => { fenetre = f; });
    await menu.getByRole('menuitem', { name: /Demander la validation/ }).click();
    // Document complété depuis l'enregistrement (contact repris du tiers…) : « Enregistrer puis… » accepté
    const enregistrerAvant = p.locator('dialog[open]').filter({ hasText: /doit d'abord être enregistré/ }).getByRole('button', { name: 'OK', exact: true });
    await expect(async () => {
      if (await enregistrerAvant.isVisible()) await enregistrerAvant.click({ timeout: 2000 });
      expect(fenetre).toBeDefined();
    }).toPass({ timeout: 20000 });
    await fenetre!.waitForURL(/\/crm\/note\/nouveau/);
    const adresse = fenetre!.url();
    await fenetre!.close();

    // Note préremplie ouverte dans la page de l'auteur : le devis est quitté, donc son verrou libéré pour le valideur
    await p.goto(adresse);
    await expect(pageNote(p).getByRole('textbox', { name: 'Objet', exact: true }))
      .toHaveValue(new RegExp(`^Validation demandée : .*${devis.numero}, 400,00 € HT$`), { timeout: 15000 });
    await choisirDansCombo(p, comboNote(p, 'Service'), salariee.service);
    const objet = await pageNote(p).getByRole('textbox', { name: 'Objet', exact: true }).inputValue();
    await enregistrerNote(p);

    await ouvrirNotes(p, 'a_prendre', objet);
    await expect(ligneNote(p, objet)).toContainText(`${salariee.service} (à prendre)`);
  });

  test('Devis d’un administrateur : marge dans les totaux et dans la confirmation', async () => {
    await page.goto(`/document/${devis.id}`);
    await attendreDocument(page);
    await onglet(page, 'Entête');
    // Ligne sans prix d'achat : marge non calculable, signalée (T1223a, lot 12, Q23)
    const sansPa = 'Marge non calculable : 1 ligne sans prix d\'achat';
    await attendreTotalHt(page, '400,00');
    await expect(totalEntete(page, 'Marge nette')).toHaveText(sansPa);

    await actionDocument(page, 'Valider');
    const d = dialogue(page);
    // Document complété à l'ouverture (contact repris du tiers…) : « Enregistrer puis valider ? » accepté d'abord
    await expect(d).toBeVisible();
    if (await d.getByText(/doit d'abord être enregistré/).count()) await d.getByRole('button', { name: 'OK', exact: true }).click();
    await expect(d).toContainText('Marge nette');
    await expect(d).toContainText(sansPa);
    await d.getByRole('button', { name: 'Valider', exact: true }).click();
    await attendreStatut(page, 'Validé');
  });
});
