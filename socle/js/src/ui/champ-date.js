import { ajouterJours, ajouterMois, ajouterMinutes, aujourdhui, completerDate, completerDateHeure, texteDate, texteDateHeure } from '../calcul/dates.js';
import { texte } from '../dictionnaire/index.js';
import { notifier } from './notification.js';

// Champs de date à saisie abrégée (décision du 31/10/2026, I3 de l'analyse d'ergonomie) : un `<input type="date">` du
// navigateur n'accepte pas une saisie partielle. activerDates() remplace d'office chaque champ de date de la page (même
// principe qu'activerCombos) par un champ texte « JJ/MM/AAAA » qui garde l'interface de l'input natif :
//   - `value` se lit et s'écrit en « AAAA-MM-JJ » (les pages ne changent pas) ; '' tant que la saisie n'est pas une date ;
//   - à la sortie du champ (et à Entrée), la saisie est complétée par completerDate (« 15 » → 15 du mois en cours…),
//     puis `input` est émis avant le `change` du navigateur (pas d'`input` pendant la frappe, comme le champ natif) ; une saisie impossible reste
//     affichée, marquée invalide avec un message, et n'est jamais annoncée aux pages : elles gardent leur date (B1227B-M7) ;
//   - icône du calendrier dans le champ (clic, F4 ou Alt+↓) : calendrier du navigateur ; min / max repris ;
//   - ↑ / ↓ : jour, mois ou année sous le curseur + ou − 1, `input` à chaque pas, `change` à la sortie ou à Entrée.
// Un champ marqué `data-natif` reste un champ de date du navigateur.
// Date et heure (`<input type="datetime-local">`, règle des dates étendue à l'heure) : même principe, texte
// « JJ/MM/AAAA HH:MM », `value` en « AAAA-MM-JJTHH:MM » ; heure saisie en dernier (« 15/05 8h30 », « t 14h ») ou
// minuit (`data-heure-defaut` sinon) ; ↑ / ↓ aussi sur l'heure et les minutes ; calendrier date et heure du navigateur.

// Accès à la valeur affichée (texte brut) sous la propriété `value` redéfinie ; lu à la demande (tests sans DOM).
let descripteur = null;
const natif = () => (descripteur ??= Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value'));
const brut = {
  lire: (el) => natif().get.call(el),
  ecrire: (el, v) => natif().set.call(el, v),
};
const SELECTEUR = 'input:is([type="date"], [type="datetime-local"]):not([data-natif])';

// Échéance ou rappel (`data-avenir`) : une date saisie sans année est la prochaine à venir, jamais une date passée (B1227A-M8).
const avenir = (el) => el?.dataset.avenir !== undefined;

// Règles d'un champ selon son type d'origine : lecture de la saisie, texte affiché, forme complète.
const MODES = {
  date: { lire: (t, el) => completerDate(t, aujourdhui(), avenir(el)), texte: texteDate, complet: /^\d{2}\/\d{2}\/\d{4}$/, place: 'jj/mm/aaaa', aide: 'socle.date.aide' },
  'datetime-local': {
    lire: (t, el) => completerDateHeure(t, aujourdhui(), el?.dataset.heureDefaut || '00:00', avenir(el)), texte: texteDateHeure,
    complet: /^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/, place: 'jj/mm/aaaa hh:mm', aide: 'socle.date.aide_heure',
  },
};

/** Transforme un `<input type="date">` en champ de date à saisie abrégée (sans effet s'il l'est déjà). */
export function champDate(el) {
  if (el.dataset.champDate) return el;
  const type = el.type === 'datetime-local' ? 'datetime-local' : 'date';
  const mode = MODES[type];
  const initial = brut.lire(el);
  // Valeur annoncée aux pages : un `input` n'est émis que si elle a changé.
  let annoncee = '';
  el.dataset.champDate = type === 'date' ? '1' : type;
  el.type = 'text';
  el.autocomplete = 'off';
  el.classList.add('champ-date');
  if (type !== 'date') el.classList.add('champ-date-heure');
  if (!el.placeholder) el.placeholder = mode.place;
  if (!el.title) el.title = texte(avenir(el) ? `${mode.aide}_avenir` : mode.aide);

  Object.defineProperty(el, 'value', {
    configurable: true,
    get() {
      // Seule une date complète « JJ/MM/AAAA » (ou un champ vide) a une valeur : une saisie en cours n'en a pas.
      const t = brut.lire(el).trim();
      return t === '' || mode.complet.test(t) ? (lireTexte(t, mode, el) ?? '') : '';
    },
    set(v) {
      const t = mode.texte(v);
      brut.ecrire(el, t);
      annoncee = t ? (lireTexte(t, mode, el) ?? '') : '';
      el.classList.remove('invalide');
      el.removeAttribute('aria-invalid');
    },
  });
  Object.defineProperty(el, 'valueAsDate', {
    configurable: true,
    get() { return el.value ? new Date(type === 'date' ? `${el.value}T00:00:00` : `${el.value}:00`) : null; },
  });
  el.value = initial;

  const completer = () => {
    const saisie = brut.lire(el);
    const iso = mode.lire(saisie, el);
    if (iso === null) {
      el.classList.add('invalide');
      el.setAttribute('aria-invalid', 'true');
      return false;
    }
    const affiche = mode.texte(iso);
    el.classList.remove('invalide');
    el.removeAttribute('aria-invalid');
    if (affiche !== saisie) brut.ecrire(el, affiche);
    return true;
  };
  const signaler = () => {
    if (el.value === annoncee) return false;
    annoncee = el.value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  };
  // Frappe en cours : pas d'`input` vers les pages (le champ natif n'en émet qu'une date complète) ; l'`input` est émis
  // une fois la saisie complétée (sortie du champ, Entrée, calendrier).
  el.addEventListener('input', (e) => { if (e.isTrusted) e.stopImmediatePropagation(); }, { capture: true });
  // Date changée par ↑ / ↓ : le navigateur n'émet pas de `change` pour une valeur écrite par programme, il est émis à
  // la sortie du champ ou à Entrée (pas à chaque pas : une page qui recharge ou reconstruit au `change` ferait perdre
  // le focus). Remis à faux par tout `change`, celui du navigateur compris.
  let aConfirmer = false;
  const confirmer = () => setTimeout(() => {
    if (aConfirmer) el.dispatchEvent(new Event('change', { bubbles: true }));
  }, 0);
  // Capture : la saisie est complétée avant les écouteurs `change` des pages.
  el.addEventListener('change', (e) => {
    aConfirmer = false;
    if (completer()) { signaler(); return; }
    // Saisie impossible : ni `input` ni `change` vers la page, qui effacerait sa date et redessinerait le champ.
    e.stopImmediatePropagation();
    signalerInvalide(el);
  }, { capture: true });
  el.addEventListener('blur', confirmer);
  el.addEventListener('keydown', (e) => {
    // Entrée : le navigateur émet ensuite `change` (champ texte), la saisie est complétée avant.
    if (e.key === 'Enter') { if (completer()) { signaler(); confirmer(); } return; }
    if (e.key === 'F4' || (e.altKey && e.key === 'ArrowDown')) { e.preventDefault(); ouvrirCalendrier(el, signaler, type); return; }
    if (!e.altKey && !e.ctrlKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      if (decalerDate(el, e.key === 'ArrowUp' ? 1 : -1, mode)) { signaler(); aConfirmer = true; }
    }
  }, { capture: true });

  // Icône de calendrier dessinée dans le champ (comme la flèche des combos) : un clic sur elle ouvre le calendrier.
  el.addEventListener('click', (e) => {
    if (e.offsetX >= el.clientWidth - 22) ouvrirCalendrier(el, signaler, type);
  });
  return el;
}

/** Message d'une date impossible (« 31/02 ») : la saisie reste affichée en rouge, à corriger. */
function signalerInvalide(el) {
  notifier({ niveau: 'avertissement', message: texte('socle.date.invalide', { saisie: brut.lire(el).trim() }) });
}

const BOUTONS_ENVOI = 'button.principal, button[type="submit"], [data-enregistrer], [data-action="enregistrer"]';

/**
 * Bouton d'enregistrement ou d'action principale : sans effet tant qu'une date impossible est affichée dans la même
 * fenêtre (sinon dans la page), la page la lirait comme une date vide. Rend le champ en cause (null : rien à corriger).
 */
export function dateInvalide(bouton, racine = document) {
  const portee = bouton.closest('dialog, form') ?? racine;
  return [...portee.querySelectorAll('[data-champ-date][aria-invalid="true"]')].find((x) => !x.disabled && x.getClientRects().length) ?? null;
}

/** Texte d'un champ (« JJ/MM/AAAA », « JJ/MM/AAAA HH:MM ») → valeur ISO, null s'il ne désigne aucune date. */
function lireTexte(saisie, mode = MODES.date, el = null) {
  const t = String(saisie ?? '').trim();
  if (t === '') return '';
  return mode.lire(t, el);
}

// Parties du texte « JJ/MM/AAAA » (positions du curseur) et leur décalage d'un pas.
const PARTIES = [
  { debut: 0, fin: 2, decaler: (iso, n) => ajouterJours(iso, n) },
  { debut: 3, fin: 5, decaler: (iso, n) => ajouterMois(iso, n) },
  { debut: 6, fin: 10, decaler: (iso, n) => ajouterMois(iso, 12 * n) },
];
// Date et heure : jour, mois, année (date gardée avec son heure), puis heures et minutes.
const avecHeure = (f) => (iso, n) => `${f(iso.slice(0, 10), n)}${iso.slice(10)}`;
const PARTIES_HEURE = [
  ...PARTIES.map((p) => ({ ...p, decaler: avecHeure(p.decaler) })),
  { debut: 11, fin: 13, decaler: (iso, n) => ajouterMinutes(iso, 60 * n) },
  { debut: 14, fin: 16, decaler: (iso, n) => ajouterMinutes(iso, n) },
];

/**
 * ↑ / ↓ : jour, mois ou année sous le curseur + ou − 1 (le jour passe au mois voisin, le 31 ramené à la fin du mois) ;
 * curseur laissé à sa place ; saisie complétée d'abord, champ vide → aujourd'hui, saisie impossible ou sortie de
 * min / max : sans effet.
 */
function decalerDate(el, sens, mode = MODES.date) {
  if (el.readOnly || el.disabled) return false;
  const saisie = mode.lire(brut.lire(el), el);
  if (saisie === null) return false;
  const position = el.selectionStart ?? 0;
  const parties = mode === MODES.date ? PARTIES : PARTIES_HEURE;
  const partie = parties.find((p) => position <= p.fin) ?? parties.at(-1);
  const iso = saisie === '' ? mode.lire('t', el) : partie.decaler(saisie, sens);
  if ((el.min && iso < el.min) || (el.max && iso > el.max)) return false;
  brut.ecrire(el, mode.texte(iso));
  el.classList.remove('invalide');
  el.removeAttribute('aria-invalid');
  el.setSelectionRange(position, position);
  return true;
}

/** Calendrier du navigateur (champ de date caché, showPicker) ; le choix est écrit dans le champ. */
function ouvrirCalendrier(el, signaler, type = 'date') {
  if (el.readOnly || el.disabled) return;
  const cache = document.createElement('input');
  cache.type = type;
  cache.dataset.natif = '1';
  cache.className = 'champ-date-cache';
  cache.tabIndex = -1;
  if (el.min) cache.min = el.min;
  if (el.max) cache.max = el.max;
  brut.ecrire(cache, el.value || '');
  el.after(cache);
  const retirer = () => cache.remove();
  cache.addEventListener('change', () => {
    if (cache.value) {
      brut.ecrire(el, MODES[type].texte(cache.value));
      el.classList.remove('invalide');
      if (signaler()) el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    retirer();
    el.focus();
  });
  cache.addEventListener('blur', () => setTimeout(retirer, 0));
  try { cache.showPicker(); } catch { cache.focus(); cache.click(); }
}

/** Champs de date de la racine, présents et à venir, transformés en champs à saisie abrégée. */
export function activerDates(racine = document.body) {
  const ameliorer = (n) => {
    if (n.nodeType !== 1) return;
    if (n.matches(SELECTEUR)) champDate(n);
    n.querySelectorAll(SELECTEUR).forEach(champDate);
  };
  ameliorer(racine);
  racine.addEventListener('click', (e) => {
    const bouton = e.target.closest?.(BOUTONS_ENVOI);
    const champ = bouton && dateInvalide(bouton, racine);
    if (!champ) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    champ.focus();
    signalerInvalide(champ);
  }, { capture: true });
  new MutationObserver((mutations) => mutations.forEach((m) => {
    m.addedNodes.forEach(ameliorer);
    if (m.type === 'attributes' && m.target.matches?.(SELECTEUR)) champDate(m.target);
  })).observe(racine, { childList: true, subtree: true, attributes: true, attributeFilter: ['type'] });
}
