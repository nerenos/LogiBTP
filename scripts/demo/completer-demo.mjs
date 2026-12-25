// Démonstration : ce que le SQL ne peut pas écrire (audit T1223d, Q21), par l'API d'une application locale. À lancer
// après scripts/demo/completer-donnees-demo.sql, l'API en développement (connexion de test) et le client démarrés.
//   - stock de départ des articles de dotation (EPI, outillage) dans un dépôt, par une correction d'inventaire ;
//   - comptes d'envoi factices : leur adresse et leur connexion sont chiffrées avec la clé de l'installation. Le serveur
//     « .invalid » n'existe nulle part : une pièce se prépare et se met en file, aucun courriel ne part.
// Rejouable : un article déjà en stock dans un dépôt et un compte déjà créé sont laissés tels quels.
// Usage, à la racine : node scripts/demo/completer-demo.mjs [adresse]   (défaut http://demo.localhost:4173)
// Administrateur : TESTEURS_ADMIN_ID, sinon E2E_ADMIN_ID de e2e/.env.
import { adresseLocale, arreter, ouvrir } from '../testeurs/commun.mjs';

const STOCK = { EPICASQ: 20, EPIGANT: 100, EPICHAU: 15, EPILUN: 40, EPIGIL: 30, OUTMART: 10, OUTMET: 25, OUTNIV: 8 };
const COMPTES = [
  { code: 'COMMERCE', adresse: 'commerce@demo.invalid', nomAffiche: 'LogiBTP Démo – Commerce' },
  { code: 'ACHATS', adresse: 'achats@demo.invalid', nomAffiche: 'LogiBTP Démo – Achats' },
  { code: 'FACTURATION', adresse: 'facturation@demo.invalid', nomAffiche: 'LogiBTP Démo – Facturation' },
];

let navigateur;
try {
  const admin = process.env.TESTEURS_ADMIN_ID ?? process.env.E2E_ADMIN_ID;
  if (!admin) arreter('Administrateur inconnu : renseigner E2E_ADMIN_ID dans e2e/.env, ou TESTEURS_ADMIN_ID.');
  let exiger;
  ({ navigateur, exiger } = await ouvrir(adresseLocale(process.argv[2])));
  await exiger('POST', '/api/auth/test/connexion', { identifiant: admin }, `Compte administrateur « ${admin} » refusé`);

  // Stock de départ : dépôt de la démonstration (ceux des scénarios e2e écartés), au premier code.
  const articles = (await exiger('GET', '/api/stock/articles', undefined, 'Lecture des articles')).filter((a) => a.code in STOCK);
  if (!articles.length) arreter('Aucun article de dotation : appliquer d\'abord scripts/demo/completer-donnees-demo.sql.');
  const depots = (await exiger('GET', '/api/stock/lieux', undefined, 'Lecture des dépôts')).filter((l) => l.depot);
  const depot = depots.filter((l) => !/e2e/i.test(l.libelle)).sort((a, b) => a.code.localeCompare(b.code, 'fr'))[0];
  if (!depot) {
    console.log('Aucun dépôt de stock : cocher « Dépôt de stock » sur un chantier, puis relancer pour le stock des EPI.');
  } else {
    const etats = await Promise.all(depots.map((l) => exiger('GET', `/api/stock/lieux/${l.id}/etat`, undefined, `Stock de ${l.code}`)));
    const presents = new Set(etats.flatMap((e) => e.lignes.filter((x) => Number(x.quantite) > 0).map((x) => x.code)));
    const absents = articles.filter((a) => !presents.has(a.code));
    for (const a of absents) {
      await exiger('POST', `/api/stock/articles/${a.id}/corriger`, { lieu: depot.id, quantite: STOCK[a.code], emp: null, prix: null, appliquer_pmp: false, commentaire: 'Stock de démonstration' }, `Stock de ${a.code}`);
    }
    console.log(`Dépôt ${depot.code} : ${absents.length} articles entrés, ${articles.length - absents.length} déjà en stock.`);
  }

  const existants = new Set((await exiger('GET', '/api/mail/comptes', undefined, 'Lecture des comptes d\'envoi')).map((c) => c.code));
  const nouveaux = COMPTES.filter((c) => !existants.has(c.code));
  for (const c of nouveaux) {
    await exiger('POST', '/api/mail/comptes', {
      code: c.code, adresse: c.adresse, nom_affiche: c.nomAffiche, envoi: true, reception: false, authentification: 'MOT_DE_PASSE',
      smtp: { hote: 'smtp.demo.invalid', port: 587, securite: 'STARTTLS', identifiant: c.adresse, mot_de_passe: 'demonstration' },
      hebergeur: 'AUTRE', copie_envoyes: false, services: [], actif: true,
    }, `Compte d'envoi ${c.code}`);
  }
  console.log(`Comptes d'envoi factices : ${nouveaux.length} créés, ${COMPTES.length - nouveaux.length} déjà présents.`);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await navigateur?.close();
}
