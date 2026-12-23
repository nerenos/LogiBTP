// Outils communs des scripts des agents testeurs : adresse locale exigée, navigateur, appels faits depuis la page.
import { chromium } from '@playwright/test';

try { process.loadEnvFile('e2e/.env'); } catch { /* fichier absent : variables du système seules */ }

export const DOSSIER = '.testeurs';
export const arreter = (message) => { throw new Error(message); };

/** Adresse locale (les testeurs écrivent dans la base) ; arrêt sinon. */
export function adresseLocale(valeur) {
  const adresse = (valeur ?? process.env.TESTEURS_URL ?? 'http://demo.localhost:4173').replace(/\/$/, '');
  const hote = new URL(adresse).hostname;
  if (hote !== 'localhost' && hote !== '127.0.0.1' && !hote.endsWith('.localhost')) {
    arreter(`Adresse refusée : ${adresse}. Les testeurs écrivent dans la base, seule une application locale est permise.`);
  }
  return adresse;
}

export const pause = (ms) => new Promise((f) => setTimeout(f, ms));

/**
 * Page ouverte sur une réponse brute de l'API (`/api/sante`) ; les appels passent par elle (Node sous Windows ne résout
 * pas toujours *.localhost). Jamais sur un écran : l'application change de page d'elle-même quand la session s'ouvre.
 */
export async function ouvrir(adresse, options = {}) {
  const navigateur = await chromium.launch();
  try {
    const page = await (await navigateur.newContext({ serviceWorkers: 'block', ...options })).newPage();
    await page.goto(`${adresse}/api/sante`).catch(() => arreter(`Application injoignable sur ${adresse} : démarrer PostgreSQL, l'API et le client (npm run apercu --workspace client).`));
    const appeler = async (methode, chemin, corps) => {
      for (let essai = 0; ; essai++) {
        const r = await page.evaluate(async ([m, c, b]) => {
          const rep = await fetch(c, { method: m, headers: b ? { 'Content-Type': 'application/json' } : {}, body: b ? JSON.stringify(b) : undefined });
          return { ok: rep.ok, statut: rep.status, corps: await rep.json().catch(() => ({})) };
        }, [methode, chemin, corps]);
        if (r.statut !== 429 || essai >= 10) return r;
        await pause(1500);
      }
    };
    const exiger = async (methode, chemin, corps, quoi) => {
      const r = await appeler(methode, chemin, corps);
      return r.ok ? r.corps : arreter(`${quoi} : ${r.statut} ${r.corps.code ?? ''} ${r.corps.title ?? ''}`.trim());
    };
    const session = await exiger('GET', '/api/auth/session', undefined, 'API injoignable');
    if (!session.comptes_test) arreter('Connexion de test absente (Authentification:ComptesTest) : lancer l\'API en développement. Aucun mot de passe n\'est confié aux agents.');
    return { navigateur, page, exiger };
  } catch (e) {
    await navigateur.close();
    throw e;
  }
}
