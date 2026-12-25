import { test, expect, type Page } from '@playwright/test';
import { seConnecter, TAG_API } from './outils/connexion';
import { suffixe, patienterSurLimiteDebit, attendreMessage, confirmer } from './outils/documents';
import { VUES, jourOuvre, decaler, estFerieFixe, ouvrirPlanning, rechercher, ligneVue, PLANNING, creerTache, ongletPanneau, barresSurLigne, supprimerSelection } from './outils/planning';
import { POINTAGE, ouvrirConges, ligneConge, fenetreConge, saisirConge, choisirNature, jourPasse, lundiDe, ouvrirSynthese, ligneSynthese } from './outils/pointage';

/**
 * Pointage : congés et absences (`/pointage/conges`), traités par le service RH (l'administrateur l'est).
 * - Demande de deux jours pour un salarié de l'atelier, sans nature : « Demandé », absence en option au planning ;
 * - tâche confiée au salarié pendant ce congé demandé : alerte immédiate et au panneau (T1223d, S13-4) ;
 * - demande qui chevauche la première : refusée (CNG_CHEVAUCHEMENT) ;
 * - validation RH avec la nature : « Validé », nature affichée, absence toujours au planning (couleur de la nature) ;
 * - seconde demande, refusée par le RH avec une réponse : « Refusé » ;
 * - congé validé annulé : « Annulé », absence retirée du planning (le scénario se rejoue sur d'autres dates).
 * - congé demandé sur un jour déjà pointé : avertissement avec le jour, rien d'enregistré si l'utilisateur renonce, marque
 *   « Congé demandé ou validé sur un jour pointé » dans la synthèse sinon (T1223d, S13-3).
 * Dates à quelques semaines, décalées d'un passage à l'autre ; commentaires uniques par passage.
 */
test.describe.serial('Pointage : congés et absences', { tag: TAG_API }, () => {
  test.describe.configure({ timeout: 120000 });

  const s = suffixe();
  const salarie = POINTAGE.CONGES;
  const nom = `${salarie.nom} ${salarie.prenom}`;
  // Deux jours ouvrés de suite (le lendemain n'est pas un férié fixe).
  let rang = 6 + (Number(s) % 12);
  while (estFerieFixe(decaler(jourOuvre(rang), 1))) rang++;
  const du = jourOuvre(rang);
  const au = decaler(du, 1);
  const autre = jourOuvre(20 + (Number(s) % 12));
  const motif = `Congé e2e ${s}`;
  const motifRefuse = `Pont e2e ${s}`;
  const periode = { du: decaler(du, -7), au: decaler(autre, 7) };
  let page: Page;
  let nature: string;

  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage();
    await patienterSurLimiteDebit(page);
    await seConnecter(page, 'admin');
  });

  test.afterAll(async () => { await page.close(); });

  /** Absences du salarié (barres de congé) sur sa ligne du planning de l'atelier, période ouverte au début du congé. */
  async function absencesAuPlanning() {
    await ouvrirPlanning(page, VUES.ATELIER_JOUR, decaler(du, -1));
    await rechercher(page, nom);
    const i = await ligneVue(page, nom).getAttribute('data-i');
    return page.locator(`.vp-barre.absence-conge[data-ligne="${i}"]`);
  }

  test('Demande de congé de deux jours, sans nature : « Demandé », absence au planning', async () => {
    await ouvrirConges(page, periode.du, periode.au, salarie.nom);
    await page.locator('[data-nouveau]').click();
    await expect(fenetreConge(page)).toContainText('Demande de congé');
    await saisirConge(page, { salarie: nom, du, au, commentaire: motif });
    await fenetreConge(page).locator('[data-enregistrer]').click();
    await attendreMessage(page, 'Congé enregistré');
    const ligne = ligneConge(page, motif);
    await expect(ligne).toContainText('Demandé');
    await expect(ligne).toContainText(nom);
    await expect(ligne.locator('td.nombre')).toHaveText('2');
    await expect(await absencesAuPlanning()).not.toHaveCount(0);
  });

  test('Tâche confiée au salarié pendant son congé demandé : alerte immédiate et au panneau', async () => {
    await absencesAuPlanning();
    const libelle = `Tâche pendant congé e2e ${s}`;
    await creerTache(page, { libelle, chantier: PLANNING.CHANTIER, service: 'Atelier', debut: du, heures: '3:00', ressources: [{ recherche: nom, libelle: new RegExp(nom) }] });
    const alerte = page.locator('dialog[open]').filter({ hasText: 'Affectation pendant un congé' });
    await expect(alerte).toContainText(new RegExp(`.*${nom}.* est en congé demandé .*${libelle}`));
    await alerte.getByRole('button', { name: 'Fermer' }).last().click();
    await expect(alerte).toHaveCount(0);
    await ongletPanneau(page, /Alertes/);
    await expect(page.locator('[data-panneau="alertes"]')).toContainText('Salarié en congé');
    await supprimerSelection(page, (await barresSurLigne(page, nom, libelle)).first(), libelle);
  });

  test('Demande qui chevauche la première : refusée', async () => {
    await ouvrirConges(page, periode.du, periode.au, salarie.nom);
    await page.locator('[data-nouveau]').click();
    await saisirConge(page, { salarie: nom, du: au, au, commentaire: `Doublon e2e ${s}` });
    await fenetreConge(page).locator('[data-enregistrer]').click();
    await expect(fenetreConge(page).locator('[data-erreur]')).toContainText('déjà un congé demandé ou validé sur cette période');
    await fenetreConge(page).locator('[data-fermer]').click();
    await expect(ligneConge(page, `Doublon e2e ${s}`)).toHaveCount(0);
  });

  test('Validation par le service RH avec la nature : « Validé »', async () => {
    await ouvrirConges(page, periode.du, periode.au, salarie.nom);
    await ligneConge(page, motif).click();
    await expect(fenetreConge(page)).toContainText('Congé — Demandé');
    nature = await choisirNature(page);
    await fenetreConge(page).locator('[data-reponse]').fill('Accordé');
    await fenetreConge(page).locator('[data-valider]').click();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    const ligne = ligneConge(page, motif);
    await expect(ligne).toContainText(nature);
    await expect(ligne).toHaveClass(/etat-conge-valide/);
    await expect(await absencesAuPlanning()).not.toHaveCount(0);
  });

  test('Seconde demande refusée par le service RH avec une réponse', async () => {
    await ouvrirConges(page, periode.du, periode.au, salarie.nom);
    await page.locator('[data-nouveau]').click();
    await saisirConge(page, { salarie: nom, du: autre, au: autre, commentaire: motifRefuse });
    await fenetreConge(page).locator('[data-enregistrer]').click();
    await attendreMessage(page, 'Congé enregistré');
    await ligneConge(page, motifRefuse).click();
    await fenetreConge(page).locator('[data-reponse]').fill('Période chargée');
    await fenetreConge(page).locator('[data-refuser]').click();
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    const ligne = ligneConge(page, motifRefuse);
    await expect(ligne).toContainText('Refusé');
    await expect(ligne).toContainText('Période chargée');
  });

  test('Congé validé annulé : « Annulé », absence retirée du planning', async () => {
    await ouvrirConges(page, periode.du, periode.au, salarie.nom);
    await ligneConge(page, motif).click();
    await expect(fenetreConge(page)).toContainText('Congé — Validé');
    await fenetreConge(page).locator('[data-annuler]').click();
    await confirmer(page);
    await expect(page.locator('dialog[open]')).toHaveCount(0);
    await expect(ligneConge(page, motif)).toContainText('Annulé');
    await expect(await absencesAuPlanning()).toHaveCount(0);
  });

  test('Congé demandé sur un jour déjà pointé : avertissement, puis marque dans la synthèse', async () => {
    const jour = jourPasse(4 + (Number(s) % 5));
    const motifPointe = `Pointé e2e ${s}`;
    // Lectures directes de l'API : reprises si la limite de débit les refuse (la page a déjà beaucoup appelé).
    const lire = async (adresse: string) => {
      let reponse = await page.request.get(adresse);
      await expect(async () => {
        if (!reponse.ok()) reponse = await page.request.get(adresse);
        expect(reponse.status(), adresse).toBe(200);
      }).toPass({ timeout: 30000 });
      return reponse.json();
    };
    const semaine = await lire('/api/pointage/referentiels');
    const { salaries } = await lire(`/api/pointage/conges?recherche=${encodeURIComponent(salarie.nom)}`);
    const id = salaries.find((x: { nom: string; prenom: string }) => x.nom === salarie.nom && x.prenom === salarie.prenom).id;
    const [chantier] = await lire('/api/pointage/chantiers');
    const lundi = lundiDe(jour);
    const pose = await page.request.put(`/api/pointage/semaine/${id}/${lundi}`, {
      data: { pointages: [{ date: jour, cha_id: chantier.id, type_mo: semaine.types_mo[0].id, minutes: 420 }] },
    });
    expect(pose.ok(), await pose.text()).toBe(true);

    await ouvrirConges(page, decaler(jour, -7), decaler(jour, 7), salarie.nom);
    await page.locator('[data-nouveau]').click();
    await saisirConge(page, { salarie: nom, du: jour, au: jour, commentaire: motifPointe });
    await fenetreConge(page).locator('[data-enregistrer]').click();
    const question = page.locator('dialog[open]').filter({ hasText: 'déjà pointés' });
    await expect(question).toContainText(`${jour.slice(8)}/${jour.slice(5, 7)}`);
    await question.getByRole('button', { name: 'Annuler' }).click();
    await expect(question).toHaveCount(0);
    await expect(fenetreConge(page)).toBeVisible();
    await fenetreConge(page).locator('[data-enregistrer]').click();
    await confirmer(page);
    await attendreMessage(page, 'Congé enregistré');
    await expect(ligneConge(page, motifPointe)).toContainText('Demandé');

    await ouvrirSynthese(page, lundi, salarie.nom);
    await expect(ligneSynthese(page, salarie)).toContainText('Congé demandé ou validé sur un jour pointé');
    await expect(ligneSynthese(page, salarie).locator('.conge-pointe')).toHaveCount(1);

    // Rejouable : congé annulé, jour vidé.
    await ouvrirConges(page, decaler(jour, -7), decaler(jour, 7), salarie.nom);
    await ligneConge(page, motifPointe).click();
    await fenetreConge(page).locator('[data-annuler]').click();
    await confirmer(page);
    await expect(ligneConge(page, motifPointe)).toContainText('Annulé');
    expect((await page.request.put(`/api/pointage/semaine/${id}/${lundi}`, { data: { pointages: [] } })).ok()).toBe(true);
  });
});
