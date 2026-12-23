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

/**
 * Acteurs : profil du compte, postes cherchés d'abord (fonction du rattachement : campagne T1223a, lot 15, Q6), puis
 * services par ordre de préférence. nature : seuls les services de cette nature conviennent (magasinier = LOGISTIQUE,
 * seul membre admis à gérer le magasin).
 */
const ACTEURS = {
  gerant: { profil: 'ADMIN', postes: ['Directeur'], services: ['DIRECTION'] },
  commerciale: { profil: 'SAISIE', postes: ['Commercial', 'Commerciale', 'Assistante'], services: ['VENTE', 'ADMIN'] },
  conducteur: { profil: 'SAISIE', postes: ['Conducteur de travaux'], services: ['ADMIN', 'CHANTIER'] },
  comptable: { profil: 'SAISIE', postes: ['Comptable'], services: ['ADMIN'] },
  'chef-equipe': { profil: 'CHEF_EQUIPE', postes: ['Chef d\'équipe'], services: ['CHANTIER', 'POSE'] },
  magasinier: { profil: 'SAISIE', postes: ['Magasinier'], services: ['LOGISTIQUE', 'ATELIER'], nature: 'LOGISTIQUE' },
};

/** Fonction « Magasinier (intérim) » → « magasinier » : comparaison des postes sans la mention d'intérim ni la casse. */
const posteNormalise = (p) => (p ?? '').replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase();

/**
 * Services à parcourir pour un acteur : ceux de la nature exigée, sinon tous ; ceux qu'il préfère d'abord.
 * Candidats : d'abord les membres au poste cherché (tous services), puis, sans nature exigée, les autres membres des
 * services préférés.
 */
function ordreCandidats(acteur, services, membresDe) {
  const admis = services.filter((s) => !acteur.nature || s.nature === acteur.nature);
  const rang = (s) => { const i = acteur.services.indexOf(s.code); return i < 0 ? acteur.services.length : i; };
  const ordonnes = [...admis].sort((a, b) => rang(a) - rang(b));
  const postes = new Set((acteur.postes ?? []).map(posteNormalise));
  const auPoste = ordonnes.flatMap((s) => membresDe(s).filter((m) => postes.has(posteNormalise(m.poste))).map((m) => ({ srv: s, m })));
  const parService = ordonnes.filter((s) => acteur.nature || acteur.services.includes(s.code))
    .flatMap((s) => membresDe(s).map((m) => ({ srv: s, m })));
  return [...auPoste, ...parService];
}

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
    const acteurDef = ACTEURS[acteur];
    const membres = new Map();
    for (const srv of services.filter((x) => !acteurDef.nature || x.nature === acteurDef.nature)) {
      membres.set(srv.id, await exiger('GET', `/api/services/${srv.id}/membres`, undefined, `Membres du service ${srv.code}`));
    }
    for (const { srv, m } of ordreCandidats(acteurDef, services, (x) => membres.get(x.id) ?? [])) {
      if (!m.actif || RESERVES.has(m.individu) || pris.has(m.ind_id)) continue;
      const trouves = await exiger('GET', `/api/auth/personnes?recherche=${encodeURIComponent(m.individu)}`, undefined, 'Recherche du salarié');
      const p = trouves.find((x) => String(x.personne.id) === String(m.ind_id));
      // Salarié sans compte, autorisé, et pas intérimaire (fin de validité obligatoire, jamais ADMIN).
      if (!p || p.compte || !p.personne.autorisee || p.personne.fin_obligatoire) continue;
      await exiger('POST', '/api/auth/comptes', { code, type_element: p.personne.type, id_element: p.personne.id, profil }, `Création de ${code}`);
      pris.add(m.ind_id);
      cree = { compte: code, nom: p.personne.libelle, profil, service: srv.libelle, poste: m.poste ?? null };
      break;
    }
    if (!cree) arreter(`${code} : aucun salarié sans compte au poste ${(acteurDef.postes ?? []).join(', ')} ni dans les services ${souhaites.join(', ')}${acteurDef.nature ? ` (nature ${acteurDef.nature} exigée)` : ''} (données de démonstration attendues)`);
    acteurs[acteur] = cree;
    console.log(`${code} : créé pour ${cree.nom} (${cree.poste ?? '?'}, ${cree.service}, ${profil})`);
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
