// Recherche, tri et compteur d'un tableau maison (campagne T1223d, Q2) : agit sur le <table> déjà rendu, sans toucher à
// ses données ni à ses champs de saisie. Les listes paramétrables (module Liste) gardent leurs propres outils.
import { texte, texteHtml, iconeHtml, pluriel } from '../dictionnaire/index.js';
import { echapper, lireNombre } from './format.js';

/** Texte comparable : sans accent ni casse, espaces réduits. */
export const cleRecherche = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Vrai si le texte contient tous les mots cherchés, dans n'importe quel ordre. */
export function correspond(contenu, recherche) {
  const cible = cleRecherche(contenu);
  return cleRecherche(recherche).split(' ').every((mot) => cible.includes(mot));
}

/** Valeur triable d'une cellule affichée : date (JJ/MM/AAAA, heure facultative), nombre (12 %), sinon texte ; null si vide. */
export function valeurTri(affiche) {
  const t = String(affiche ?? '').trim();
  if (!t) return null;
  const d = /^(\d{2})\/(\d{2})\/(\d{4})(?:\D+(\d{2}):(\d{2}))?/.exec(t);
  if (d) return { genre: 1, valeur: `${d[3]}${d[2]}${d[1]}${d[4] ?? '00'}${d[5] ?? '00'}` };
  const n = lireNombre(t.replace(/%$/, ''));
  // Rang d'affichage seulement : aucun montant n'est calculé ici.
  if (typeof n === 'string') return { genre: 0, valeur: parseFloat(n) };
  return { genre: 2, valeur: cleRecherche(t) };
}

/** Ordre de deux valeurs triables ; les vides restent en fin de liste dans les deux sens. */
export function comparerTri(a, b, sens = 'asc') {
  if (a === null || b === null) return Number(a === null) - Number(b === null);
  const s = sens === 'desc' ? -1 : 1;
  if (a.genre !== b.genre) return s * (a.genre - b.genre);
  if (a.genre === 2) return s * a.valeur.localeCompare(b.valeur, 'fr', { numeric: true });
  return s * (a.valeur < b.valeur ? -1 : Number(a.valeur > b.valeur));
}

/** Tri suivant d'une colonne : croissant, décroissant, puis ordre d'origine. */
export function triSuivant(tri, colonne) {
  if (tri?.colonne !== colonne) return { colonne, sens: 'asc' };
  return tri.sens === 'asc' ? { colonne, sens: 'desc' } : null;
}

/** Bouton de tri d'un en-tête (contenu du <th>) ; `sens` : tri en cours sur la colonne, null sinon. */
export const boutonTriHtml = (libelle, colonne, sens) => `<button type="button" class="tri-colonne" data-tri-colonne="${colonne}" title="${texteHtml('socle.tableau.trier')}">${echapper(libelle)}${
  sens ? ` ${iconeHtml(sens === 'asc' ? 'socle_tri_asc' : 'socle_tri_desc')}` : ''}</button>`;

/** Compteur : « 12 lignes », ou « 3 sur 12 lignes » quand une recherche en masque. */
export const texteCompteur = (visibles, total) => (visibles === total
  ? pluriel('socle.tableau.lignes', total, { nombre: total })
  : pluriel('socle.tableau.lignes_filtrees', total, { visibles, nombre: total }));

/**
 * Pose au-dessus du tableau la recherche et le compteur, et rend triables ses en-têtes nommés.
 * options : { etat (objet gardé par la page pour retrouver recherche et tri après un nouveau rendu), surFiltre() }.
 * Une cellule peut imposer sa valeur de tri par `data-tri-valeur` ; un en-tête s'exclut par `data-sans-tri`.
 * Le pied (totaux de toutes les lignes) est masqué pendant une recherche : il ne correspondrait plus aux lignes montrées.
 */
export function outillerTableau(table, { etat = {}, surFiltre = () => {} } = {}) {
  const corps = table?.tBodies[0];
  if (!corps) return;
  const origine = [...corps.rows];
  const barre = document.createElement('p');
  barre.className = 'outils-tableau';
  barre.innerHTML = `<input type="search" placeholder="${texteHtml('commun.rechercher')}" aria-label="${texteHtml('socle.tableau.rechercher')}"> <span class="aide" role="status"></span>`;
  table.before(barre);
  const champ = barre.querySelector('input');
  champ.value = etat.recherche ?? '';

  const filtrer = () => {
    etat.recherche = champ.value;
    for (const tr of origine) tr.hidden = !correspond(tr.textContent, champ.value);
    const visibles = origine.filter((tr) => !tr.hidden).length;
    if (table.tFoot) table.tFoot.hidden = visibles !== origine.length;
    barre.querySelector('[role="status"]').textContent = texteCompteur(visibles, origine.length);
    surFiltre();
  };

  const entetes = [...table.tHead.rows[0].cells].map((th, i) => ({ th, i, libelle: th.textContent.trim() })).filter(({ th, libelle }) => libelle && !('sansTri' in th.dataset));
  const trier = () => {
    for (const { th, i, libelle } of entetes) {
      const sens = etat.tri?.colonne === i ? etat.tri.sens : null;
      if (sens) th.setAttribute('aria-sort', sens === 'asc' ? 'ascending' : 'descending'); else th.removeAttribute('aria-sort');
      th.innerHTML = boutonTriHtml(libelle, i, sens);
    }
    const { tri } = etat;
    const valeur = (tr) => { const c = tr.cells[tri.colonne]; return valeurTri(c?.dataset.triValeur ?? c?.textContent); };
    const ordre = tri ? origine.map((tr) => ({ tr, v: valeur(tr) })).sort((a, b) => comparerTri(a.v, b.v, tri.sens)).map((x) => x.tr) : origine;
    corps.append(...ordre);
  };
  table.tHead.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tri-colonne]');
    if (!b) return;
    const colonne = Number(b.dataset.triColonne);
    etat.tri = triSuivant(etat.tri, colonne);
    trier();
    table.tHead.querySelector(`[data-tri-colonne="${colonne}"]`)?.focus();
  });
  champ.addEventListener('input', filtrer);
  trier();
  filtrer();
}
