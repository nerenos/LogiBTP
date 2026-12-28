// Comptes des agents testeurs (skill campagne-ui) : crée les comptes « test_* » qui manquent pour des salariés de la
// démonstration (choisis sur leur poste), les ajoute au service de leur métier et écrit .testeurs/acteurs.json.
// Rejouable ; ne touche à aucun compte dont l'identifiant ne commence pas par « test_ ».
// Usage, à la racine : node scripts/testeurs/preparer.mjs [adresse] [--reaffecter]   (défaut http://demo.localhost:4173)
//   --reaffecter : les comptes test_* d'un salarié dont le poste ne convient pas passent à un salarié du bon poste
//                  (l'ancien compte est renommé, puis réutilisé pour un autre acteur ou désactivé).
// Administrateur : TESTEURS_ADMIN_ID, sinon E2E_ADMIN_ID de e2e/.env. Connexion de test (ComptesTest) exigée.
import { mkdirSync, writeFileSync } from 'node:fs';
import { DOSSIER, adresseLocale, arreter, ouvrir } from './commun.mjs';

/** Acteurs : profil, postes convenables par préférence, service à rejoindre en plus (droits et tâches par service). */
const ACTEURS = {
  gerant: { profil: 'ADMIN', postes: ['Directeur'], service: 'DIRECTION' },
  comptable: { profil: 'COMPTABLE', postes: ['Comptable'], service: 'ADMIN' },
  conducteur: { profil: 'CONDUCTEUR', postes: ['Conducteur de travaux'], service: 'CHANTIER' },
  'chef-equipe': { profil: 'CHEF_EQUIPE', postes: ['Chef d\'équipe'], service: 'CHANTIER' },
  // Magasinier : reconnu par un service de nature LOGISTIQUE (StockBtp.MagasinierAsync), pas par son profil.
  magasinier: { profil: 'MAGASINIER', postes: ['Magasinier'], service: 'LOGISTIQUE' },
  metreur: { profil: 'SAISIE', postes: ['Métreur'], service: 'BE' },
  commerciale: { profil: 'SAISIE', postes: ['Commercial', 'Chargé d\'affaires', 'Assistante'], service: 'VENTE' },
  acheteur: { profil: 'SAISIE', postes: ['Acheteur', 'Assistante'], service: 'ACHAT' },
  rh: { profil: 'RH', postes: ['Responsable RH', 'Assistante direction', 'Assistante'], service: 'ADMIN' },
  technicien: { profil: 'SAISIE', postes: ['Technicien SAV', 'Mécanicien'], service: 'POSE' },
  integrateur: { profil: 'ADMIN', postes: ['Responsable QSE'], service: null },
  'touche-a-tout': { profil: 'ADMIN', postes: ['Responsable QSE'], service: null },
};
const identifiant = (acteur) => `test_${acteur.replaceAll('-', '_')}`;

/** Salariés employés par les scénarios e2e (e2e/outils) : jamais pris par un testeur. */
const RESERVES = new Set(['Noël Vincent', 'Jérôme Boyer', 'Chloé Blanc', 'Maëlys Garçon', 'Jérôme Bonnet', 'Inès Boyer',
  'François André', 'Frédéric Boyer', 'Loïc Blanc']);

const options = process.argv.slice(2);
const reaffecter = options.includes('--reaffecter');
let navigateur;
try {
  const adresse = adresseLocale(options.find((o) => !o.startsWith('--')));
  const admin = process.env.TESTEURS_ADMIN_ID ?? process.env.E2E_ADMIN_ID;
  let exiger;
  ({ navigateur, exiger } = await ouvrir(adresse));
  if (!admin) arreter('Administrateur inconnu : renseigner E2E_ADMIN_ID dans e2e/.env, ou TESTEURS_ADMIN_ID.');
  await exiger('POST', '/api/auth/test/connexion', { identifiant: admin },
    `Compte administrateur « ${admin} » refusé par ${adresse} (à créer pour cette société : comptes creer-admin <pseudo> --societe demo)`);

  // Salariés actifs et leur poste ; homonymes écartés (un testeur doit pouvoir être désigné par son nom).
  const lignes = await exiger('GET', '/api/pointage/salaries', undefined, 'Lecture des salariés');
  const salaries = lignes.map((l) => l.salarie ?? l).map((s) => ({ nom: `${s.prenom} ${s.nom}`, poste: s.fonction ?? '', interimaire: s.interimaire }));
  const nombre = new Map();
  for (const s of salaries) nombre.set(s.nom, (nombre.get(s.nom) ?? 0) + 1);
  const posteDe = (nom) => salaries.find((s) => s.nom === nom)?.poste ?? '';

  const lireComptes = async () => {
    const r = await exiger('GET', '/api/auth/comptes', undefined, 'Lecture des comptes');
    return (Array.isArray(r) ? r : r.comptes ?? r.lignes ?? []).filter((c) => c.code?.startsWith('test_'));
  };
  const modifier = (c, champs) => exiger('PUT', `/api/auth/comptes/${c.id}`, { code: c.code, profil: c.profil, actif: c.actif, ...champs }, `Modification de ${c.code}`);

  let comptes = await lireComptes();
  const mauvais = Object.entries(ACTEURS).map(([acteur, a]) => ({ a, c: comptes.find((x) => x.code === identifiant(acteur)) }))
    .filter(({ a, c }) => c && !a.postes.includes(posteDe(c.libelle)));
  if (mauvais.length && !reaffecter) {
    console.warn('Postes qui ne concordent pas (option --reaffecter pour corriger) :');
    for (const { a, c } of mauvais) console.warn(`  ${c.code} : ${c.libelle}, « ${posteDe(c.libelle) || 'sans poste'} » au lieu de « ${a.postes.join(' ou ')} »`);
  }
  if (reaffecter && mauvais.length) {
    for (const { c } of mauvais) await modifier(c, { code: `test_libre_${c.id}` });
    comptes = await lireComptes();
  }

  const services = await exiger('GET', '/api/services', undefined, 'Lecture des services');
  const acteurs = {};
  for (const [acteur, { profil, postes, service }] of Object.entries(ACTEURS)) {
    const code = identifiant(acteur);
    let compte = comptes.find((c) => c.code === code);
    if (compte) {
      if (compte.actif === false) console.warn(`${code} : compte désactivé, à réactiver dans Paramètres > Comptes`);
      if (compte.profil !== profil) {
        await modifier(compte, { profil });
        console.log(`${code} : profil ${compte.profil} remplacé par ${profil}`);
        compte = { ...compte, profil };
      }
      console.log(`${code} : existant (${compte.libelle}, ${posteDe(compte.libelle) || 'sans poste'})`);
    } else {
      const candidats = postes.flatMap((p) => salaries.filter((s) => s.poste === p && !s.interimaire && !RESERVES.has(s.nom) && nombre.get(s.nom) === 1));
      for (const s of candidats) {
        const libre = comptes.find((c) => c.libelle === s.nom && c.code.startsWith('test_libre_'));
        if (libre) {
          await modifier(libre, { code, profil, actif: true });
          compte = { ...libre, code, profil };
          break;
        }
        const trouves = await exiger('GET', `/api/auth/personnes?recherche=${encodeURIComponent(s.nom)}`, undefined, 'Recherche du salarié');
        const p = trouves.find((x) => x.personne.libelle === s.nom);
        // Salarié sans compte, autorisé, et pas intérimaire (fin de validité obligatoire, jamais ADMIN).
        if (!p || p.compte || !p.personne.autorisee || p.personne.fin_obligatoire) continue;
        await exiger('POST', '/api/auth/comptes', { code, type_element: p.personne.type, id_element: p.personne.id, profil }, `Création de ${code}`);
        compte = { code, profil, libelle: s.nom, id_element: p.personne.id };
        break;
      }
      if (!compte) arreter(`${code} : aucun salarié sans compte au poste ${postes.join(', ')} (données de démonstration attendues)`);
      comptes = await lireComptes();
      console.log(`${code} : prêt pour ${compte.libelle} (${posteDe(compte.libelle)}, ${profil})`);
    }

    // Service du métier : ajouté aux services du salarié, sans changer son service principal.
    // Poste qui ne convient pas : rien n'est ajouté tant que le compte n'est pas réaffecté.
    const srv = service && postes.includes(posteDe(compte.libelle)) && services.find((x) => x.code === service);
    if (srv) {
      const membres = await exiger('GET', `/api/services/${srv.id}/membres`, undefined, `Membres du service ${service}`);
      if (!membres.some((m) => String(m.ind_id) === String(compte.id_element))) {
        await exiger('PUT', `/api/services/${srv.id}/membres`,
          [...membres.map((m) => ({ ind_id: m.ind_id, principal: m.principal })), { ind_id: Number(compte.id_element), principal: false }], `Ajout au service ${service}`);
        console.log(`  ajouté au service ${srv.libelle}`);
      }
    }
    acteurs[acteur] = { compte: code, nom: compte.libelle, poste: posteDe(compte.libelle), profil: compte.profil, service: srv ? srv.libelle : null };
  }
  for (const c of comptes.filter((x) => x.code.startsWith('test_libre_') && x.actif !== false)) {
    await modifier(c, { actif: false });
    console.log(`${c.code} : désactivé (${c.libelle})`);
  }

  mkdirSync(DOSSIER, { recursive: true });
  writeFileSync(`${DOSSIER}/.gitignore`, '*\n'); // rapports bruts et captures hors dépôt
  writeFileSync(`${DOSSIER}/acteurs.json`, `${JSON.stringify({ adresse, acteurs }, null, 2)}\n`);
  console.log(`Prêt : ${Object.keys(acteurs).length} acteurs, ${DOSSIER}/acteurs.json (${adresse})`);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await navigateur?.close();
}
