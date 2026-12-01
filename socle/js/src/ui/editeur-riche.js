import { echapper, htmlSur } from './format.js';
import { ouvrirModale } from './dialogue.js';
import { creerCombo } from './combo.js';
import { declarerRaccourcis, actionDe } from './raccourcis.js';
import { texte, iconeHtml } from '../dictionnaire/index.js';

// Éditeur de mise en forme d'un libellé (double-clic sur un libellé).
// Ctrl+B / Ctrl+I / Ctrl+U, barre d'outils, insertion de variables {{...}}.
// Ctrl+Entrée valide, Échap annule. Le HTML produit est nettoyé (liste blanche) ; le serveur le nettoie aussi.

// Touches de la fenêtre (groupe editeur, personnalisable) ; Échap ferme par ouvrirModale.
const GROUPE = 'editeur';
declarerRaccourcis(GROUPE, {
  libelle: texte('socle.editeur.raccourcis.groupe'),
  actions: { valider: { libelle: texte('socle.editeur.raccourcis.valider'), defaut: ['Ctrl+Enter', 'Meta+Enter'] } },
});

// Couleurs du contenu (enregistrées dans le libellé et imprimées) : valeurs fixes, pas des variables du thème.
const COULEURS = ['#1f2328', '#b42318', '#c4320a', '#067647', '#1d5fbf', '#6941c6', '#667085'];

const BOUTONS = [
  // Bulle de chaque bouton : socle.editeur.<cmd> du dictionnaire ; texte = aperçu du bouton (balises, pas de libellé).
  { cmd: 'bold', texte: '<b>G</b>' },
  { cmd: 'italic', texte: '<i>I</i>' },
  { cmd: 'underline', texte: '<u>S</u>' },
  { cmd: 'strikeThrough', texte: '<s>B</s>' },
  { sep: true },
  { cmd: 'superscript', texte: 'x²' },
  { cmd: 'subscript', texte: 'x₂' },
  { sep: true },
  { cmd: 'insertUnorderedList', texte: '•≡' },
  { cmd: 'insertOrderedList', texte: '1≡' },
  { sep: true },
  { couleurs: true },
  { sep: true },
  { cmd: 'removeFormat', icone: 'effacer_format' },
];

/** Ouvre l'éditeur ; résout avec le HTML saisi (null si vidé), ou undefined si l'utilisateur annule. */
export function editerLibelle({ html, titre, variables = [], lecture = false }) {
  return new Promise((resoudre) => {
    const fond = document.createElement('dialog');
    fond.className = 'modale-fond dialogue-plein';
    fond.setAttribute('aria-label', texte('socle.editeur.titre_fenetre'));
    fond.innerHTML = `
      <div class="modale editeur-riche">
        <header><h2>${echapper(texte('socle.editeur.titre'))}</h2><span class="aide">${echapper(titre ?? '')}</span></header>
        <div class="barre-outils" role="toolbar">
          ${BOUTONS.map((b) => {
            if (b.sep) return '<span class="sep"></span>';
            if (b.couleurs) return COULEURS.map((c) => `<button type="button" class="couleur" data-couleur="${c}" title="${echapper(texte('socle.editeur.couleur', { couleur: c }))}" style="--c:${c}"></button>`).join('');
            return `<button type="button" data-cmd="${b.cmd}" title="${echapper(texte(`socle.editeur.${b.cmd}`))}">${b.icone ? iconeHtml(b.icone) : b.texte}</button>`;
          }).join('')}
          <span data-variable></span>
        </div>
        <div class="zone-saisie${lecture ? ' lecture' : ''}" role="textbox" aria-multiline="true" aria-label="${echapper(texte('socle.editeur.titre'))}" contenteditable="${lecture ? 'false' : 'true'}" spellcheck="${lecture ? 'false' : 'true'}"></div>
        <footer>
          ${lecture ? `<span class="aide">${echapper(texte('socle.editeur.aide_consultation'))}</span><button type="button" class="principal" data-action="annuler">${echapper(texte('commun.fermer'))}</button>`
    : `<span class="aide">${echapper(texte('socle.editeur.aide_saisie'))}</span>
          <button type="button" data-action="annuler">${echapper(texte('commun.annuler'))}</button>
          <button type="button" class="principal" data-action="valider">${echapper(texte('commun.valider'))}</button>`}
        </footer>
      </div>`;
    ouvrirModale(fond, () => fermer(undefined));
    // Consultation seule : sans barre d'outils, fermeture sans valeur (rien n'est modifié).
    if (lecture) fond.querySelector('.barre-outils').remove();
    const zone = fond.querySelector('.zone-saisie');
    zone.innerHTML = htmlSur(html ?? '');
    document.execCommand('styleWithCSS', false, true); // couleurs en <span style>, pas en <font>
    // Entrée crée un paragraphe <p> (et non un <div>, hors liste blanche) ; Maj+Entrée un simple <br>.
    document.execCommand('defaultParagraphSeparator', false, 'p');
    zone.focus();
    const sel = window.getSelection();
    sel.selectAllChildren(zone);
    sel.collapseToEnd();

    let derniereSelection = null;
    const memoriser = () => {
      const s = window.getSelection();
      if (s.rangeCount && zone.contains(s.anchorNode)) derniereSelection = s.getRangeAt(0).cloneRange();
    };
    const restaurer = () => {
      zone.focus();
      if (derniereSelection) {
        const s = window.getSelection();
        s.removeAllRanges();
        s.addRange(derniereSelection);
      }
    };
    document.addEventListener('selectionchange', memoriser);

    const fermer = (valeur) => {
      document.removeEventListener('selectionchange', memoriser);
      fond.remove();
      resoudre(valeur);
    };
    const valider = () => {
      let h = htmlSur(zone.innerHTML).replace(/(<br\s*\/?>|\s|&nbsp;)+$/i, '').trim();
      if (h === '' || h === '<br>') h = null;
      fermer(h);
    };

    // Les boutons ne prennent pas le focus : la sélection du texte est conservée.
    if (lecture) {
      for (const type of ['beforeinput', 'paste', 'drop', 'cut']) zone.addEventListener(type, (e) => e.preventDefault());
      zone.setAttribute('aria-readonly', 'true');
      fond.addEventListener('keydown', (e) => e.stopPropagation());
      fond.querySelector('[data-action="annuler"]').addEventListener('click', () => fermer(undefined));
      fond.addEventListener('mousedown', (e) => { if (e.target === fond) fermer(undefined); });
      fond.querySelector('[data-action="annuler"]').focus();
      return;
    }
    fond.querySelectorAll('.barre-outils button').forEach((b) => b.addEventListener('mousedown', (e) => e.preventDefault()));
    fond.querySelectorAll('[data-cmd]').forEach((b) => b.addEventListener('click', () => { document.execCommand(b.dataset.cmd); zone.focus(); }));
    fond.querySelectorAll('[data-couleur]').forEach((b) => b.addEventListener('click', () => { document.execCommand('foreColor', false, b.dataset.couleur); zone.focus(); }));
    const variable = creerCombo({
      options: variables.map((v) => ({ valeur: v.valeur, libelle: v.libelle })), titre: texte('socle.editeur.inserer_variable'),
    });
    variable.placeholder = texte('socle.editeur.variable');
    variable.setAttribute('aria-label', texte('socle.editeur.inserer_variable'));
    fond.querySelector('[data-variable]').replaceWith(variable);
    variable.addEventListener('change', () => {
      const v = variable.valeurCombo;
      if (!v) return;
      restaurer();
      document.execCommand('insertText', false, v);
      variable.definirValeur('');
    });
    // Collage : uniquement du HTML nettoyé.
    zone.addEventListener('paste', (e) => {
      e.preventDefault();
      const d = e.clipboardData;
      const contenu = d.getData('text/html');
      if (contenu) document.execCommand('insertHTML', false, htmlSur(contenu));
      else document.execCommand('insertText', false, d.getData('text/plain'));
    });
    fond.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (actionDe(e, GROUPE) === 'valider') { e.preventDefault(); valider(); }
    });
    fond.querySelector('[data-action="annuler"]').addEventListener('click', () => fermer(undefined));
    fond.querySelector('[data-action="valider"]').addEventListener('click', valider);
    fond.addEventListener('mousedown', (e) => { if (e.target === fond) fermer(undefined); });
  });
}
