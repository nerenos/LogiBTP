// Relevé d'unité des écrans pour l'agent testeur-touche-a-tout : ouvre chaque écran des menus et des routes, mesure
// (titres, boutons, champs, couleurs, textes, erreurs) et compare. Lecture seule : aucun clic, aucun enregistrement.
// Usage, à la racine : node scripts/testeurs/relever-ecrans.mjs [adresse] [--dossier .testeurs/T1223b/ecrans] [--zone U5] [--ecrans adresses.txt]
// --ecrans : adresses à relever en plus (une par ligne : pièces, fiches), que ni les menus ni les routes sans paramètre ne donnent.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DOSSIER, adresseLocale, ouvrir, pause } from './commun.mjs';

const options = process.argv.slice(2);
const option = (nom) => { const i = options.indexOf(nom); return i < 0 ? undefined : options[i + 1]; };
const positionnel = options.find((o, i) => !o.startsWith('--') && !['--dossier', '--zone', '--ecrans'].includes(options[i - 1]));
const dossier = option('--dossier') ?? join(DOSSIER, 'ecrans');

/** Zones du tour des écrans (unite.md) ; première expression qui convient. */
const ZONES = [
  ['U7', /^\/(parametres|comptabilite|import|edition)/],
  ['U6', /^\/(planning|pointage|terrain|borne|ressources)|^\/liste\/(salaries|materiels|ressources|pointages|repas)/],
  ['U5', /^\/(stock|execution|sav)|^\/liste\/(stk|stock|depots|ordres|sav)/],
  ['U3', /^\/consultation|sens=D|^\/liste\/(achats|st_|marches_st)/],
  ['U2', /^\/(marches|reglements|relances|facture)|^\/liste\/(documents|devis|commandes|livraisons|situations|factures|fe_)/],
  ['U4', /^\/(annuaire|rentabilite)|^\/liste\/(projets|affaires|chantiers|marches|tiers|contacts|bibliotheque)/],
  ['U1', /./],
];
const zoneDe = (url) => ZONES.find(([, r]) => r.test(url))[0];

/** Écrans lus dans les sources (menus et routes sans paramètre) : le relevé suit l'application. */
function ecrans() {
  const menus = readFileSync('client/src/app/navigation/menus.js', 'utf8');
  const routes = readFileSync('client/src/app/pages/index.js', 'utf8');
  const urls = new Set(['/']);
  for (const [, t] of menus.matchAll(/url: L\('([^']+)'\)/g)) urls.add(`/liste/${t}`);
  for (const [, u] of menus.matchAll(/url: '(\/[^']*)'/g)) urls.add(u);
  const vus = new Set([...urls].map((u) => u.split(/[?#]/)[0]));
  for (const [, c] of routes.matchAll(/chemin: '([^']+)'/g)) {
    const chemin = c.replace(/\/:[a-z]+\?$/, '');
    if (!chemin.includes(':') && !vus.has(chemin) && chemin !== '/liste') urls.add(chemin);
  }
  if (option('--ecrans')) for (const u of readFileSync(option('--ecrans'), 'utf8').split(/\r?\n/)) if (u.trim()) urls.add(u.trim());
  // Créations (certaines écrivent dès l'ouverture), connexion et autorisation d'agent : jamais ouvertes.
  return [...urls].filter((u) => !/nouveau|^\/connexion|^\/agents\/autoriser|#/.test(u)).map((url) => ({ url, zone: zoneDe(url) }))
    .filter((e) => !option('--zone') || e.zone === option('--zone')).sort((a, b) => a.zone.localeCompare(b.zone));
}

/** Exécutée dans la page. */
function mesurer() {
  const racine = document.querySelector('#pages') ?? document.body;
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const tous = (s) => [...racine.querySelectorAll(s)].filter(visible);
  const net = (t) => (t ?? '').replace(/[\p{Extended_Pictographic}\uFE0F\u200D▾▸◂◀▶✕✖＋⟳↻🗙]/gu, '').replace(/\s+/g, ' ').trim();
  const style = (e) => {
    const c = getComputedStyle(e); const h = Math.round(e.getBoundingClientRect().height);
    return `${h} px, texte ${parseFloat(c.fontSize)} px, arrondi ${c.borderTopLeftRadius}, fond ${c.backgroundColor}`;
  };
  const compter = (l) => Object.entries(l.reduce((m, x) => { m[x] = (m[x] ?? 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1]);
  const boutons = tous('button');
  const textes = [];
  const marcheur = document.createTreeWalker(racine, NodeFilter.SHOW_TEXT);
  while (marcheur.nextNode()) { const n = marcheur.currentNode; if (n.textContent.trim() && n.parentElement && !/^(SCRIPT|STYLE|CODE|PRE)$/.test(n.parentElement.tagName) && visible(n.parentElement)) textes.push(n.textContent.trim()); }
  const chercher = (r) => [...new Set(textes.flatMap((t) => t.match(r) ?? []))].slice(0, 6);
  const tableaux = tous('table');
  return {
    titre_onglet: document.title, h1: tous('h1').map((e) => net(e.textContent)).slice(0, 4),
    libelles: [...new Set(boutons.map((b) => net(b.textContent)).filter((t) => t && t.length < 40))].slice(0, 60),
    boutons_sans_nom: boutons.filter((b) => !net(b.textContent) && !b.title && !b.getAttribute('aria-label')).length,
    principal: compter(tous('button.principal').map(style)), secondaire: compter(boutons.filter((b) => !b.classList.contains('principal')).map((b) => `${Math.round(b.getBoundingClientRect().height)} px`)).slice(0, 4),
    champs: compter(tous('input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file])').map((e) => `${Math.round(e.getBoundingClientRect().height)} px`)).slice(0, 4),
    titre_style: compter(tous('h1').map((e) => { const c = getComputedStyle(e); return `${parseFloat(c.fontSize)} px, graisse ${c.fontWeight}`; })),
    entetes: compter(tous('th').map((e) => `${Math.round(e.getBoundingClientRect().height)} px`)).slice(0, 2),
    tableaux: tableaux.length, tableaux_vides: tableaux.filter((t) => t.tBodies[0] && !t.tBodies[0].rows.length).length,
    listes_natives: tous('select').length, debordement: document.documentElement.scrollWidth > innerWidth + 1,
    dates_iso: chercher(/\b20\d\d-\d\d-\d\d\b/g), nombres_point: chercher(/(?<![\d.\w])\d+\.\d{2}(?![\d.\w])/g),
    nombres_colles: chercher(/(?<![\d.,\w])\d{4,},\d+/g), accords: chercher(/(?<![\d.,/\s]\s?)\b[01] [a-zà-ü]{3,}s\b/g),
    codes: chercher(/\b[A-Z]{3,}(?:_[A-Z0-9]+)+\b/g), cles: chercher(/\b[a-z]+(?:_[a-z]+)*\.[a-z_]+\.[a-z_]+\b/g),
    valeurs_brutes: chercher(/\b(?:undefined|NaN|null)\b|\[object \w+\]/g), vide: !racine.textContent.trim(),
  };
}

/** Mots concurrents pour une même action (référentiel R2) : à regarder quand deux mots d'un groupe sont employés. */
const SYNONYMES = {
  enregistrer: ['Enregistrer', 'Sauver', 'Sauvegarder'], créer: ['Nouveau', 'Nouvelle', 'Ajouter', 'Créer'], supprimer: ['Supprimer', 'Retirer', 'Effacer'],
  annuler: ['Annuler', 'Abandonner'], fermer: ['Fermer', 'Quitter'], modifier: ['Modifier', 'Éditer'], actualiser: ['Actualiser', 'Rafraîchir', 'Recharger'],
  imprimer: ['Imprimer', 'Éditer', 'Aperçu', 'PDF'], chercher: ['Rechercher', 'Chercher', 'Filtrer'], valider: ['Valider', 'Confirmer', 'Approuver', 'Accepter'],
};
const cellule = (t) => String(t).replace(/\|/g, '/').replace(/\n/g, ' ');

/** Usage majoritaire d'une mesure et écrans qui s'en écartent (valeur la plus fréquente de chaque écran). */
function ecarts(releve, cle) {
  const par = new Map();
  for (const e of releve) { const v = e.mesures?.[cle]?.[0]?.[0]; if (v) par.set(v, [...(par.get(v) ?? []), e.url]); }
  return [...par.entries()].sort((a, b) => b[1].length - a[1].length);
}

function rapport(releve, adresse) {
  const ok = releve.filter((e) => e.mesures);
  const l = ['# Relevé des écrans', '', `${releve.length} écrans, ${adresse}, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC. Mesures d'un script : des indices à vérifier à l'écran.`, ''];
  l.push('## Présentation : usage majoritaire et écarts', '');
  for (const [cle, titre] of [['principal', 'Bouton principal'], ['secondaire', 'Autres boutons (hauteur)'], ['champs', 'Champs (hauteur)'], ['titre_style', 'Titre de page'], ['entetes', 'Entêtes de tableau (hauteur)']]) {
    const g = ecarts(ok, cle);
    if (!g.length) continue;
    l.push(`### ${titre}`, '', `- Majorité : ${g[0][0]} (${g[0][1].length} écrans)`);
    for (const [v, urls] of g.slice(1, 9)) l.push(`- ${v} : ${urls.length} écran(s) : ${urls.slice(0, 8).join(', ')}${urls.length > 8 ? '…' : ''}`);
    l.push('');
  }
  l.push('## Vocabulaire des boutons', '', '| Action | Mots employés (écrans) |', '| --- | --- |');
  for (const [action, mots] of Object.entries(SYNONYMES)) {
    const n = mots.map((m) => [m, ok.filter((e) => e.mesures.libelles.some((x) => x === m || x.startsWith(`${m} `))).map((e) => e.url)]).filter(([, u]) => u.length);
    if (n.length > 1) l.push(`| ${action} | ${n.sort((a, b) => b[1].length - a[1].length).map(([m, u]) => `${m} (${u.length}${u.length <= 4 ? ` : ${u.join(', ')}` : ''})`).join(' ; ')} |`);
  }
  for (const [zone] of [...ZONES].sort((a, b) => a[0].localeCompare(b[0]))) {
    const z = releve.filter((e) => e.zone === zone);
    if (!z.length) continue;
    l.push('', `## ${zone}`, '', '| Écran | Titre (page ; onglet) | À regarder | Capture |', '| --- | --- | --- | --- |');
    for (const e of z) {
      const m = e.mesures; const a = [];
      if (!m) a.push(e.etat);
      else {
        if (e.arrivee !== e.url.split('?')[0]) a.push(`redirigé vers ${e.arrivee}`);
        if (m.vide) a.push('page vide');
        if (m.h1.length !== 1) a.push(`${m.h1.length} titre(s) h1`);
        if (m.listes_natives) a.push(`${m.listes_natives} liste(s) native(s)`);
        if (m.boutons_sans_nom) a.push(`${m.boutons_sans_nom} bouton(s) sans nom`);
        if (m.tableaux_vides) a.push(`${m.tableaux_vides} tableau(x) sans ligne`);
        if (m.debordement) a.push('défilement horizontal');
        for (const [cle, nom] of [['dates_iso', 'dates ISO'], ['nombres_point', 'point décimal'], ['nombres_colles', 'montant sans séparateur'], ['accords', 'accord'], ['codes', 'codes'], ['cles', 'clés de texte'], ['valeurs_brutes', 'valeurs brutes']]) if (m[cle].length) a.push(`${nom} : ${m[cle].join(', ')}`);
      }
      if (e.reponses.length) a.push(`réponses ${e.reponses.join(', ')}`);
      if (e.erreurs.length) a.push(`${e.erreurs.length} erreur(s) console : ${e.erreurs[0]}`);
      l.push(`| \`${e.url}\` | ${cellule(m ? `${m.h1[0] ?? '–'} ; ${m.titre_onglet}` : '–')} | ${cellule(a.join(' ; ') || '–')} | ${e.capture ?? ''} |`);
    }
  }
  return `${l.join('\n')}\n`;
}

/** Écran affiché puis chargé : plus de réponse de l'API depuis 700 ms (12 s au plus) ; `networkidle` n'arrive jamais, le flux /api/diffusion reste ouvert. */
async function calme(page) {
  await page.waitForFunction(() => document.querySelector('#pages')?.textContent.trim(), null, { timeout: 15000 }).catch(() => {});
  let derniere = Date.now();
  const debut = derniere;
  const noter = (r) => { if (r.url().includes('/api/')) derniere = Date.now(); };
  page.on('request', noter).on('response', noter);
  while (Date.now() - derniere < 700 && Date.now() - debut < 12000) await pause(100);
  page.off('request', noter).off('response', noter);
}

let navigateur;
try {
  const adresse = adresseLocale(positionnel);
  let page; let exiger;
  ({ navigateur, page, exiger } = await ouvrir(adresse, { viewport: { width: 1440, height: 900 }, locale: 'fr-FR' }));
  await exiger('POST', '/api/auth/test/connexion', { identifiant: 'test_touche_a_tout' }, 'Compte test_touche_a_tout (lancer d\'abord preparer.mjs)');
  mkdirSync(dossier, { recursive: true });
  const releve = [];
  const liste = ecrans();
  for (const [i, e] of liste.entries()) {
    const erreurs = []; const reponses = new Set(); let limite = false;
    const surConsole = (m) => { if (m.type() === 'error' && !/Failed to load resource|Content Security Policy/i.test(m.text())) erreurs.push(m.text().slice(0, 160)); };
    const surErreur = (x) => erreurs.push(x.message.slice(0, 160));
    const surReponse = (r) => { if (r.status() === 429) limite = true; else if (r.status() >= 400) reponses.add(`${r.status()} ${new URL(r.url()).pathname}`); };
    page.on('console', surConsole).on('pageerror', surErreur).on('response', surReponse);
    const ligne = { ...e };
    try {
      for (let essai = 0; essai < 4; essai++) {
        limite = false; erreurs.length = 0; reponses.clear();
        await page.goto(adresse + e.url);
        await calme(page);
        if (!limite) break;
        await pause(5000); // limite de débit de l'API : écran rejoué
      }
      ligne.arrivee = new URL(page.url()).pathname;
      ligne.mesures = await page.evaluate(mesurer);
      ligne.capture = `${e.zone}-${e.url.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'accueil'}.jpg`;
      await page.screenshot({ path: join(dossier, ligne.capture), type: 'jpeg', quality: 60 });
    } catch (x) { ligne.etat = `échec : ${x.message.split('\n')[0].slice(0, 140)}`; }
    page.off('console', surConsole).off('pageerror', surErreur).off('response', surReponse);
    releve.push({ ...ligne, erreurs, reponses: [...reponses] });
    if ((i + 1) % 20 === 0) console.log(`${i + 1} / ${liste.length}`);
  }
  writeFileSync(join(dossier, 'releve.json'), JSON.stringify(releve, null, 1));
  writeFileSync(join(dossier, 'releve.md'), rapport(releve, adresse));
  console.log(`${releve.length} écrans, ${releve.filter((e) => !e.mesures).length} en échec : ${join(dossier, 'releve.md')}`);
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await navigateur?.close();
}
