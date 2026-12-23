// Comptes des agents testeurs (skill campagne-ui) : vérifie l'application locale, crée les comptes « test_* » qui
// manquent pour des salariés de la démonstration et écrit .testeurs/acteurs.json. Rejouable, ne touche à aucun autre compte.
// Usage, à la racine : node scripts/testeurs/preparer.mjs [adresse]   (défaut http://demo.localhost:4173)
// Administrateur : TESTEURS_ADMIN_ID, sinon E2E_ADMIN_ID de e2e/.env. Connexion de test (ComptesTest) exigée.
import { mkdirSync, writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

try { process.loadEnvFile('e2e/.env'); } catch { /* fichier absent : variables du système seules */ }

const ADRESSE = (process.argv[2] ?? process.env.TESTEURS_URL ?? 'http://demo.localhost:4173').replace(/\/$/, '');
const ADMIN = process.env.TESTEURS_ADMIN_ID ?? process.env.E2E_ADMIN_ID;
const DOSSIER = '.testeurs';

/** Acteurs : profil du compte et services où chercher le salarié, par ordre de préférence. */
const ACTEURS = {
  gerant: { profil: 'ADMIN', services: ['DIRECTION'] },
  commerciale: { profil: 'SAISIE', services: ['VENTE', 'ADMIN'] },
  conducteur: { profil: 'SAISIE', services: ['ADMIN', 'CHANTIER'] },
  comptable: { profil: 'SAISIE', services: ['ADMIN'] },
  'chef-equipe': { profil: 'CHEF_EQUIPE', services: ['CHANTIER', 'POSE'] },
  magasinier: { profil: 'SAISIE', services: ['ATELIER', 'LOGISTIQUE'] },
};
const identifiant = (acteur) => `test_${acteur.replace('-', '_')}`;

/** Salariés employés par les scénarios e2e (e2e/outils) : jamais pris par un testeur. */
const RESERVES = new Set(['Noël Vincent', 'Jérôme Boyer', 'Chloé Blanc', 'Maëlys Garçon', 'Jérôme Bonnet', 'Inès Boyer',
  'François André', 'Frédéric Boyer', 'Loïc Blanc']);

const arreter = (message) => { throw new Error(message); };

const hote = new URL(ADRESSE).hostname;
if (hote !== 'localhost' && hote !== '127.0.0.1' && !hote.endsWith('.localhost')) {
  console.error(`Adresse refusée : ${ADRESSE}. Les testeurs écrivent dans la base, seule une application locale est permise.`);
  process.exit(1);
}

const navigateur = await chromium.launch();
try {
  // Requêtes faites depuis la page : le navigateur résout toujours *.localhost, Node sous Windows pas forcément.
  const page = await (await navigateur.newContext({ serviceWorkers: 'block' })).newPage();
  await page.goto(`${ADRESSE}/connexion`).catch(() => arreter(`Application injoignable sur ${ADRESSE} : démarrer PostgreSQL, l'API et le client (npm run apercu --workspace client).`));

  const appeler = async (methode, chemin, corps) => {
    for (let essai = 0; ; essai++) {
      const r = await page.evaluate(async ([m, c, b]) => {
        const rep = await fetch(c, { method: m, headers: b ? { 'Content-Type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined });
        return { ok: rep.ok, statut: rep.status, corps: await rep.json().catch(() => ({})) };
      }, [methode, chemin, corps]);
      if (r.statut !== 429 || essai >= 10) return r;
      await new Promise((f) => setTimeout(f, 1500));
    }
  };
  const exiger = async (methode, chemin, corps, quoi) => {
    const r = await appeler(methode, chemin, corps);
    return r.ok ? r.corps : arreter(`${quoi} : ${r.statut} ${r.corps.code ?? ''} ${r.corps.title ?? ''}`.trim());
  };

  const session = await exiger('GET', '/api/auth/session', undefined, 'API injoignable');
  if (!session.comptes_test) arreter('Connexion de test absente (Authentification:ComptesTest) : lancer l\'API en développement. Aucun mot de passe n\'est confié aux agents.');
  if (!ADMIN) arreter('Administrateur inconnu : renseigner E2E_ADMIN_ID dans e2e/.env, ou TESTEURS_ADMIN_ID.');
  await exiger('POST', '/api/auth/test/connexion', { identifiant: ADMIN },
    `Compte administrateur « ${ADMIN} » refusé par ${ADRESSE} (à créer pour cette société : comptes creer-admin <pseudo> --societe demo)`);

  const comptes = await exiger('GET', '/api/auth/test/comptes', undefined, 'Lecture des comptes');
  const existants = new Map(comptes.map((c) => [c.code, c]));
  const services = await exiger('GET', '/api/services', undefined, 'Lecture des services');
  const pris = new Set();
  const acteurs = {};

  for (const [acteur, { profil, services: souhaites }] of Object.entries(ACTEURS)) {
    const code = identifiant(acteur);
    const deja = existants.get(code);
    if (deja) {
      if (deja.profil !== profil) console.warn(`${code} : profil ${deja.profil} au lieu de ${profil}, laissé tel quel`);
      acteurs[acteur] = { compte: code, nom: deja.libelle, profil: deja.profil };
      console.log(`${code} : existant (${deja.libelle})`);
      continue;
    }
    let cree = null;
    for (const srv of souhaites.map((s) => services.find((x) => x.code === s)).filter(Boolean)) {
      const membres = await exiger('GET', `/api/services/${srv.id}/membres`, undefined, `Membres du service ${srv.code}`);
      for (const m of membres.filter((x) => x.actif && !RESERVES.has(x.individu) && !pris.has(x.ind_id))) {
        const trouves = await exiger('GET', `/api/auth/personnes?recherche=${encodeURIComponent(m.individu)}`, undefined, 'Recherche du salarié');
        const p = trouves.find((x) => String(x.personne.id) === String(m.ind_id));
        // Salarié sans compte, autorisé, et pas intérimaire (fin de validité obligatoire, jamais ADMIN).
        if (!p || p.compte || !p.personne.autorisee || p.personne.fin_obligatoire) continue;
        await exiger('POST', '/api/auth/comptes', { code, type_element: p.personne.type, id_element: p.personne.id, profil }, `Création de ${code}`);
        pris.add(m.ind_id);
        cree = { compte: code, nom: p.personne.libelle, profil, service: srv.libelle };
        break;
      }
      if (cree) break;
    }
    if (!cree) arreter(`${code} : aucun salarié sans compte dans les services ${souhaites.join(', ')} (données de démonstration attendues)`);
    acteurs[acteur] = cree;
    console.log(`${code} : créé pour ${cree.nom} (${cree.service}, ${profil})`);
  }

  mkdirSync(DOSSIER, { recursive: true });
  writeFileSync(`${DOSSIER}/.gitignore`, '*\n'); // rapports bruts et captures hors dépôt
  writeFileSync(`${DOSSIER}/acteurs.json`, `${JSON.stringify({ adresse: ADRESSE, acteurs }, null, 2)}\n`);
  console.log(`Prêt : ${DOSSIER}/acteurs.json (${ADRESSE})`);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await navigateur.close();
}
