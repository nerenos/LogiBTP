// Éléments flottants (messages, infobulles, menu contextuel, aide-mémoire) au-dessus des fenêtres modales.
//
// Une fenêtre ouverte par showModal() passe dans la couche supérieure du navigateur : aucun z-index ne la dépasse, et
// tout ce qui est hors d'elle devient inerte (ni clic, ni focus, ni lecteur d'écran). Un élément flottant est donc
// rattaché à la fenêtre modale du dessus (sinon à <body>) et affiché en popover « manual » : ouvert après elle, il
// passe au-dessus d'elle dans la couche supérieure, et reste utilisable puisqu'il est dans son sous-arbre.
// Le placement (left / top, ou bord de la fenêtre) reste celui de chaque élément ; socle.css annule le centrage par
// défaut des popovers (`inset`, `margin`).

/** Fenêtre ouverte en modale (`:modal`), sans dépendre de la prise en charge du sélecteur. */
function estModale(d) {
  try { return d.matches(':modal'); } catch { return d.open && !d.classList.contains('notification'); }
}

/** Hôte d'un élément flottant : la dernière fenêtre modale ouverte du document, sinon <body>. */
export function hoteFlottant(doc = globalThis.document) {
  const modales = typeof doc?.querySelectorAll === 'function' ? [...doc.querySelectorAll('dialog[open]')].filter(estModale) : [];
  return modales.at(-1) ?? doc?.body;
}

/** Popover ouvert (sans dépendre de la prise en charge de `:popover-open`). */
function ouvert(el) {
  try { return el.matches(':popover-open'); } catch { return false; }
}

/**
 * Affiche `el` au-dessus de tout : rattaché à l'hôte flottant puis ouvert en popover (rouvert s'il l'était déjà, pour
 * repasser au-dessus d'une fenêtre ouverte depuis). Sans l'API Popover, l'élément est seulement rattaché.
 */
export function afficherAuDessus(el) {
  const hote = hoteFlottant(el.ownerDocument ?? globalThis.document);
  const popover = typeof el.showPopover === 'function';
  if (popover && el.getAttribute('popover') !== 'manual') el.setAttribute('popover', 'manual');
  if (popover && ouvert(el)) el.hidePopover();
  if (hote && el.parentElement !== hote) hote.append(el);
  if (popover) el.showPopover();
  return el;
}

/** Retire l'élément de la couche supérieure (il reste dans le document). */
export function masquerDessus(el) {
  if (typeof el.hidePopover === 'function' && ouvert(el)) el.hidePopover();
}

const suivis = new Set();
let observateur = null;

/**
 * Garde `el` au-dessus des fenêtres qui s'ouvrent ou se ferment ensuite (fenêtres ajoutées à <body> ou retirées) :
 * tant que `actif()` est vrai, l'élément suit la fenêtre modale du dessus ; une fenêtre fermée et retirée ne l'emporte
 * pas avec elle. Rend la fonction qui arrête le suivi.
 */
export function suivreCouche(el, actif = () => true) {
  const doc = el.ownerDocument ?? globalThis.document;
  const entree = { el, actif };
  suivis.add(entree);
  if (!observateur && typeof MutationObserver === 'function' && doc?.body) {
    observateur = new MutationObserver(() => {
      for (const s of suivis) {
        if (!s.actif()) continue;
        const hote = hoteFlottant(s.el.ownerDocument ?? doc);
        if (s.el.parentElement !== hote || !s.el.isConnected) afficherAuDessus(s.el);
      }
    });
    observateur.observe(doc.body, { childList: true });
  }
  return () => suivis.delete(entree);
}
