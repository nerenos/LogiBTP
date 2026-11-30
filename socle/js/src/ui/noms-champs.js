// Noms accessibles des champs de tableau (WCAG 1.3.1, 4.1.2) : l'en-tête <th> d'une colonne ne nomme pas le champ
// placé dans ses cellules ; un lecteur d'écran annoncerait « modifier, texte » pour chaque cellule.

const SELECTEUR = 'td input:not([type=hidden]), td textarea';

/** Texte affiché d'un élément (espaces réduits), ou son `aria-label` / `title` à défaut. */
function texteDe(el) {
  if (!el) return '';
  const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  return t || el.getAttribute?.('aria-label') || el.getAttribute?.('title') || '';
}

/** Nom composé d'un champ de tableau : « en-tête · ligne » (l'un ou l'autre seul s'il manque), vide si aucun. */
export function nomChampTableau(entete, ligne) {
  const e = (entete ?? '').trim();
  const l = (ligne ?? '').trim();
  if (e && l && e !== l) return `${e} · ${l}`;
  return e || l;
}

/** Vrai si le champ a déjà un nom (aria-label, aria-labelledby, <label>, title). */
function aUnNom(champ) {
  return champ.hasAttribute('aria-label') || champ.hasAttribute('aria-labelledby') || champ.labels?.length > 0
    || (champ.title ?? '').trim() !== '';
}

/** Cellule d'en-tête de la colonne de `td` (colspan pris en compte), dans le <thead> ou la première ligne de <th>. */
function enteteDe(td) {
  const table = td.closest('table');
  const tr = td.parentElement;
  if (!table || !tr) return null;
  let position = 0;
  for (const c of tr.cells) { if (c === td) break; position += c.colSpan || 1; }
  const lignes = table.tHead ? [...table.tHead.rows] : [...table.rows].filter((r) => r.cells.length && [...r.cells].every((c) => c.tagName === 'TH'));
  for (const r of lignes.reverse()) {
    let p = 0;
    for (const c of r.cells) {
      if (position >= p && position < p + (c.colSpan || 1)) return c.tagName === 'TH' ? c : null;
      p += c.colSpan || 1;
    }
  }
  return null;
}

/** Libellé de la ligne : texte de la première cellule sans champ (ou valeur de son premier champ texte). */
function ligneDe(td) {
  const tr = td.parentElement;
  for (const c of tr?.cells ?? []) {
    if (c === td) continue;
    if (c.tagName === 'TH') return texteDe(c);
    const champ = c.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=radio]), textarea');
    if (champ) return (champ.value ?? '').trim();
    const t = texteDe(c);
    if (t) return t;
  }
  return '';
}

/** Nomme un champ de tableau sans nom par l'en-tête de sa colonne et le libellé de sa ligne. */
export function nommerChamp(champ) {
  if (!champ.isConnected || aUnNom(champ)) return;
  const td = champ.closest('td');
  if (!td) return;
  const nom = nomChampTableau(texteDe(enteteDe(td)), ligneDe(td));
  if (nom) champ.setAttribute('aria-label', nom);
}

/**
 * Nomme les champs (input, textarea, combos) des cellules de tableau présents et à venir sous `racine`, quand ils n'ont
 * aucun nom : un seul appel par l'application (comme `activerCombos`). Le nom est posé une fois, à l'insertion du champ.
 */
export function activerNomsChamps(racine = document.body) {
  const traiter = (n) => {
    if (n.nodeType !== 1) return;
    if (n.matches(SELECTEUR)) nommerChamp(n);
    n.querySelectorAll(SELECTEUR).forEach(nommerChamp);
  };
  traiter(racine);
  let enAttente = [];
  const vider = () => { const ns = enAttente; enAttente = []; ns.forEach(traiter); };
  new MutationObserver((mutations) => {
    const vide = enAttente.length === 0;
    for (const m of mutations) enAttente.push(...m.addedNodes);
    // Après le rendu en cours (en-têtes et premières cellules posés), en une fois.
    if (vide && enAttente.length) queueMicrotask(vider);
  }).observe(racine, { childList: true, subtree: true });
}
