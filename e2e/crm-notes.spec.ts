import { test, expect, type Browser, type Page } from '@playwright/test';
import { seConnecter, connecterCompte, compteDeTest, TAG_API } from './outils/connexion';
import { suffixe, patienterSurLimiteDebit, attendreMessage } from './outils/documents';
import { choisirDansCombo } from './outils/planning';
import {
  CRM, optionSalarie, echeanceDans, pageNote, comboNote, nouvelleNote, saisirNote, enregistrerNote, ouvrirNote, etatNote, ouvrirNotes, ligneNote, ajouterRappel,
  notificationsDeNote, executerNotifications,
} from './outils/crm';
import { creerPieceAchat } from './outils/achats';

/**
 * CRM : une note par type de la démonstration (Note, Appel téléphonique, Courriel, Visite, Réunion, Relance), chacune
 * sur une règle des notes ; l'administrateur (sans individu) et une salariée du service Administration (bureau),
 * connectée par son compte (profil SAISIE), qui reçoit les messages et les tâches.
 * - 📝 Note : action « Pour mémo » rattachée à un tiers, dans le fil ; close (discrète) dans « Créées par moi » ;
 * - 📞 Appel : action à faire avec échéance et rappel à date, listé dans « Mes rappels » (à venir), traité ;
 * - ✉ Courriel : message à la salariée, non lu dans ses « Reçues », lu à l'ouverture, réponse ; l'auteur voit « lu » et
 *   la réponse ;
 * - 🚶 Visite : tâche confiée à la salariée (échéance, rappel avant l'échéance), notifiée, terminée par elle ;
 * - 👥 Réunion : note privée de la salariée, masquée pour l'administrateur, levée du masquage journalisée ;
 * - 🔁 Relance : tâche à prendre par le service, prise par la salariée depuis « À prendre » (En cours, responsable).
 * Objets uniques par passage, notes jamais supprimées.
 */
test.describe.serial('CRM : notes par type', { tag: TAG_API }, () => {
  test.describe.configure({ timeout: 120000 });

  const s = suffixe();
  const salariee = CRM.SALARIEE;
  const nomSalariee = `${salariee.prenom} ${salariee.nom}`;
  let page: Page;
  const objets = {
    note: `Note e2e ${s}`,
    appel: `Appel e2e ${s}`,
    courriel: `Courriel e2e ${s}`,
    reponse: `Réponse e2e ${s}`,
    visite: `Visite e2e ${s}`,
    reunion: `Réunion e2e ${s}`,
    relance: `Relance e2e ${s}`,
  };
  const ids: Record<string, string> = {};

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await patienterSurLimiteDebit(page);
    await seConnecter(page, 'admin');
    await compteDeTest(page, { identifiant: salariee.compte, personne: nomSalariee, profil: 'SAISIE' });
  });

  test.afterAll(async () => { await page.close(); });

  /** Session de la salariée dans un contexte de navigateur à part. */
  async function sessionSalariee(browser: Browser) {
    const contexte = await browser.newContext({ serviceWorkers: 'block' });
    const p = await contexte.newPage();
    await patienterSurLimiteDebit(p);
    await connecterCompte(p, salariee.compte);
    return p;
  }

  test('📝 Note : action pour mémo rattachée au tiers, dans le fil', async () => {
    await nouvelleNote(page, 'ACTION');
    await saisirNote(page, { type: 'Note', etat: 'Pour mémo', objet: objets.note, message: `Point de situation ${s}`, tiers: CRM.TIERS, fil: true });
    ids.note = await enregistrerNote(page);
    await expect(etatNote(page)).toHaveText('Pour mémo');
    await expect(pageNote(page).locator('.crm-historique')).toContainText('Pour mémo');

    await ouvrirNotes(page, 'creees', objets.note);
    const ligne = ligneNote(page, objets.note);
    await expect(ligne).toHaveClass(/discret/);
    await expect(ligne).toContainText(CRM.TIERS);
    await expect(ligne.locator('td').first()).toHaveText('📝');
  });

  test('📞 Appel téléphonique : action à faire, rappel à date, traité depuis « Mes rappels »', async () => {
    await nouvelleNote(page, 'ACTION');
    await saisirNote(page, { type: 'Appel téléphonique', objet: objets.appel, echeance: echeanceDans(5), tiers: CRM.TIERS });
    ids.appel = await enregistrerNote(page);
    await expect(etatNote(page)).toHaveText('À faire');
    await ajouterRappel(page, { quand: echeanceDans(3, '09:00') });

    // Rappel à venir : listé avec « À venir aussi », traité (« Fait ») il disparaît.
    await page.goto('/crm/rappels?tous=1');
    const ligne = page.locator('.page-crm-rappels tbody tr').filter({ hasText: objets.appel });
    await expect(ligne).toHaveCount(1, { timeout: 15000 });
    await expect(ligne.locator('.crm-pastille')).toHaveClass(/crm-pastille-vert/);
    await ligne.locator('[data-traiter]').click();
    await expect(ligne).toHaveCount(0);
  });

  test('✉ Courriel : message à la salariée, lu, réponse', async ({ browser }) => {
    await nouvelleNote(page, 'MESSAGE');
    await saisirNote(page, { type: 'Courriel', objet: objets.courriel, message: `Merci de rappeler le client ${s}`, tiers: CRM.TIERS, destinataire: optionSalarie(salariee) });
    ids.courriel = await enregistrerNote(page);

    const p = await sessionSalariee(browser);
    try {
      await ouvrirNotes(p, 'recues', objets.courriel);
      await expect(ligneNote(p, objets.courriel)).toHaveClass(/crm-non-lue/);
      await ligneNote(p, objets.courriel).getByRole('link', { name: objets.courriel }).click();
      await expect(pageNote(p).locator('h1')).toContainText(objets.courriel);
      await pageNote(p).locator('[data-repondre]').click();
      await expect(pageNote(p).getByRole('heading', { level: 1 })).toContainText(/Nouvelle note/);
      await saisirNote(p, { objet: objets.reponse, message: `Client rappelé ${s}` });
      ids.reponse = await enregistrerNote(p);
    } finally {
      await p.context().close();
    }

    await ouvrirNote(page, ids.courriel);
    await expect(pageNote(page).locator('[data-destinataires]')).toContainText(nomSalariee);
    await expect(pageNote(page).locator('[data-destinataires]')).toContainText('lu');
    const reponses = pageNote(page).locator('.crm-reponses');
    await expect(reponses).toContainText(objets.reponse);
    await expect(reponses).toContainText(`Client rappelé ${s}`);
  });

  test('🚶 Visite : tâche confiée à la salariée, rappel avant l’échéance, terminée par elle', async ({ browser }) => {
    await nouvelleNote(page, 'TACHE');
    await saisirNote(page, { type: 'Visite', objet: objets.visite, responsable: optionSalarie(salariee), echeance: echeanceDans(6), tiers: CRM.TIERS });
    ids.visite = await enregistrerNote(page);
    await expect(etatNote(page)).toHaveText('À faire');
    await ajouterRappel(page, { delai: 2 });
    await expect(pageNote(page).locator('[data-rappels] .crm-liens')).toContainText('2');

    // Tâche confiée (T1223a, lot 7) : la responsable est notifiée, une seule fois.
    const p = await sessionSalariee(browser);
    try {
      // Profil SAISIE (T1223a, lot 9) : la note s'ouvre sans aucun refus 403 de l'API (référentiel GED compris).
      const refus: string[] = [];
      p.on('response', (r) => { if (r.status() === 403 && r.url().includes('/api/')) refus.push(r.url()); });
      const confiees = async () => (await notificationsDeNote(p, ids.visite)).filter((n) => n.titre === `Confiée à vous : ${objets.visite}`);
      await expect(async () => {
        await executerNotifications(page);
        expect(await confiees()).toHaveLength(1);
      }).toPass({ timeout: 80000, intervals: [5000] });
      await ouvrirNotes(p, 'mes', objets.visite);
      await ligneNote(p, objets.visite).getByRole('link', { name: objets.visite }).click();
      await expect(pageNote(p).locator('h1')).toContainText(objets.visite);
      await p.waitForLoadState('networkidle');
      expect(refus).toEqual([]);
      await choisirDansCombo(p, comboNote(p, 'État'), 'Terminé');
      await enregistrerNote(p);
      await expect(etatNote(p)).toHaveText('Terminé');
    } finally {
      await p.context().close();
    }

    await ouvrirNote(page, ids.visite);
    await expect(etatNote(page)).toHaveText('Terminé');
    await expect(pageNote(page).locator('.crm-historique')).toContainText(`${salariee.prenom} ${salariee.nom}`);
  });

  test('👥 Réunion : note privée de la salariée, masquée, levée du masquage journalisée', async ({ browser }) => {
    const p = await sessionSalariee(browser);
    try {
      await nouvelleNote(p, 'ACTION');
      await saisirNote(p, { type: 'Réunion', etat: 'Pour mémo', objet: objets.reunion, message: `Compte rendu confidentiel ${s}`, privee: true });
      ids.reunion = await enregistrerNote(p);
    } finally {
      await p.context().close();
    }

    await ouvrirNote(page, ids.reunion);
    await expect(pageNote(page).locator('h1')).toContainText('Note privée');
    await expect(pageNote(page)).not.toContainText(`Compte rendu confidentiel ${s}`);
    await pageNote(page).locator('[data-reveler]').click();
    await expect(pageNote(page).locator('h1')).toContainText(objets.reunion);
    await expect(pageNote(page).locator('.crm-riche-texte')).toContainText(`Compte rendu confidentiel ${s}`);
    await expect(pageNote(page).locator('.crm-note-cote')).toContainText('masquage levé');
  });

  test('🔁 Relance : tâche à prendre par le service, prise par la salariée', async ({ browser }) => {
    await nouvelleNote(page, 'TACHE');
    await saisirNote(page, { type: 'Relance', objet: objets.relance, service: salariee.service, echeance: echeanceDans(1), tiers: CRM.TIERS });
    ids.relance = await enregistrerNote(page);
    await expect(etatNote(page)).toHaveText('À faire');

    const p = await sessionSalariee(browser);
    try {
      await ouvrirNotes(p, 'a_prendre', objets.relance);
      const ligne = ligneNote(p, objets.relance);
      await expect(ligne).toContainText(`${salariee.service} (à prendre)`);
      await ligne.locator('[data-prendre]').click();
      await attendreMessage(p, 'Note prise en charge');
      await expect(ligneNote(p, objets.relance)).toHaveCount(0);
    } finally {
      await p.context().close();
    }

    await ouvrirNote(page, ids.relance);
    await expect(etatNote(page)).toHaveText('En cours');
    await expect(comboNote(page, 'Responsable')).toHaveValue(nomSalariee);
  });
});

/**
 * CRM, campagne d'usage T1222a : une tâche à prendre par le service Administration (bureau) notifie ses membres (le
 * compte de la salariée), pas son auteur ; un salarié enregistré avec une agence est proposé comme Responsable et
 * Destinataire d'une note. Le salarié créé reste en base (nom unique par passage).
 */
test.describe.serial('CRM : notes à prendre et salariés des agences', { tag: TAG_API }, () => {
  test.describe.configure({ timeout: 120000 });

  const s = suffixe();
  const salariee = CRM.SALARIEE;
  let page: Page;
  let salarieePage: Page;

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

  test('Note à prendre : notification aux membres du service, aucune pour l’auteur', async () => {
    // Auteur extérieur au service : la salariée est notifiée
    // Nature choisie dans la page : la nature donnée par l'adresse confierait la tâche à son auteur
    await nouvelleNote(page, 'ACTION');
    await saisirNote(page, { nature: 'Tâche', objet: `À prendre e2e ${s}`, service: salariee.service, echeance: echeanceDans(2) });
    const deLAdministrateur = await enregistrerNote(page);
    // Auteur membre du service : pas de notification pour lui
    await nouvelleNote(salarieePage, 'ACTION');
    await saisirNote(salarieePage, { nature: 'Tâche', objet: `À prendre par son auteur e2e ${s}`, service: salariee.service, echeance: echeanceDans(2) });
    const deLaSalariee = await enregistrerNote(salarieePage);

    await expect(async () => {
      await executerNotifications(page);
      expect(await notificationsDeNote(salarieePage, deLAdministrateur)).toHaveLength(1);
    }).toPass({ timeout: 80000, intervals: [5000] });
    const recues = await notificationsDeNote(salarieePage, deLAdministrateur);
    expect(`${recues[0].titre} ${recues[0].texte ?? ''}`).toContain(`À prendre e2e ${s}`);
    expect(await notificationsDeNote(salarieePage, deLaSalariee)).toHaveLength(0);
    expect(await notificationsDeNote(page, deLAdministrateur)).toHaveLength(0);

    // Second passage : pas de doublon
    await executerNotifications(page);
    expect(await notificationsDeNote(salarieePage, deLAdministrateur)).toHaveLength(1);
  });

  test('Salarié d’une agence proposé comme Responsable et Destinataire', async () => {
    const nom = `Agence${s}`;
    const complet = optionSalarie({ nom, prenom: 'Lucas' });
    const champ = (code: string) => page.locator(`.fiche-champ[data-champ="${code}"]`);
    await page.goto('/fiche/salarie/nouveau');
    await expect(champ('nom').locator('input')).toBeVisible({ timeout: 15000 });
    await champ('nom').locator('input').fill(nom);
    await champ('prenom').locator('input').fill('Lucas');
    const code = champ('code').locator('input');
    if (!(await code.inputValue()).trim()) await code.fill(`A${s}`);
    await choisirDansCombo(page, champ('service').getByRole('combobox'), 'Chantier (travaux)');
    await choisirDansCombo(page, champ('agence').getByRole('combobox'), /Grenoble/);
    await champ('telephone').locator('input').fill('06 12 34 56 78');
    await page.locator('.barre-outils button.principal, button[aria-label="Enregistrer"]').click();
    await expect(page).toHaveURL(/\/fiche\/salarie\/\d+/);

    await nouvelleNote(page, 'ACTION');
    for (const combo of [comboNote(page, 'Responsable'), pageNote(page).locator('[data-destinataires]').getByRole('combobox', { name: 'Salarié de notre société' })]) {
      await combo.click();
      await combo.fill(`Lucas ${nom}`);
      await expect(page.getByRole('option', { name: complet })).toBeVisible();
      await combo.press('Escape');
    }
  });
});

/** CRM, campagne d'usage T1223c (lot 10) : la demande de validation d'une pièce sans service propose celui du demandeur. */
test.describe('CRM : demande de validation d’une réception', { tag: TAG_API }, () => {
  test.describe.configure({ timeout: 120000 });

  const s = suffixe();
  const salariee = CRM.SALARIEE;
  let salarieePage: Page;

  test.beforeAll(async ({ browser }) => {
    const admin = await browser.newPage();
    await seConnecter(admin, 'admin');
    const { mdp } = await compteDeTest(admin, { identifiant: salariee.compte, personne: `${salariee.prenom} ${salariee.nom}`, profil: 'SAISIE' });
    await admin.close();
    const contexte = await browser.newContext({ serviceWorkers: 'block' });
    salarieePage = await contexte.newPage();
    await patienterSurLimiteDebit(contexte); // toutes ses fenêtres : la note s'ouvre à part
    await connecterCompte(salarieePage, salariee.compte, mdp);
  });

  test.afterAll(async () => { await salarieePage?.context().close(); });

  test('Demande de validation d’une réception : service et responsable préremplis', async () => {
    await creerPieceAchat(salarieePage, 'A_RECEPTION', { objet: `Réception à valider e2e ${s}`, lignes: [{ libelle: `Sable e2e ${s}`, qte: '2', unite: 'u', pv: '30' }] });
    await salarieePage.locator('[data-ouvrir-actions]').filter({ visible: true }).last().click();
    const [fenetre] = await Promise.all([
      salarieePage.context().waitForEvent('page'),
      salarieePage.locator('[data-action="demander-validation"]').click(),
    ]);
    // Pièce sans service : service du demandeur et son responsable (T1223c, lot 10).
    await expect(comboNote(fenetre, 'Service')).toHaveValue(salariee.service, { timeout: 15000 });
    // Responsable : seulement si le service en a un (la démonstration de base n'en désigne pas).
    const services = (await (await salarieePage.request.get('/api/services')).json()) as { libelle: string; responsable_id: number | null }[];
    if (services.find((x) => x.libelle === salariee.service)?.responsable_id) await expect(comboNote(fenetre, 'Responsable')).not.toHaveValue('');
    // La note dit qui recevra la demande, même sans responsable désigné (T1223d, plan 1, lot 3).
    await expect(fenetre.locator('[data-demande]')).not.toBeEmpty();
    await fenetre.close();
  });
});
