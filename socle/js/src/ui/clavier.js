import { texte, iconeHtml } from '../dictionnaire/index.js';
import { echapper } from './format.js';
import { declarerRaccourcis, actionDe } from './raccourcis.js';

// Composants clavier communs (WCAG 2.1.1, 4.1.2) : onglets, arbres et lignes cliquables utilisables sans souris, avec
// les rôles ARIA attendus. Touches personnalisables (groupes « onglets », « arbre », « ligne ») ; jamais de test de
// touche en dur dans les écrans.

declarerRaccourcis('onglets', {
  libelle: texte('socle.clavier.onglets.groupe'),
  actions: {
    precedent: { libelle: texte('socle.clavier.onglets.precedent'), defaut: 'ArrowLeft' },
    suivant: { libelle: texte('socle.clavier.onglets.suivant'), defaut: 'ArrowRight' },
    premier: { libelle: texte('socle.clavier.onglets.premier'), defaut: 'Home' },
    dernier: { libelle: texte('socle.clavier.onglets.dernier'), defaut: 'End' },
  },
});
declarerRaccourcis('arbre', {
  libelle: texte('socle.clavier.arbre.groupe'),
  actions: {
    precedent: { libelle: texte('socle.clavier.arbre.precedent'), defaut: 'ArrowUp' },
    suivant: { libelle: texte('socle.clavier.arbre.suivant'), defaut: 'ArrowDown' },
    deplier: { libelle: texte('socle.clavier.arbre.deplier'), defaut: 'ArrowRight' },
    replier: { libelle: texte('socle.clavier.arbre.replier'), defaut: 'ArrowLeft' },
    premier: { libelle: texte('socle.clavier.arbre.premier'), defaut: 'Home' },
    dernier: { libelle: texte('socle.clavier.arbre.dernier'), defaut: 'End' },
    activer: { libelle: texte('socle.clavier.arbre.activer'), defaut: ['Enter', 'Space'] },
  },
});
declarerRaccourcis('ligne', {
  libelle: texte('socle.clavier.ligne.groupe'),
  actions: { ouvrir: { libelle: texte('socle.clavier.ligne.ouvrir'), defaut: ['Enter', 'Space'] } },
});

let compteur = 0;
const identifiant = (el, prefixe) => { if (!el.id) el.id = `${prefixe}-${++compteur}`; return el.id; };
const visible = (el) => el.getClientRects().length > 0;

/**
 * Bouton à icône seule, prêt pour innerHTML : l'icône est décorative, le bouton est nommé par `libelle` (aria-label et
 * infobulle). `attributs` : texte d'attributs supplémentaires déjà échappé (« data-action="x" »).
 */
export function boutonIcone(nom, libelle, attributs = '', classe = '') {
  const l = echapper(libelle ?? '');
  return `<button type="button" class="bouton-icone${classe ? ` ${classe}` : ''}" aria-label="${l}" title="${l}"${attributs ? ` ${attributs}` : ''}>${iconeHtml(nom)}</button>`;
}

/**
 * Ligne d'onglets : rôles tablist / tab, `aria-selected` et tabindex itinérant (un seul arrêt de Tab, sur l'onglet
 * actif), ← / → / Début / Fin (groupe « onglets ») : l'onglet atteint est activé par un clic. L'état suit la classe
 * de l'onglet actif (`actif` par défaut) et les onglets ajoutés ou retirés. `panneau` : élément (ou fonction qui le
 * rend) du contenu affiché, en tabpanel nommé par l'onglet actif. Rend une fonction d'arrêt.
 */
export function activerOnglets(nav, { selecteur = 'button', classeActive = 'actif', panneau = null } = {}) {
  const onglets = () => [...nav.querySelectorAll(selecteur)].filter((b) => !b.hidden);
  const maj = () => {
    nav.setAttribute('role', 'tablist');
    const bs = onglets();
    const actif = bs.find((b) => b.classList.contains(classeActive) || b.getAttribute('aria-current') === 'page') ?? null;
    const p = typeof panneau === 'function' ? panneau() : panneau;
    for (const b of bs) {
      if (b.getAttribute('role') !== 'tab') b.setAttribute('role', 'tab');
      const choisi = b === actif;
      if (b.getAttribute('aria-selected') !== String(choisi)) b.setAttribute('aria-selected', String(choisi));
      const t = choisi || (!actif && b === bs[0]) ? 0 : -1;
      if (b.tabIndex !== t) b.tabIndex = t;
      if (p) b.setAttribute('aria-controls', identifiant(p, 'panneau'));
    }
    if (p && actif) {
      p.setAttribute('role', 'tabpanel');
      p.setAttribute('aria-labelledby', identifiant(actif, 'onglet'));
    }
  };
  const clavier = (e) => {
    const action = actionDe(e, 'onglets');
    if (!action) return;
    const bs = onglets().filter((b) => !b.disabled);
    const i = bs.indexOf(document.activeElement);
    if (i < 0) return;
    const cible = { precedent: bs[(i - 1 + bs.length) % bs.length], suivant: bs[(i + 1) % bs.length], premier: bs[0], dernier: bs.at(-1) }[action];
    e.preventDefault();
    const cle = cible.dataset && Object.entries(cible.dataset).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`)}="${CSS.escape(v)}"]`).join('');
    cible.focus();
    cible.click();
    // Onglets reconstruits par le clic : focus rendu à l'onglet de mêmes attributs data-.
    if (!cible.isConnected && cle) nav.ownerDocument.querySelector(`${cle}`)?.focus();
  };
  maj();
  nav.addEventListener('keydown', clavier);
  const obs = new MutationObserver(maj);
  obs.observe(nav, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-current'] });
  return () => { obs.disconnect(); nav.removeEventListener('keydown', clavier); };
}

/**
 * Arbre au clavier : éléments `[role=treeitem]` (sous-arbres en `[role=group]`, ou à plat avec `aria-level`, état
 * `aria-expanded`), tabindex
 * itinérant, ↑ / ↓ (éléments visibles), → (déplier ou premier enfant), ← (replier ou parent), Début / Fin, Entrée ou
 * Espace (activer). `basculer(item, ouvrir)` déplie ou replie (sinon : clic sur `[data-basculer]` de l'élément) ;
 * `activer(item)` l'ouvre (sinon : clic sur l'élément). `cle(item)` : identifiant stable, pour rendre le focus à
 * l'élément après une reconstruction de l'arbre. Rend une fonction d'arrêt.
 */
export function activerArbre(racine, { basculer, activer, cle } = {}) {
  racine.setAttribute('role', racine.getAttribute('role') ?? 'tree');
  let derniere = null;
  const items = () => [...racine.querySelectorAll('[role=treeitem]')].filter(visible);
  const courant = () => racine.querySelector('[role=treeitem][tabindex="0"]');
  const niveau = (x) => Number(x.getAttribute('aria-level')) || 0;
  // Parent : élément englobant (arbre imbriqué), sinon élément précédent de niveau inférieur (arbre à plat, aria-level).
  const parent = (it) => {
    const p = it.parentElement?.closest('[role=treeitem]');
    if (p && racine.contains(p)) return p;
    const n = niveau(it);
    if (!n) return null;
    const vs = items();
    for (let i = vs.indexOf(it) - 1; i >= 0; i--) if (niveau(vs[i]) < n) return vs[i];
    return null;
  };
  const focaliser = (it) => {
    if (!it) return;
    for (const x of racine.querySelectorAll('[role=treeitem][tabindex="0"]')) if (x !== it) x.tabIndex = -1;
    it.tabIndex = 0;
    it.focus();
    if (cle) derniere = cle(it);
  };
  const maj = () => {
    const tous = [...racine.querySelectorAll('[role=treeitem]')];
    for (const it of tous) if (!it.hasAttribute('tabindex')) it.tabIndex = -1;
    if (!courant() && tous.length) (tous.find((x) => x.getAttribute('aria-selected') === 'true') ?? tous[0]).tabIndex = 0;
    // Arbre reconstruit pendant que le focus y était : focus rendu au même élément.
    const actif = document.activeElement;
    if (derniere != null && (!actif || actif === document.body)) {
      const it = tous.find((x) => cle(x) === derniere);
      if (it) focaliser(it);
    }
  };
  const ouvrirFermer = (it, ouvrir) => {
    if (basculer) basculer(it, ouvrir);
    else it.querySelector('[data-basculer]')?.click();
  };
  const clavier = (e) => {
    const it = e.target.closest?.('[role=treeitem]');
    if (!it || !racine.contains(it)) return;
    // Seul l'élément lui-même : un champ ou un bouton intérieur garde ses touches.
    if (e.target !== it) return;
    const action = actionDe(e, 'arbre');
    if (!action) return;
    const vs = items();
    const i = vs.indexOf(it);
    const etat = it.getAttribute('aria-expanded');
    e.preventDefault();
    if (action === 'precedent') focaliser(vs[i - 1]);
    else if (action === 'suivant') focaliser(vs[i + 1]);
    else if (action === 'premier') focaliser(vs[0]);
    else if (action === 'dernier') focaliser(vs.at(-1));
    else if (action === 'deplier') {
      if (etat === 'false') ouvrirFermer(it, true);
      else if (etat === 'true') focaliser(items().find((x) => parent(x) === it));
    } else if (action === 'replier') {
      if (etat === 'true') ouvrirFermer(it, false);
      else focaliser(parent(it));
    } else if (action === 'activer') {
      if (activer) activer(it); else it.click();
    }
  };
  const suivreFocus = (e) => {
    const it = e.target.closest?.('[role=treeitem]');
    if (it && racine.contains(it) && it.tabIndex !== 0) focaliser(it);
    else if (it && cle) derniere = cle(it);
  };
  maj();
  racine.addEventListener('keydown', clavier);
  racine.addEventListener('focusin', suivreFocus);
  const obs = new MutationObserver(maj);
  obs.observe(racine, { childList: true, subtree: true });
  return () => { obs.disconnect(); racine.removeEventListener('keydown', clavier); racine.removeEventListener('focusin', suivreFocus); };
}

/**
 * Lignes de tableau qui s'ouvrent au clic (`selecteur`, `tr.cliquable` par défaut), présentes et à venir sous `racine` :
 * atteignables au Tab et ouvertes par Entrée ou Espace (groupe « ligne »), comme au clic. Un seul appel par
 * l'application. La ligne ouverte porte `aria-current` quand l'écran lui pose la classe `courante`, `active`, `selection` ou `selectionnee`.
 */
export function activerLignesCliquables(racine = document.body, selecteur = 'tr.cliquable') {
  const preparer = (tr) => {
    if (!tr.hasAttribute('tabindex')) tr.tabIndex = 0;
    const courante = tr.classList.contains('courante') || tr.classList.contains('active') || tr.classList.contains('selectionnee') || tr.classList.contains('selection');
    if (courante) tr.setAttribute('aria-current', 'true'); else tr.removeAttribute('aria-current');
  };
  const traiter = (n) => {
    if (n.nodeType !== 1) return;
    if (n.matches(selecteur)) preparer(n);
    n.querySelectorAll(selecteur).forEach(preparer);
  };
  traiter(racine);
  racine.addEventListener('keydown', (e) => {
    const tr = e.target;
    if (!(tr instanceof Element) || !tr.matches(selecteur)) return;
    if (actionDe(e, 'ligne') !== 'ouvrir') return;
    e.preventDefault();
    (tr.cells?.[0] ?? tr).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === 'attributes') { if (m.target.matches?.(selecteur)) preparer(m.target); continue; }
      m.addedNodes.forEach(traiter);
    }
  }).observe(racine, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
}

/** Champs dont la valeur n'est écrite qu'à la fin de la saisie (`change`, sortie du champ). */
const CHAMPS_SAISIE = 'input, textarea, select, [contenteditable]';

/**
 * Termine la saisie du champ actif avant une action lancée au clavier (Ctrl+S…), comme le fait un clic sur le bouton
 * (T1223d, U-1) : la sortie du champ émet `change` puis `blur` (cellule de grille validée). Le curseur revient dans le
 * champ s'il est toujours affiché, sinon sur son conteneur focalisable (grille, la cellule étant redessinée).
 */
export function terminerSaisie(doc = document) {
  const champ = doc.activeElement;
  if (!champ?.matches?.(CHAMPS_SAISIE)) return;
  const hotes = [];
  for (let h = champ.parentElement?.closest('[tabindex]'); h; h = h.parentElement?.closest('[tabindex]')) hotes.push(h);
  champ.blur();
  const cible = [champ, ...hotes].find((x) => x.isConnected);
  if (cible && doc.activeElement !== cible) cible.focus({ preventScroll: true });
}
