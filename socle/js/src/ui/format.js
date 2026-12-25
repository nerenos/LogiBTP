// Saisie et affichage des nombres, nettoyage du HTML affiché. Formats dans la langue du dictionnaire (_meta.langue).
import { dateLocale } from '../calcul/dates.js';
import { langue } from '../dictionnaire/index.js';
import { echapperHtml } from '../calcul/libelles.js';

/** « 12,5 » → « 12.5 » ; vide → null ; invalide → undefined. */
export function lireNombre(texte) {
  const t = String(texte ?? '').replace(/[\s  ]/g, '').replace(',', '.');
  if (t === '') return null;
  return /^-?\d+(\.\d+)?$/.test(t) ? t : undefined;
}

/** Nombre saisi envoyé au serveur : comme lireNombre, mais un texte invalide est gardé tel quel (le serveur le refuse). */
export function nombreSaisi(texte) {
  const n = lireNombre(texte);
  return n === undefined ? String(texte).trim() : n;
}

const formateurs = new Map();
export function formatNombre(v, decimales = 2, { vide = '' } = {}) {
  if (v === null || v === undefined || v === '') return vide;
  if (!formateurs.has(decimales)) {
    formateurs.set(decimales, new Intl.NumberFormat(langue(), { minimumFractionDigits: decimales, maximumFractionDigits: decimales }));
  }
  return formateurs.get(decimales).format(Number(v));
}

/** Nombre avec ses décimales significatives (coefficients, quantités saisies). */
export function formatLibre(v, max = 6) {
  if (v === null || v === undefined || v === '') return '';
  return new Intl.NumberFormat(langue(), { maximumFractionDigits: max }).format(Number(v));
}

// Une date seule « AAAA-MM-JJ » est un jour civil : lue à minuit local (new Date() la lirait à minuit UTC).
const instant = (v) => (v instanceof Date ? v : new Date(typeof v === 'string' && v.length === 10 ? `${v}T00:00:00` : v));
const FORMAT_DATE = new Intl.DateTimeFormat(langue(), { dateStyle: 'short' });
const FORMAT_DATE_HEURE = new Intl.DateTimeFormat(langue(), { dateStyle: 'short', timeStyle: 'short' });
const FORMAT_HEURE = new Intl.DateTimeFormat(langue(), { hour: '2-digit', minute: '2-digit' });

/** « JJ/MM/AAAA » ; vide → `vide`. */
export const formatDate = (v, { vide = '' } = {}) => (v ? FORMAT_DATE.format(instant(v)) : vide);
/** « JJ/MM/AAAA HH:MM » ; vide → `vide`. */
export const formatDateHeure = (v, { vide = '' } = {}) => (v ? FORMAT_DATE_HEURE.format(instant(v)) : vide);
/** « HH:MM » ; vide → `vide`. */
export const formatHeure = (v, { vide = '' } = {}) => (v ? FORMAT_HEURE.format(instant(v)) : vide);

const LONGUEURS_JOUR = {
  complet: { day: '2-digit', month: '2-digit', year: 'numeric' },
  court: { day: '2-digit', month: '2-digit' },
  semaine: { weekday: 'short', day: '2-digit', month: '2-digit' },
};
const formateursJour = new Map();

/**
 * Jour civil d'une chaîne « AAAA-MM-JJ… » : la partie date est lue telle quelle, sans décalage de fuseau.
 * `longueur` : `complet` « 25/12/2026 », `court` « 25/12 », `semaine` « ven. 25/12 ». Texte illisible : rendu tel quel.
 */
export function formatJour(v, { vide = '', longueur = 'complet' } = {}) {
  if (!v) return vide;
  const iso = v instanceof Date ? dateLocale(v) : String(v).slice(0, 10);
  const jour = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(jour.getTime())) return String(v);
  if (!formateursJour.has(longueur)) formateursJour.set(longueur, new Intl.DateTimeFormat(langue(), { ...LONGUEURS_JOUR[longueur], timeZone: 'UTC' }));
  return formateursJour.get(longueur).format(jour);
}

/** Jour et heure d'un instant local « AAAA-MM-JJTHH:MM » (planning, pointage), sans décalage de fuseau : « 25/12 07:30 ». */
export const formatJourHeure = (v, { vide = '', longueur = 'court' } = {}) => (v ? `${formatJour(v, { longueur })} ${String(v).slice(11, 16)}` : vide);

const BALISES = new Set(['P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'SUB', 'SUP', 'SPAN', 'UL', 'OL', 'LI',
  'H1', 'H2', 'H3', 'H4', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD']);

// Propriétés de style conservées (mêmes que la liste blanche HtmlSanitizer du serveur).
const STYLES = ['color', 'background-color', 'font-weight', 'font-style', 'text-decoration', 'text-align'];
const VALEUR_STYLE = /^[#(),.%\w\s-]+$/;

function styleSur(el) {
  const res = [];
  for (const p of STYLES) {
    const v = el.style.getPropertyValue(p);
    if (v && VALEUR_STYLE.test(v) && !/url|expression/i.test(v)) res.push(`${p}: ${v}`);
  }
  return res.join('; ');
}

/** Vrai si le libellé contient une mise en forme (balises HTML). */
export const estHtml = (s) => /<[a-z][^>]*>/i.test(s ?? '');

/** Texte brut ↔ HTML pour la saisie en ligne d'un libellé sans mise en forme. */
export function decoderEntites(s) {
  const t = document.createElement('textarea');
  t.innerHTML = s ?? '';
  return t.value;
}

/**
 * Nettoyage du HTML avant affichage (liste blanche de balises et de styles). Le serveur nettoie aussi
 * à l'enregistrement (HtmlSanitizer) ; ceci protège l'affichage d'un contenu collé non encore enregistré.
 */
export function htmlSur(html) {
  if (!html) return '';
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const nettoyer = (noeud) => {
    for (const enfant of [...noeud.childNodes]) {
      if (enfant.nodeType === Node.ELEMENT_NODE) {
        // Un <div> (retour à la ligne d'une zone éditable, contenu collé) devient un paragraphe :
        // le retirer fusionnerait son texte avec la ligne précédente.
        if (enfant.tagName === 'DIV') {
          const p = doc.createElement('p');
          p.append(...enfant.childNodes);
          enfant.replaceWith(p);
          const style = styleSur(enfant);
          if (style) p.setAttribute('style', style);
          nettoyer(p);
          continue;
        }
        if (!BALISES.has(enfant.tagName)) {
          if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT'].includes(enfant.tagName)) enfant.remove();
          else { nettoyer(enfant); enfant.replaceWith(...enfant.childNodes); }
          continue;
        }
        const style = styleSur(enfant);
        for (const a of [...enfant.attributes]) enfant.removeAttribute(a.name);
        if (style) enfant.setAttribute('style', style);
        nettoyer(enfant);
      } else if (enfant.nodeType !== Node.TEXT_NODE) enfant.remove();
    }
  };
  const racine = doc.body.firstChild;
  nettoyer(racine);
  return racine.innerHTML;
}

/** Texte échappé pour le HTML (échappeur unique du socle : echapperHtml, apostrophe comprise). */
export const echapper = (s) => echapperHtml(String(s ?? ''));

const BALISES_MISE_EN_FORME = /<\/?(?:b|strong|i|em|u|s|strike|del|font)(?:\s[^>]*)?>/gi;
const STYLE_CONSERVE = ['text-align'];

/**
 * Libellé riche sans mise en forme : retire couleur, fond, gras, italique, souligné, barré et taille ;
 * garde le texte, les listes, l'alignement et les retours à la ligne.
 */
export function retirerMiseEnForme(html) {
  if (!html) return '';
  return String(html)
    .replace(BALISES_MISE_EN_FORME, '')
    .replace(/<(span|p|div|li|ul|ol|h[1-4]|td|th|tr|table|thead|tbody|sub|sup)((?:\s[^>]*)?)>/gi, (tout, nom, attributs) => {
      const m = /\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attributs);
      const reste = attributs.replace(/\sstyle\s*=\s*(?:"[^"]*"|'[^']*')/i, '');
      const gardes = (m ? (m[1] ?? m[2]) : '').split(';')
        .map((d) => d.trim()).filter((d) => STYLE_CONSERVE.includes(d.split(':')[0].trim().toLowerCase()));
      if (nom.toLowerCase() === 'span' && gardes.length === 0) return '<span>';
      return `<${nom}${reste}${gardes.length ? ` style="${gardes.join('; ')}"` : ''}>`;
    })
    .replace(/<span>/gi, '\u0000').replace(/<\/span>/gi, '\u0001')
    .replace(/\u0000([^\u0000\u0001]*)\u0001/g, '$1')
    .replace(/[\u0000\u0001]/g, (c) => (c === '\u0000' ? '<span>' : '</span>'));
}
