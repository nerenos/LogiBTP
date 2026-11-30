import { test, Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { seConnecter, TAG_API } from './outils/connexion';
import { patienterSurLimiteDebit } from './outils/documents';

/**
 * Audit d'accessibilité de toute l'application (axe-core, WCAG 2.1 AA + 2.5.8), pour l'agent ui-auditor.
 * Complète e2e/audit-a11y.spec.ts (salariés) : chaque écran des menus, une fiche ou un document ouvert depuis chaque
 * liste, le module Terrain à 390 px. N'échoue jamais sur un défaut ni sur un écran qui ne se charge pas : tout est noté.
 * Rapports : test-results/a11y-application/rapport.md (condensé), rapport.json (détail), ecrans.md (état de chaque écran).
 * Lecture seule : n'enregistre rien (aucun clic sur Enregistrer, Supprimer, Valider).
 * Lancement (API démarrée, client en aperçu, BASE_URL et comptes de e2e/.env) :
 *   npx playwright test e2e/audit-a11y-application.spec.ts --project=chromium --workers=1 --trace off
 * Filtrer un domaine : ajouter --grep "Stock".
 */

const TAGS_WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const THEMES = ['light', 'dark'] as const;
const DOSSIER = join('test-results', 'a11y-application');
const EXEMPLES_PAR_REGLE = 8;

/**
 * Écran à auditer : `detail` ouvre en plus la première ligne de la liste (fiche, document…) sous ce nom ; `parametres`
 * complète l'adresse d'un écran qui en exige (chantier, dépôt, article, document), lus par l'API de la base auditée
 * (null : donnée absente, écran noté non ouvert).
 */
type Ecran = { nom: string; url: string; detail?: string; parametres?: (page: Page) => Promise<string | null> };

/** Lecture JSON de l'API avec la session de la page (null en cas d'échec). */
async function lireApi<T>(page: Page, chemin: string): Promise<T | null> {
  const r = await page.request.get(chemin).catch(() => null);
  return r?.ok() ? ((await r.json().catch(() => null)) as T | null) : null;
}

/** Premier chantier d'un client (ni dépôt ni chantier interne), sinon le premier chantier ouvert. */
async function chantierAudite(page: Page) {
  const chantiers = await lireApi<{ id: number; interne: boolean; client: string | null }[]>(page, '/api/pointage/chantiers');
  return (chantiers?.find((c) => !c.interne && c.client) ?? chantiers?.[0])?.id ?? null;
}

const PARAMETRES = {
  /** Faits de rentabilité d'un chantier. */
  faits: async (page: Page) => { const c = await chantierAudite(page); return c ? `?chantier=${c}` : null; },
  /** Projection d'un article de stock (PARP20 de la démonstration, sinon le premier) dans le premier dépôt. */
  projection: async (page: Page) => {
    const lieux = await lireApi<{ id: number; depot: boolean }[]>(page, '/api/stock/lieux');
    const articles = await lireApi<{ id: number; code: string }[]>(page, '/api/stock/articles');
    const lieu = lieux?.find((l) => l.depot) ?? lieux?.[0];
    const article = articles?.find((a) => a.code === 'PARP20') ?? articles?.[0];
    return lieu && article ? `?lieu=${lieu.id}&article=${article.id}` : null;
  },
  /** Aperçu de l'édition du premier devis. */
  edition: async (page: Page) => {
    const types = await lireApi<{ tyd_id: number; tyd_code: string }[]>(page, '/api/types-document');
    const devis = types?.find((t) => t.tyd_code === 'V_DEVIS')?.tyd_id;
    const documents = await lireApi<{ ent_id: number; ent_tyd_id: number }[]>(page, '/api/documents');
    const d = documents?.find((x) => x.ent_tyd_id === devis) ?? documents?.[0];
    return d ? `?source=document&id=${d.ent_id}` : null;
  },
  /** Suivi CRM d'un chantier. */
  suivi: async (page: Page) => { const c = await chantierAudite(page); return c ? `?type=chantier&id=${c}` : null; },
};

const DOMAINES: Record<string, Ecran[]> = {
  'Accueil et compte': [
    { nom: 'Accueil', url: '/' },
    { nom: 'Mon compte', url: '/compte' },
    { nom: 'Notifications', url: '/notifications' },
    { nom: 'Page introuvable', url: '/404' },
  ],
  'Commercial': [
    { nom: 'Liste des devis', url: '/liste/devis', detail: 'Document : devis' },
    { nom: 'Liste des commandes', url: '/liste/commandes', detail: 'Document : commande client' },
    { nom: 'Liste des livraisons', url: '/liste/livraisons' },
    { nom: 'Liste des factures', url: '/liste/factures', detail: 'Document : facture' },
    { nom: 'Liste des documents', url: '/liste/documents' },
    { nom: 'Marchés à facturer', url: '/marches/a-facturer' },
    { nom: 'Règlements reçus', url: '/reglements?sens=E' },
    { nom: 'Règlements émis', url: '/reglements?sens=D' },
    { nom: 'Relances', url: '/relances' },
    { nom: 'Facture électronique', url: '/facture-electronique' },
    { nom: 'Factures électroniques reçues', url: '/liste/fe_recues?vue=1014' },
    { nom: 'Flux de facture électronique', url: '/liste/fe_flux?vue=1015' },
  ],
  'Achats et sous-traitance': [
    { nom: 'Demandes de prix', url: '/liste/achats_ddp' },
    { nom: 'Commandes fournisseurs', url: '/liste/achats_commandes', detail: 'Document : commande fournisseur' },
    { nom: 'Réceptions fournisseurs', url: '/liste/achats_livraisons' },
    { nom: 'Factures fournisseurs', url: '/liste/achats_factures', detail: 'Document : facture fournisseur' },
    { nom: 'Marchés de sous-traitance', url: '/liste/marches_st', detail: 'Fiche : marché de sous-traitance' },
    { nom: 'Comparatif de consultation', url: '/consultation/comparatif' },
  ],
  'Affaires et chantiers': [
    { nom: 'Projets', url: '/liste/projets', detail: 'Fiche : projet' },
    { nom: 'Affaires', url: '/liste/affaires', detail: 'Fiche : affaire' },
    { nom: 'Chantiers', url: '/liste/chantiers', detail: 'Fiche : chantier' },
    { nom: 'Marchés', url: '/liste/marches', detail: 'Fiche : marché' },
    { nom: 'Rentabilité', url: '/rentabilite' },
    { nom: 'Rentabilité : facturation', url: '/rentabilite/facturation' },
    { nom: 'Rentabilité : faits', url: '/rentabilite/faits', parametres: PARAMETRES.faits },
  ],
  'Exécution et ordres': [
    { nom: 'Ordres', url: '/liste/ordres?vue=1000', detail: 'Document : ordre' },
    { nom: 'Ordres (autre vue)', url: '/liste/ordres?vue=1100' },
    { nom: 'Synthèse d\'exécution', url: '/execution/synthese' },
    { nom: 'Atelier', url: '/execution/atelier' },
    { nom: 'Délégations', url: '/execution/delegations' },
    { nom: 'Équipements SAV', url: '/liste/sav_equipements', detail: 'Équipement SAV' },
    { nom: 'Nouvel équipement SAV', url: '/sav/equipement/nouveau' },
  ],
  'Planning et pointage': [
    { nom: 'Planning (Gantt chantiers)', url: '/planning?vue=CHANTIERS_GANTT' },
    { nom: 'Planning (charge par service)', url: '/planning?vue=CHARGE_SERVICE' },
    { nom: 'Planning (pose semaine)', url: '/planning?vue=POSE_SEMAINE' },
    { nom: 'Planning (atelier jour)', url: '/planning?vue=ATELIER_JOUR' },
    { nom: 'Planning (livraisons)', url: '/planning?vue=LIVRAISONS' },
    { nom: 'Équipes', url: '/planning/equipes' },
    { nom: 'Saisie des pointages', url: '/pointage/saisie' },
    { nom: 'Synthèse des pointages', url: '/pointage/synthese' },
    { nom: 'Congés', url: '/pointage/conges' },
    { nom: 'Export des pointages', url: '/pointage/export' },
    { nom: 'Restaurants', url: '/pointage/restaurants' },
    { nom: 'Liste des pointages', url: '/liste/pointages?vue=1010' },
    { nom: 'Liste des repas', url: '/liste/repas?vue=1013' },
  ],
  'Ressources': [
    { nom: 'Salariés', url: '/liste/salaries', detail: 'Fiche : salarié' },
    { nom: 'Matériels', url: '/liste/materiels', detail: 'Fiche : matériel' },
    { nom: 'Ressources', url: '/liste/ressources' },
    { nom: 'Habilitations', url: '/ressources/habilitations' },
    { nom: 'Relevés à valider', url: '/ressources/releves-a-valider' },
  ],
  'Annuaire et bibliothèque': [
    { nom: 'Tiers', url: '/liste/tiers?vue=20', detail: 'Fiche : personne' },
    { nom: 'Contacts', url: '/liste/contacts?vue=25', detail: 'Fiche : individu' },
    { nom: 'Graphe de l\'annuaire', url: '/annuaire/graphe' },
    { nom: 'Société', url: '/annuaire/societe' },
    { nom: 'Bibliothèque', url: '/liste/bibliotheque?vue=12', detail: 'Fiche : élément de bibliothèque' },
    { nom: 'Bibliothèque (autre vue)', url: '/liste/bibliotheque?vue=1400' },
  ],
  'Stock': [
    { nom: 'Stock', url: '/stock' },
    { nom: 'Magasin', url: '/stock/magasin' },
    { nom: 'Stock à valider', url: '/stock/a-valider' },
    { nom: 'Approvisionnement', url: '/stock/approvisionnement' },
    { nom: 'Clôtures', url: '/stock/clotures' },
    { nom: 'Dotations', url: '/stock/dotations' },
    { nom: 'État valorisé', url: '/stock/etat-valorise' },
    { nom: 'Inventaires', url: '/stock/inventaires' },
    { nom: 'Projection', url: '/stock/projection', parametres: PARAMETRES.projection },
    { nom: 'Dépôts', url: '/liste/depots' },
    { nom: 'Mouvements de stock', url: '/liste/stk_mouvements', detail: 'Mouvement de stock' },
    { nom: 'Lots de stock', url: '/liste/stk_lots', detail: 'Lot de stock' },
  ],
  'CRM, mail et GED': [
    { nom: 'CRM : notes', url: '/crm?vue=toutes', detail: 'CRM : note' },
    { nom: 'CRM : nouvelle note', url: '/crm/note/nouveau' },
    { nom: 'CRM : demandes', url: '/crm/demandes', detail: 'CRM : demande' },
    { nom: 'CRM : nouvelle demande', url: '/crm/demande/nouveau' },
    { nom: 'CRM : plans', url: '/crm/plans', detail: 'CRM : plan' },
    { nom: 'CRM : diffusions', url: '/crm/diffusions', detail: 'CRM : diffusion' },
    { nom: 'CRM : fil', url: '/crm/fil' },
    { nom: 'CRM : rappels', url: '/crm/rappels' },
    { nom: 'CRM : suivi', url: '/crm/suivi', parametres: PARAMETRES.suivi },
    { nom: 'Mail', url: '/mail' },
    { nom: 'Nouveau mail', url: '/mail/nouveau' },
    { nom: 'GED', url: '/ged' },
    { nom: 'GED : coffre', url: '/ged?coffre=1' },
  ],
  'Comptabilité, éditions et imports': [
    { nom: 'Plan comptable', url: '/comptabilite/plan' },
    { nom: 'Tiers comptables', url: '/comptabilite/tiers' },
    { nom: 'Ventilation', url: '/comptabilite/ventilation' },
    { nom: 'Export comptable', url: '/comptabilite/export' },
    { nom: 'Éditions', url: '/edition', parametres: PARAMETRES.edition },
    { nom: 'Import carburant', url: '/import/carburant' },
    { nom: 'Import OptimBTP', url: '/import/optimbtp' },
    { nom: 'Traitements', url: '/parametres/traitements' },
    { nom: 'Agents : propositions', url: '/agents/propositions' },
    { nom: 'Agents : journal', url: '/agents/journal' },
  ],
  'Paramètres': [
    '', 'agents', 'annuaire', 'bibliotheque', 'bornes', 'calendriers', 'champs-supplementaires', 'comptabilite', 'comptes',
    'connexions', 'crm', 'documents', 'droits', 'editions', 'execution', 'ged', 'installation', 'mail', 'modules',
    'notifications', 'planning', 'pointage', 'raccourcis', 'referentiels', 'rentabilite', 'reprise', 'ressources',
    'revision', 'services', 'sous-traitance', 'stock',
  ].map((p) => ({ nom: `Paramètres${p ? ` : ${p}` : ''}`, url: `/parametres${p ? `/${p}` : ''}` })),
};

/** Module Terrain, en 390 × 844 (cibles tactiles de 44 px mesurées en plus d'axe). */
const TERRAIN: Ecran[] = [
  { nom: 'Terrain : accueil', url: '/terrain' },
  { nom: 'Borne', url: '/borne' },
];

type Noeud = { cible: string; html: string; resume: string };
type Constat = { domaine: string; page: string; theme: string; regle: string; impact: string; aide: string; url: string; noeuds: Noeud[] };
type EtatEcran = { domaine: string; page: string; url: string; theme: string; etat: string; erreurs: string[]; mesures?: Record<string, unknown> };

const constats: Constat[] = [];
const ecrans: EtatEcran[] = [];

async function scanner(page: Page, domaine: string, nom: string, theme: string, mesures?: Record<string, unknown>) {
  const r = await new AxeBuilder({ page }).withTags(TAGS_WCAG).analyze();
  for (const v of r.violations) {
    constats.push({
      domaine, page: nom, theme, regle: v.id, impact: v.impact ?? 'inconnu', aide: v.help, url: v.helpUrl,
      noeuds: v.nodes.map((n) => ({ cible: n.target.join(' '), html: n.html.slice(0, 200), resume: (n.failureSummary ?? '').slice(0, 300) })),
    });
  }
  return r.violations.length;
}

/** Contrôles des règles du projet visibles dans le DOM (complément d'axe, à confirmer dans les sources). */
async function mesurerRegles(page: Page, cibleMin: number) {
  return page.evaluate((min) => {
    const visible = (e: Element) => { const r = (e as HTMLElement).getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    const selects = [...document.querySelectorAll('#pages select')].filter(visible).length;
    const interactifs = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), [role=button], [role=tab], [role=menuitem]')].filter(visible);
    const petites = interactifs.filter((e) => { const r = e.getBoundingClientRect(); return r.width < min || r.height < min; });
    const exemples = [...new Set(petites.map((e) => {
      const r = e.getBoundingClientRect();
      const cls = (e.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).slice(0, 2).join('.');
      return `${e.tagName.toLowerCase()}${cls ? `.${cls}` : ''} ${Math.round(r.width)}×${Math.round(r.height)}`;
    }))].slice(0, 6);
    const titres = { h1: document.querySelectorAll('#pages h1').length, main: document.querySelectorAll('main').length };
    const debordement = document.documentElement.scrollWidth > window.innerWidth + 1;
    return { selects_natifs: selects, cibles_sous_min: petites.length, cibles_total: interactifs.length, exemples_cibles: exemples, ...titres, debordement_horizontal: debordement };
  }, cibleMin);
}

async function stabiliser(page: Page) {
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => undefined);
  await page.waitForTimeout(300);
}

/** Ouvre un écran ; pour une liste, recharge tant que les lignes n'apparaissent pas (défaut connu de la liste). */
async function ouvrir(page: Page, url: string) {
  await page.goto(url);
  await stabiliser(page);
  if (url.startsWith('/liste/')) {
    for (let essai = 0; essai < 4; essai++) {
      if (await page.locator('table tbody tr').first().isVisible().catch(() => false)) break;
      if (await page.locator('.liste-vide, .vide').first().isVisible().catch(() => false)) break;
      await page.reload();
      await stabiliser(page);
    }
  }
}

async function auditerEcran(page: Page, domaine: string, e: Ecran, theme: string, cibleMin: number) {
  const erreurs: string[] = [];
  const surConsole = (m: { type(): string; text(): string }) => { if (m.type() === 'error') erreurs.push(m.text().slice(0, 200)); };
  const surErreur = (err: Error) => erreurs.push(`pageerror: ${err.message.slice(0, 200)}`);
  page.on('console', surConsole);
  page.on('pageerror', surErreur);
  try {
    const parametres = e.parametres ? await e.parametres(page) : '';
    if (parametres === null) {
      ecrans.push({ domaine, page: e.nom, url: e.url, theme, etat: 'non ouvert : donnée absente pour les paramètres de l\'adresse', erreurs: [] });
      return;
    }
    const url = `${e.url}${parametres}`;
    await ouvrir(page, url);
    const mesures = await mesurerRegles(page, cibleMin);
    const n = await scanner(page, domaine, e.nom, theme, mesures);
    ecrans.push({ domaine, page: e.nom, url, theme, etat: `ok (${n} règle(s) en défaut)`, erreurs: [...erreurs], mesures });

    if (e.detail) {
      erreurs.length = 0;
      const ligne = page.locator('table tbody tr').first();
      if (!(await ligne.isVisible().catch(() => false))) {
        ecrans.push({ domaine, page: e.detail, url: e.url, theme, etat: 'non ouvert : liste vide ou non chargée', erreurs: [] });
      } else {
        const avant = page.url();
        await ligne.locator('td').nth(1).dblclick().catch(() => undefined);
        await page.waitForURL((u) => u.toString() !== avant, { timeout: 10000 }).catch(() => undefined);
        await stabiliser(page);
        const m2 = await mesurerRegles(page, cibleMin);
        const n2 = await scanner(page, domaine, e.detail, theme, m2);
        ecrans.push({ domaine, page: e.detail, url: new URL(page.url()).pathname, theme, etat: `ok (${n2} règle(s) en défaut)`, erreurs: [...erreurs], mesures: m2 });
        await auditerOnglets(page, domaine, e.detail, theme);
      }
    }
  } catch (err) {
    ecrans.push({ domaine, page: e.nom, url: e.url, theme, etat: `échec : ${(err as Error).message.split('\n')[0].slice(0, 160)}`, erreurs: [...erreurs] });
  } finally {
    page.off('console', surConsole);
    page.off('pageerror', surErreur);
  }
}

/** Onglets d'une fiche (module Fiche) : chaque onglet scanné, comme l'audit des salariés. */
async function auditerOnglets(page: Page, domaine: string, nom: string, theme: string) {
  const onglets = page.locator('.fiche-onglets [data-section]');
  const sections = await onglets.evaluateAll((bs) => bs.map((b) => (b as HTMLElement).dataset.section!)).catch(() => [] as string[]);
  for (const section of sections.slice(1)) {
    const onglet = page.locator(`.fiche-onglets [data-section="${section}"]`);
    const titre = (await onglet.getAttribute('data-titre').catch(() => null)) ?? (await onglet.innerText().catch(() => section)).trim();
    try {
      await onglet.click({ timeout: 5000 });
      await stabiliser(page);
      await scanner(page, domaine, `${nom} — ${titre}`, theme);
    } catch { /* onglet non cliquable : noté par l'absence de scan */ }
  }
}

const ORDRE_IMPACT = ['critical', 'serious', 'moderate', 'minor', 'inconnu'];

function ecrireRapport() {
  mkdirSync(DOSSIER, { recursive: true });
  const parRegle = new Map<string, Constat[]>();
  for (const c of constats) parRegle.set(c.regle, [...(parRegle.get(c.regle) ?? []), c]);
  const regles = [...parRegle.entries()].sort(([, a], [, b]) => ORDRE_IMPACT.indexOf(a[0].impact) - ORDRE_IMPACT.indexOf(b[0].impact));
  writeFileSync(join(DOSSIER, 'rapport.json'), JSON.stringify({ ecrans, regles: Object.fromEntries(regles) }, null, 2));

  const l: string[] = [`# Audit axe de l'application — ${new Date().toISOString().slice(0, 10)}`, '', `Écrans : ${ecrans.length} passages (clair + sombre).`, ''];
  for (const [regle, cs] of regles) {
    const noeuds = cs.flatMap((c) => c.noeuds.map((n) => ({ ...n, ou: `${c.page} (${c.theme})` })));
    const uniques = [...new Map(noeuds.map((n) => [n.cible, n])).values()];
    const pages = [...new Set(cs.map((c) => c.page))];
    l.push(`## ${regle} — ${cs[0].impact} — ${noeuds.length} nœud(s), ${uniques.length} sélecteur(s), ${pages.length} écran(s)`);
    l.push(`${cs[0].aide} (${cs[0].url})`, '', `Écrans : ${pages.join(', ')}`, '');
    for (const n of uniques.slice(0, EXEMPLES_PAR_REGLE)) {
      l.push(`- \`${n.cible}\` — ${n.ou}`, `  - \`${n.html.replace(/`/g, "'")}\``, `  - ${n.resume.replace(/\n/g, ' ')}`);
    }
    if (uniques.length > EXEMPLES_PAR_REGLE) l.push(`- … ${uniques.length - EXEMPLES_PAR_REGLE} autre(s) : voir rapport.json`);
    l.push('');
  }
  writeFileSync(join(DOSSIER, 'rapport.md'), l.join('\n'));

  const e: string[] = ['# État des écrans', '', '| Domaine | Écran | Adresse | Thème | État | Erreurs console | select natifs | cibles < min | h1 | débordement |', '|---|---|---|---|---|---|---|---|---|---|'];
  for (const x of ecrans) {
    const m = x.mesures ?? {};
    e.push(`| ${x.domaine} | ${x.page} | \`${x.url}\` | ${x.theme} | ${x.etat} | ${x.erreurs.length ? x.erreurs.map((t) => t.replace(/\|/g, '/')).join(' ; ') : ''} | ${m.selects_natifs ?? ''} | ${m.cibles_sous_min ?? ''}/${m.cibles_total ?? ''} ${(m.exemples_cibles as string[] | undefined)?.join(', ') ?? ''} | ${m.h1 ?? ''} | ${m.debordement_horizontal ? 'oui' : ''} |`);
  }
  writeFileSync(join(DOSSIER, 'ecrans.md'), e.join('\n'));
}

test.describe('Audit accessibilité — application', { tag: TAG_API }, () => {
  test.afterAll(ecrireRapport);

  for (const theme of THEMES) {
    for (const [domaine, liste] of Object.entries(DOMAINES)) {
      test(`${domaine} (${theme})`, async ({ page }) => {
        test.setTimeout(30_000 + liste.length * 40_000);
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.emulateMedia({ colorScheme: theme });
        await patienterSurLimiteDebit(page);
        await seConnecter(page, 'admin');
        for (const e of liste) await auditerEcran(page, domaine, e, theme, 24);
      });
    }
    test(`Terrain mobile (${theme})`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.emulateMedia({ colorScheme: theme });
      await patienterSurLimiteDebit(page);
      await seConnecter(page, 'admin');
      for (const e of TERRAIN) await auditerEcran(page, 'Terrain (390 px)', e, theme, 44);
    });
  }
});
