import { actionDe, libelleRaccourci } from './raccourcis.js';
import { ouvrirMenuContextuel } from './menu-contextuel.js';
import { ListeDeroulante, AssistantFormule } from './liste-deroulante.js';
import { notifier } from './notification.js';
import { texte, icone } from '../dictionnaire/index.js';

/** Actions d'insertion acceptées pendant la saisie d'une cellule. */
const INSERTIONS = Object.freeze(['insererApres', 'insererAvant', 'insererEnfant']);

const LARGEUR_MIN = 28;
/** Niveaux au retrait plein (--grille-retrait), les suivants au retrait réduit (--grille-retrait-profond). */
const NIVEAUX_PLEINS = 2;

/** Largeurs réglées des colonnes (colonne.largeur en px). */
const largeursDe = (colonnes) => new Map(colonnes.filter((c) => Number(c.largeur) > 0).map((c) => [c.cle, Number(c.largeur)]));

/**
 * Grille arborescente partagée par les lignes du document et les lignes de métré :
 * même saisie en cascade, mêmes raccourcis, même glisser-déposer.
 *
 * Deux modes, comme un tableur : mode ligne (sélection) et mode édition (saisie dans une cellule).
 * F2 ou Entrée passe en édition, Échap revient en mode ligne. En édition, Entrée valide et passe à la ligne du
 * dessous, en édition dans la même colonne si elle y est modifiable (jamais de création de ligne : Ctrl+Entrée) ;
 * Tab passe à la cellule utile suivante, et après la dernière crée une nouvelle ligne au même niveau.
 *
 * options :
 *  cle                     nom de la colonne identifiant
 *  colonnes                [{ cle, titre, classe, valeur(ligne) → texte|{html}, editable(ligne), editeur, options(ligne), lire(ligne), champ(ligne),
 *                            classeCellule(ligne) et titreCellule(ligne) facultatifs : classe et bulle propres à la cellule ;
 *                            boutonEdition facultatif : { disponible(item), contenu(item), libelle(item), action(item, evenement) },
 *                            bouton à droite du champ pendant la saisie de la cellule }]
 *  lignes()                [{ item, calcule, profondeur, aEnfants }] dans l'ordre d'affichage
 *  actions                 { modifier, inserer, deplacer, indenter, desindenter, decaler, supprimer, dupliquer,
 *                            copier, coller, ouvrirMetre, rechercher (F3), annuler, retablir, depotAutorise, classeLigne, styleLigne, titreLigne, selection,
 *                            marqueur(ligne) → { fond, titre } | null (pastille colorée de la poignée), choisirMarqueur(id, element),
 *                            signal(ligne) → { icone, classe, titre } | null (icône d'erreur ou d'avertissement de la poignée),
 *                            choisirSignal(id) (clic sur l'icône),
 *                            signalCellule(ligne, colonne) → { classe, titre } | null (cellule en cause, soulignée),
 *                            entetePoignee(th) (contenu de l'entête de la colonne des poignées),
 *                            libelleDepot(cibleId, position) → texte du badge pendant un glisser (avant, après, composant…),
 *                            depotExterne : { types, autorise(cibleId, position, types), deposer(cibleId, position, dataTransfer) }
 *                            (dépôt glissé depuis une autre fenêtre, ex. la bibliothèque),
 *                            menuContextuel(elements, id) → elements (complète ou filtre le menu du clic droit) }
 *
 * Clic droit (ou touche Menu, Maj+F10) : menu court des fonctions de la ligne avec leurs raccourcis (aide-mémoire) ;
 * toutes restent accessibles au clavier.
 *
 * Les colonnes affichées se remplacent par definirColonnes (vues de colonnes).
 *
 * Disposition des colonnes (si actions.colonnesModifiees est fourni) : la bordure droite d'un entête se glisse pour
 * régler la largeur (double-clic : largeur automatique), l'entête se glisse pour déplacer la colonne. colonne.largeur
 * (px) donne la largeur initiale ; sans aucune largeur, le tableau se dispose seul. Après chaque réglage,
 * colonnesModifiees([{ cle, largeur }]) reçoit l'ordre et les largeurs (null : automatique) ; l'hôte les mémorise.
 */
/**
 * Lignes dont la cellule de la colonne `c` est à vider (touche Suppr) : sélectionnées, modifiables dans cette colonne et
 * non vides ; colonne à liste (select) ou à mise en forme : aucune.
 */
export function lignesAVider(lignes, ids, c, cle) {
  if (!c || c.editeur === 'select' || c.riche) return [];
  const voulues = new Set(ids);
  return lignes.filter((r) => voulues.has(r.item[cle]) && c.editable?.(r.item) && String(c.lire?.(r.item) ?? '') !== '');
}

export class GrilleArbre {
  constructor(conteneur, options) {
    this.conteneur = conteneur;
    this.o = options;
    this.selection = [];
    this.ancre = null;
    this.courant = null;
    this.colonne = 0;
    this.edition = null;
    this.replies = new Set();
    this.largeurs = largeursDe(options.colonnes);

    conteneur.classList.add('grille');
    conteneur.tabIndex = 0;
    conteneur.innerHTML = '<table><thead></thead><tbody></tbody></table>';
    this.thead = conteneur.querySelector('thead');
    this.tbody = conteneur.querySelector('tbody');
    this.#entete();

    conteneur.addEventListener('keydown', (e) => this.#clavier(e));
    this.tbody.addEventListener('mousedown', (e) => this.#clic(e));
    conteneur.addEventListener('contextmenu', (e) => {
      if (this.edition) return;
      if (e.target.closest('tbody tr[data-id]')) this.#menu(e);
      // Touche Menu sur la grille elle-même : le menu de la ligne courante plutôt que celui du navigateur.
      else if (e.target === conteneur) { e.preventDefault(); this.#menu(null); }
    });
    this.tbody.addEventListener('pointerdown', (e) => this.#debutGlisser(e));
    // Signal, pastille et bouton de repli des lignes : écouteurs délégués (capture), une ligne gardée d'un rendu à
    // l'autre n'a ainsi aucun écouteur propre à reposer, et le clic ne descend ni ne remonte jusqu'à la ligne.
    const idLigne = (el) => Number(el.closest('tr[data-id]')?.dataset.id);
    this.tbody.addEventListener('pointerdown', (e) => {
      if (e.target.closest?.('.poignee .signal, .poignee .marqueur')) { e.stopPropagation(); e.preventDefault(); }
    }, true);
    this.tbody.addEventListener('mousedown', (e) => {
      const repli = e.target.closest?.('.repli');
      if (repli) { e.stopPropagation(); this.basculer(idLigne(repli)); return; }
      if (e.target.closest?.('.poignee .signal, .poignee .marqueur')) e.stopPropagation();
    }, true);
    this.tbody.addEventListener('click', (e) => {
      const el = e.target.closest?.('.poignee .signal, .poignee .marqueur');
      if (!el) return;
      e.stopPropagation();
      if (el.classList.contains('signal')) this.o.actions.choisirSignal?.(idLigne(el));
      else this.o.actions.choisirMarqueur?.(idLigne(el), el);
    }, true);
    // Dépôt glissé depuis une autre fenêtre (HTML5 drag and drop).
    conteneur.addEventListener('dragover', (e) => this.#survolExterne(e));
    conteneur.addEventListener('dragleave', (e) => { if (!conteneur.contains(e.relatedTarget)) this.#finDepot(); });
    conteneur.addEventListener('drop', (e) => this.#depotExterne(e));
    conteneur.addEventListener('scroll', () => this.liste?.positionner());
  }

  #entete() {
    // Colonnes redessinées : les largeurs sont recalculées au prochain rendu.
    this.#relacherLargeurs();
    const disposable = Boolean(this.o.actions.colonnesModifiees);
    const tr = document.createElement('tr');
    tr.innerHTML = '<th class="poignee"></th>';
    // Entête de la colonne des poignées (ex. filtre par pastille).
    this.o.actions.entetePoignee?.(tr.firstElementChild);
    for (const [i, c] of this.o.colonnes.entries()) {
      const th = document.createElement('th');
      th.className = c.classe ?? '';
      th.dataset.col = i;
      th.append(c.titre);
      // Aide de la colonne (infobulle de l'entête), avant celle du déplacement.
      const aide = typeof c.aide === 'function' ? c.aide() : c.aide;
      if (aide) th.title = aide;
      if (disposable) {
        th.classList.add('deplacable');
        th.title = aide ? `${aide}\n${texte('socle.grille.entete_colonne')}` : texte('socle.grille.entete_colonne');
        th.addEventListener('pointerdown', (e) => this.#debutDeplacementColonne(e, i));
        const bord = document.createElement('span');
        bord.className = 'redim';
        bord.addEventListener('pointerdown', (e) => this.#debutRedimension(e, i));
        bord.addEventListener('dblclick', (e) => { e.stopPropagation(); this.#largeurAutomatique(i); });
        th.append(bord);
      }
      // Bouton d'entête de colonne (ex. libellés sur une ligne / en entier).
      if (c.enteteBouton) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'entete-bouton';
        b.textContent = c.enteteBouton.texte();
        b.title = c.enteteBouton.titre();
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('pointerdown', (e) => e.stopPropagation());
        b.addEventListener('click', () => { c.enteteBouton.clic(); this.#entete(); this.rendre(); this.focus(); });
        th.append(' ', b);
      }
      tr.appendChild(th);
    }
    this.thead.replaceChildren(tr);
  }

  /** Colonnes affichées remplacées (vue de colonnes) : entête redessiné, colonne courante conservée si possible. */
  definirColonnes(colonnes) {
    const cle = this.o.colonnes[this.colonne]?.cle;
    this.edition = null;
    this.o.colonnes = colonnes;
    this.largeurs = largeursDe(colonnes);
    const i = colonnes.findIndex((c) => c.cle === cle);
    this.colonne = i >= 0 ? i : 0;
    this.#entete();
    this.rendre();
  }

  get lignesAffichees() {
    return this.o.lignes(this.replies);
  }

  rendre() {
    const lignes = this.lignesAffichees;
    // Saisie en cours : le texte tapé suit le champ reconstruit, et la ligne renumérotée qui le remplace.
    const champ = this.edition?.champ;
    if (champ) {
      this.edition.texteInitial = champ.value === this.edition.affiche ? null : champ.value;
      if (!lignes.some((r) => r.item[this.o.cle] === this.edition.id)) this.#suivreLigneEditee(lignes);
    }
    this.index = new Map(lignes.map((r, i) => [r.item[this.o.cle], i]));
    if (this.courant !== null && !this.index.has(this.courant)) this.courant = lignes[0]?.item[this.o.cle] ?? null;
    if (this.courant === null && lignes.length) this.courant = lignes[0].item[this.o.cle];
    this.selection = this.selection.filter((id) => this.index.has(id));
    if (this.selection.length === 0 && this.courant !== null) this.selection = [this.courant];

    // Lignes déjà affichées, par identifiant : une ligne reconstruite identique à l'affichée garde son élément.
    const avant = new Map();
    for (const tr of this.tbody.children) avant.set(tr.dataset.id, tr);
    const nouvelles = [];
    for (const r of lignes) {
      const id = r.item[this.o.cle];
      // Cellule fournie en élément par l'hôte (Node) : il peut la modifier ensuite, la ligne n'est jamais gardée.
      let neuve = id === this.courant;
      const tr = document.createElement('tr');
      tr.dataset.id = id;
      tr.className = [
        this.o.actions.classeLigne?.(r) ?? '',
        this.selection.includes(id) ? 'selectionnee' : '',
        id === this.courant ? 'courante' : '',
      ].join(' ');
      // Style de la ligne entière : { classes, variables } de l'hôte (variables CSS sur le tr, règles du thème).
      const style = this.o.actions.styleLigne?.(r);
      if (style) {
        tr.classList.add(...style.classes);
        for (const [k, v] of Object.entries(style.variables ?? {})) tr.style.setProperty(k, v);
      }
      const titre = this.o.actions.titreLigne?.(r);
      if (titre) tr.title = titre;
      const poignee = document.createElement('td');
      poignee.className = 'poignee';
      // Signal (erreur, avertissement…) : icône de la poignée, bulle = messages, clic transmis à l'hôte.
      const s = this.o.actions.signal?.(r);
      if (s) {
        const icone = document.createElement('span');
        icone.className = `signal ${s.classe ?? ''}`;
        icone.textContent = s.icone;
        if (s.titre) icone.title = s.titre;
        poignee.appendChild(icone);
      }
      // Pastille colorée (étiquette, mode de vente…) : un clic ouvre le choix de l'hôte.
      const m = this.o.actions.marqueur?.(r);
      if (m) {
        const pastille = document.createElement('span');
        pastille.className = 'marqueur';
        pastille.style.background = m.fond;
        if (m.titre) pastille.title = m.titre;
        poignee.appendChild(pastille);
      }
      poignee.append('⋮⋮');
      tr.appendChild(poignee);
      this.o.colonnes.forEach((c, i) => {
        const td = document.createElement('td');
        td.dataset.col = i;
        td.className = [c.classe ?? '', c.classeCellule?.(r) ?? '', c.editable?.(r.item) ? 'editable' : '', id === this.courant && i === this.colonne ? 'cellule' : ''].join(' ');
        const bulle = c.titreCellule?.(r);
        if (bulle) td.title = bulle;
        // Cellule en cause d'un signal (avertissement de saisie…) : classe et bulle de l'hôte.
        const sc = this.o.actions.signalCellule?.(r, c);
        if (sc) {
          td.classList.add('cellule-signalee', ...(sc.classe ? [sc.classe] : []));
          if (sc.titre) td.title = td.title ? `${sc.titre}\n${td.title}` : sc.titre;
        }
        // Retrait dégressif et plafonné (thème : --grille-retrait, --grille-retrait-profond, --grille-retrait-max) ;
        // au-delà de deux niveaux, guides verticaux et niveau dans la bulle.
        if (i === 0) {
          td.classList.add('niveau');
          td.style.setProperty('--niveau', r.profondeur);
          if (r.profondeur > NIVEAUX_PLEINS) {
            td.classList.add('profond');
            if (!td.title) td.title = texte('socle.grille.niveau', { niveau: r.profondeur + 1 });
          }
        }
        if (c.arbre) {
          const b = document.createElement('span');
          b.className = 'repli';
          b.textContent = r.aEnfants ? icone(this.replies.has(id) ? 'deplier' : 'replier') : '';
          td.appendChild(b);
        }
        const v = c.valeur(r);
        if (v && typeof v === 'object' && 'html' in v) {
          const s = document.createElement('span');
          s.innerHTML = v.html;
          if (v.titre) td.title = v.titre;
          td.appendChild(s);
        } else if (v instanceof Node) { td.appendChild(v); neuve = true; }
        else td.appendChild(document.createTextNode(v ?? ''));
        if (id === this.courant && i === this.colonne && !this.edition) this.#boutonRiche(td, c, r, i);
        tr.appendChild(td);
      });
      const ancienne = avant.get(tr.dataset.id);
      nouvelles.push(!neuve && ancienne?.isEqualNode(tr) ? ancienne : tr);
    }
    // Le retrait ou le déplacement de la ligne en saisie émet `blur` : il ne doit ni valider ni redessiner.
    this.enRendu = true;
    try { this.#placerLignes(nouvelles); } finally { this.enRendu = false; }
    this.o.actions.selection?.(this.courant, this.selection);
    if (this.edition) this.#monterEditeur();
    else this.#libererColonnes();
  }

  /**
   * La ligne en saisie n'est plus affichée sous son identifiant. Renumérotée (identifiant provisoire remplacé : même
   * nombre de lignes, identifiant jusque-là inconnu à la même position), la saisie et la ligne courante passent sur la
   * nouvelle ; sinon (suppression, annulation) la saisie est abandonnée et signalée si elle avait modifié la valeur.
   */
  #suivreLigneEditee(lignes) {
    const { id, champ, affiche, colonne } = this.edition;
    const position = this.index.get(id);
    const r = lignes.length === this.index.size ? lignes[position] : undefined;
    const nouveau = r?.item[this.o.cle];
    if (r && !this.index.has(nouveau) && this.o.colonnes[colonne].editable?.(r.item)) {
      this.edition.id = nouveau;
      if (this.courant === id) this.courant = nouveau;
      this.selection = this.selection.map((x) => (x === id ? nouveau : x));
      return;
    }
    this.#fermerListe();
    this.edition = null;
    this.focus();
    if (champ.value !== affiche) notifier({ titre: texte('socle.grille.saisie_perdue'), niveau: 'avertissement' });
  }

  /**
   * Remplace les lignes du corps par `lignes` en ne touchant que ce qui change : une ligne gardée reste en place (pas
   * de recalcul de son style ni de sa mise en page), les autres sont insérées ou déplacées, les restantes retirées.
   */
  #placerLignes(lignes) {
    const corps = this.tbody;
    if (!corps.firstChild) { corps.append(...lignes); return; }
    const gardees = new Set(lignes);
    for (const tr of [...corps.children]) if (!gardees.has(tr) && tr.parentNode === corps) tr.remove();
    let suivant = corps.firstChild;
    for (const tr of lignes) {
      if (tr === suivant) { suivant = tr.nextSibling; continue; }
      corps.insertBefore(tr, suivant);
    }
  }

  /**
   * Fige la largeur des colonnes pendant la saisie : l'éditeur ne doit pas redimensionner le tableau
   * (effet stroboscopique en passant d'une cellule à l'autre). Relâché au retour en mode ligne.
   */
  #figerColonnes() {
    const table = this.tbody.parentElement;
    if (table.classList.contains('figee')) return;
    // Largeurs réglées par l'utilisateur ; les autres colonnes gardent leur largeur naturelle (mesurée).
    const mesurees = [...this.thead.querySelectorAll('th')].map((th) => th.getBoundingClientRect().width);
    const largeurs = mesurees.map((l, i) => (i === 0 ? l : this.largeurs.get(this.o.colonnes[i - 1]?.cle) ?? l));
    const colgroup = document.createElement('colgroup');
    for (const l of largeurs) {
      const col = document.createElement('col');
      col.style.width = `${l}px`;
      colgroup.appendChild(col);
    }
    table.style.width = `${largeurs.reduce((a, b) => a + b, 0)}px`;
    table.prepend(colgroup);
    table.classList.add('figee');
  }

  /** Retour en mode ligne : largeurs libres, sauf si des largeurs sont réglées (le tableau reste figé). */
  #libererColonnes() {
    if (this.largeurs.size) { this.#figerColonnes(); return; }
    this.#relacherLargeurs();
  }

  #relacherLargeurs() {
    const table = this.tbody.parentElement;
    if (!table.classList.contains('figee')) return;
    table.querySelector('colgroup')?.remove();
    table.style.width = '';
    table.classList.remove('figee');
  }

  // ---------------------------------------------------------------- disposition des colonnes (largeur, ordre)

  /** Ordre et largeurs des colonnes (null : largeur automatique). */
  dispositionColonnes() {
    return this.o.colonnes.map((c) => ({ cle: c.cle, largeur: this.largeurs.get(c.cle) ?? null }));
  }

  #signalerDisposition() {
    this.o.actions.colonnesModifiees?.(this.dispositionColonnes());
  }

  /** Glisser de la bordure droite d'un entête : largeur de la colonne, appliquée en direct. */
  #debutRedimension(e, i) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    if (this.edition) this.edition.champ?.blur();
    this.#figerColonnes();
    const table = this.tbody.parentElement;
    const cols = [...table.querySelectorAll('colgroup col')];
    const col = cols[i + 1];
    if (!col) return;
    const depart = e.clientX;
    const initiale = col.getBoundingClientRect().width || parseFloat(col.style.width) || 80;
    const autres = cols.reduce((s, c, j) => (j === i + 1 ? s : s + (parseFloat(c.style.width) || 0)), 0);
    let largeur = initiale;
    this.conteneur.classList.add('redimension');
    const bouger = (ev) => {
      largeur = Math.max(LARGEUR_MIN, Math.round(initiale + ev.clientX - depart));
      col.style.width = `${largeur}px`;
      table.style.width = `${autres + largeur}px`;
    };
    const finir = () => {
      document.removeEventListener('pointermove', bouger);
      document.removeEventListener('pointerup', finir);
      document.removeEventListener('pointercancel', finir);
      this.conteneur.classList.remove('redimension');
      if (Math.abs(largeur - initiale) < 1) return;
      this.largeurs.set(this.o.colonnes[i].cle, largeur);
      this.#signalerDisposition();
      this.focus();
    };
    document.addEventListener('pointermove', bouger);
    document.addEventListener('pointerup', finir);
    document.addEventListener('pointercancel', finir);
  }

  /** Double-clic sur la bordure : la colonne reprend sa largeur naturelle. */
  #largeurAutomatique(i) {
    if (!this.largeurs.delete(this.o.colonnes[i].cle)) return;
    this.#relacherLargeurs();
    this.rendre();
    this.#signalerDisposition();
  }

  /** Glisser d'un entête : la colonne est déplacée à la position indiquée par le repère vertical. */
  #debutDeplacementColonne(e, i) {
    if (e.button !== 0 || e.target.closest('.redim, button, input')) return;
    const depart = e.clientX;
    let cible = null;
    let repere = null;
    const ths = () => [...this.thead.querySelectorAll('th[data-col]')];
    const bouger = (ev) => {
      if (cible === null && Math.abs(ev.clientX - depart) < 6) return;
      this.conteneur.classList.add('deplacement-colonne');
      // Position d'insertion : avant la colonne dont le milieu est à droite du pointeur.
      const liste = ths();
      const k = liste.findIndex((th) => { const r = th.getBoundingClientRect(); return ev.clientX < r.left + r.width / 2; });
      cible = k < 0 ? liste.length : k;
      const ref = liste[Math.min(cible, liste.length - 1)].getBoundingClientRect();
      const x = cible < liste.length ? ref.left : ref.right;
      if (!repere) {
        repere = document.createElement('div');
        repere.className = 'repere-colonne';
        document.body.append(repere);
      }
      const zone = this.conteneur.getBoundingClientRect();
      Object.assign(repere.style, { left: `${x - 1}px`, top: `${zone.top}px`, height: `${zone.height}px` });
    };
    const finir = () => {
      document.removeEventListener('pointermove', bouger);
      document.removeEventListener('pointerup', finir);
      document.removeEventListener('pointercancel', finir);
      repere?.remove();
      this.conteneur.classList.remove('deplacement-colonne');
      if (cible === null || cible === i || cible === i + 1) return;
      const colonnes = [...this.o.colonnes];
      const [c] = colonnes.splice(i, 1);
      colonnes.splice(cible > i ? cible - 1 : cible, 0, c);
      const courante = this.o.colonnes[this.colonne]?.cle;
      this.o.colonnes = colonnes;
      this.colonne = Math.max(0, colonnes.findIndex((x) => x.cle === courante));
      this.#entete();
      this.rendre();
      this.#signalerDisposition();
      this.focus();
    };
    document.addEventListener('pointermove', bouger);
    document.addEventListener('pointerup', finir);
    document.addEventListener('pointercancel', finir);
  }

  /** Insère une référence dans la cellule en cours de saisie (ou démarre la saisie de la colonne indiquée). */
  insererReference(ref, colonneParDefaut) {
    const demarree = !this.edition && colonneParDefaut !== undefined;
    if (demarree) this.editer(colonneParDefaut);
    const champ = this.edition?.champ;
    if (!champ) return false;
    // Saisie tout juste démarrée : le texte existant est sélectionné, on insère à la fin sans le remplacer.
    if (demarree && champ.setSelectionRange) champ.setSelectionRange(champ.value.length, champ.value.length);
    if (this.liste?.inserer) this.liste.inserer(ref);
    else { champ.value += ref; champ.focus(); }
    return true;
  }

  ligneCourante() {
    const i = this.index?.get(this.courant);
    return i === undefined ? null : this.lignesAffichees[i];
  }

  selectionner(id, { etendre = false, colonne = null } = {}) {
    if (!this.index?.has(id)) return;
    this.descente = null;
    if (etendre) {
      const lignes = this.lignesAffichees;
      const a = this.index.get(this.ancre ?? this.courant);
      const b = this.index.get(id);
      this.selection = lignes.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.item[this.o.cle]);
    } else {
      this.selection = [id];
      this.ancre = id;
    }
    this.courant = id;
    if (colonne !== null) this.colonne = colonne;
    this.rendre();
    this.tbody.querySelector(`tr[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  basculer(id) {
    if (this.replies.has(id)) this.replies.delete(id);
    else this.replies.add(id);
    this.rendre();
  }

  focus() {
    this.conteneur.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- édition

  colonnesEditables(item) {
    return this.o.colonnes.map((c, i) => (c.editable?.(item) ? i : -1)).filter((i) => i >= 0);
  }

  editer(colonne = this.colonne, texteInitial = null, { riche = false } = {}) {
    const r = this.ligneCourante();
    if (!r) return;
    // Cellule non modifiable à mise en forme (libellé repris d'un document parent…) : ouverte en consultation.
    const demandee = this.o.colonnes[colonne];
    if (texteInitial === null && demandee?.riche?.consulter && !demandee.editable?.(r.item)) {
      demandee.riche.consulter(r.item);
      return;
    }
    const editables = this.colonnesEditables(r.item);
    if (editables.length === 0) return;
    this.colonne = editables.includes(colonne) ? colonne : editables.find((i) => i >= colonne) ?? editables[0];
    const c = this.o.colonnes[this.colonne];
    // Éditeur de mise en forme : au double-clic, ou si le contenu est déjà mis en forme.
    // La frappe directe d'un caractère remplace le contenu, comme dans un tableur.
    if (c.riche && texteInitial === null && (riche || c.riche.auto(r.item))) {
      this.#editerRiche(c, r);
      return;
    }
    this.edition = { id: this.courant, colonne: this.colonne, texteInitial };
    this.rendre();
  }

  /** Cellule courante à mise en forme : bouton à gauche qui ouvre l'éditeur de mise en forme (consultation si non modifiable). */
  #boutonRiche(td, c, r, i) {
    if (!c.riche || c.riche.disponible?.(r.item) === false) return;
    const editable = c.editable?.(r.item);
    if (!editable && !c.riche.consulter) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bouton-riche';
    b.textContent = '¶';
    b.title = texte(editable ? 'socle.grille.mise_en_forme' : 'socle.grille.mise_en_forme_consultation');
    b.addEventListener('mousedown', (ev) => { ev.stopPropagation(); ev.preventDefault(); });
    b.addEventListener('click', (ev) => { ev.stopPropagation(); this.editer(i, null, { riche: true }); });
    td.classList.add('avec-bouton-riche');
    td.prepend(b);
  }

  async #editerRiche(c, r) {
    this.edition = null;
    this.rendre();
    const id = this.courant;
    const valeur = await c.riche.ouvrir(r.item);
    if (valeur !== undefined) this.o.actions.modifierRiche(id, c.champ(r.item), valeur);
    this.focus();
    // Validé : la saisie continue sur la ligne du dessous, comme après Entrée.
    if (valeur !== undefined && this.courant === id) this.#celluleDessous();
  }

  #monterEditeur() {
    const { id, colonne, texteInitial } = this.edition;
    const td = this.tbody.querySelector(`tr[data-id="${id}"] td[data-col="${colonne}"]`);
    const r = this.#ligne(id);
    if (!td || !r) { this.edition = null; return; }
    const c = this.o.colonnes[colonne];
    this.#figerColonnes();
    let champ;
    // Liste de choix (combo) : saisie qui filtre la liste ou désigne directement l'option (libellé ou code).
    const options = c.editeur === 'select' ? c.options(r.item).map((o) => ({ valeur: String(o.valeur ?? ''), libelle: String(o.libelle ?? '') })) : null;
    const courante = String(c.lire(r.item) ?? '');
    const affiche = options ? (courante === '' ? '' : options.find((o) => o.valeur === courante)?.libelle ?? '') : courante;
    if (options) {
      champ = document.createElement('input');
      champ.autocomplete = 'off';
      champ.value = texteInitial ?? affiche;
    } else {
      champ = document.createElement('input');
      champ.value = texteInitial ?? affiche;
      if (c.editeur === 'nombre') champ.inputMode = 'decimal';
      if (c.editeur === 'liste' || c.editeur === 'formule') champ.autocomplete = 'off';
      if (c.editeur === 'formule') champ.spellcheck = false;
    }
    champ.className = options ? 'editeur combo' : 'editeur';
    td.replaceChildren(champ);
    this.#boutonEdition(td, c, r);
    champ.focus();
    if (texteInitial === null && champ.select) champ.select();
    this.#fermerListe();
    if (options) {
      this.liste = new ListeDeroulante(champ, options, { strict: true, courante: texteInitial === null ? courante : null });
      if (texteInitial !== null) this.liste.filtrer(texteInitial);
      this.liste.surChoix = () => this.#valider(champ, this.toucheChoix === 'Tab' ? 'suivante' : 'dessous');
    }
    if (c.editeur === 'liste') {
      // Saisie libre avec liste de choix filtrée sur le texte déjà tapé.
      this.liste = new ListeDeroulante(champ, c.suggestions(r.item));
      if (texteInitial !== null) this.liste.filtrer(texteInitial);
      this.liste.surChoix = () => this.#valider(champ, this.toucheChoix === 'Tab' ? 'suivante' : 'dessous');
    }
    if (c.editeur === 'formule') this.liste = new AssistantFormule(champ, c.suggestions(r.item));
    this.toucheChoix = null;
    champ.addEventListener('keydown', (e) => this.#clavierEdition(e, champ));
    champ.addEventListener('blur', () => { if (!this.enRendu && this.edition?.champ === champ) this.#valider(champ, null); });
    // Saisie ouverte texte sélectionné (Entrée, Tab) : le premier clic garde la sélection, sinon le chiffre retapé s'insère
    // dans l'ancienne valeur (2 → 21) ; le second clic place le curseur.
    let premierClic = texteInitial === null;
    champ.addEventListener('mousedown', (e) => {
      const garder = premierClic && e.button === 0 && !e.shiftKey && champ.value === affiche;
      premierClic = false;
      if (!garder) return;
      e.preventDefault();
      champ.focus();
      champ.select();
    });
    this.edition.champ = champ;
    this.edition.affiche = affiche;
  }

  /**
   * Bouton d'action de la cellule en saisie, à droite du champ (colonne.boutonEdition : { disponible(item), contenu(item),
   * libelle(item), action(item, evenement) }) : il ne prend pas le focus, la saisie reste ouverte.
   */
  #boutonEdition(td, c, r) {
    const be = c.boutonEdition;
    if (!be || be.disponible?.(r.item) === false) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'bouton-edition';
    b.tabIndex = -1;
    b.textContent = be.contenu(r.item);
    b.title = be.libelle(r.item);
    b.setAttribute('aria-label', b.title);
    b.addEventListener('mousedown', (ev) => { ev.stopPropagation(); ev.preventDefault(); });
    b.addEventListener('pointerdown', (ev) => ev.stopPropagation());
    b.addEventListener('click', (ev) => { ev.stopPropagation(); be.action(r.item, ev); });
    td.classList.add('avec-bouton-edition');
    td.append(b);
  }

  /** La saisie dans une cellule forme une seule étape, enregistrée à la sortie de la cellule. */
  #fermerListe() {
    this.liste?.detruire();
    this.liste = null;
  }

  /** Ligne affichée d'identifiant `id`, sinon undefined. */
  #ligne(id) {
    return this.lignesAffichees.find((r) => r.item[this.o.cle] === id);
  }

  #valider(champ, suite) {
    // Ligne renumérotée ou disparue depuis le dernier rendu (annulation, recalcul) : reportée ou signalée.
    if (!this.#ligne(this.edition.id)) {
      this.#suivreLigneEditee(this.lignesAffichees);
      if (!this.edition) { this.rendre(); return; }
    }
    const { id, colonne } = this.edition;
    const c = this.o.colonnes[colonne];
    const r = this.#ligne(id);
    const avant = String(c.lire(r.item) ?? '');
    // Combo : la valeur est l'option reconnue ; un texte qui n'en désigne aucune reste en saisie (invalide).
    const valeur = c.editeur === 'select' ? this.liste?.resoudre() : champ.value;
    this.#fermerListe();
    if (valeur === undefined) {
      this.edition = { id, colonne, texteInitial: champ.value };
      this.rendre();
      this.edition.champ?.classList.add('invalide');
      return;
    }
    this.edition = null;
    if (valeur !== avant) {
      this.descente = null;
      const ok = this.o.actions.modifier(id, c.champ(r.item), valeur, c);
      if (ok === false) {
        this.edition = { id, colonne, texteInitial: champ.value };
        this.rendre();
        this.edition.champ?.classList.add('invalide');
        return;
      }
    }
    if (suite === 'dessous') this.#celluleDessous();
    else if (suite === 'dessus') this.#celluleDessus();
    else if (suite === 'suivante') this.#celluleSuivante();
    else if (suite === 'precedente') this.#cellulePrecedente();
    else this.rendre();
    if (suite && !this.edition) this.focus();
  }

  #celluleSuivante() {
    const r = this.ligneCourante();
    const editables = this.colonnesEditables(r.item);
    const suivante = editables.find((i) => i > this.colonne);
    if (suivante !== undefined) {
      this.editer(suivante);
      return;
    }
    // Après la dernière cellule : nouvelle ligne au même niveau, avec le type de la ligne précédente.
    const id = this.o.actions.inserer('apres', this.courant, { memeType: true });
    if (id !== undefined && id !== null) {
      this.courant = id;
      this.selection = [id];
      this.rendre();
      this.editer(this.colonnesEditables(this.ligneCourante().item)[0]);
    }
  }

  /** Ligne validée par Entrée d'où l'on vient d'arriver sur la ligne `id`, sinon null. */
  venuDe(id) { return this.descente?.vers === id ? this.descente.de : null; }

  /** Ligne affichée du dessous : en édition dans la même colonne si elle y est modifiable, sinon simplement sélectionnée. */
  #celluleDessous() {
    const lignes = this.lignesAffichees;
    const i = lignes.findIndex((r) => r.item[this.o.cle] === this.courant);
    const suivante = i < 0 ? null : lignes[i + 1];
    if (!suivante) { this.rendre(); return; }
    const colonne = this.colonne;
    const de = this.courant;
    this.selectionner(suivante.item[this.o.cle]);
    this.descente = { de, vers: this.courant };
    this.colonne = colonne;
    if (this.colonnesEditables(suivante.item).includes(colonne)) this.editer(colonne);
    else this.rendre();
  }

  /** Ligne affichée du dessus : en édition dans la même colonne si elle y est modifiable, sinon sélectionnée. */
  #celluleDessus() {
    const lignes = this.lignesAffichees;
    const i = lignes.findIndex((r) => r.item[this.o.cle] === this.courant);
    const precedente = i <= 0 ? null : lignes[i - 1];
    if (!precedente) { this.rendre(); return; }
    const colonne = this.colonne;
    this.selectionner(precedente.item[this.o.cle]);
    this.colonne = colonne;
    if (this.colonnesEditables(precedente.item).includes(colonne)) this.editer(colonne);
    else this.rendre();
  }

  #cellulePrecedente() {
    const r = this.ligneCourante();
    const precedente = this.colonnesEditables(r.item).reverse().find((i) => i < this.colonne);
    if (precedente !== undefined) this.editer(precedente);
    else this.rendre();
  }

  #clavierEdition(e, champ) {
    // Choix dans la liste : Tab passe à la cellule suivante, Entrée (ou un clic) à la ligne du dessous.
    this.toucheChoix = e.key;
    // Raccourci d'insertion pendant la saisie : la cellule est validée, puis la ligne insérée (saisie refusée : rien).
    const action = e.ctrlKey || e.altKey || e.metaKey ? actionDe(e) : null;
    if (INSERTIONS.includes(action)) {
      e.preventDefault();
      e.stopPropagation();
      this.#valider(champ, null);
      if (!this.edition) this.#fonction(action)();
      return;
    }
    if (this.liste?.clavier(e)) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.key === 'Enter' && !e.ctrlKey && !e.altKey) { e.preventDefault(); e.stopPropagation(); this.#valider(champ, 'dessous'); }
    // Flèches haut et bas pendant la saisie (liste fermée) : valider et changer de ligne, comme un tableur ; la flèche
    // restait dans le champ et la frappe suivante s'ajoutait à la valeur (B1225B, M12).
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
      e.preventDefault(); e.stopPropagation(); this.#valider(champ, e.key === 'ArrowDown' ? 'dessous' : 'dessus');
    }
    else if (e.key === 'Tab') { e.preventDefault(); e.stopPropagation(); this.#valider(champ, e.shiftKey ? 'precedente' : 'suivante'); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.#fermerListe(); this.edition = null; this.rendre(); this.focus(); }
    else if (e.key === 'F4') { e.preventDefault(); e.stopPropagation(); this.#valider(champ, null); this.o.actions.ouvrirMetre?.(this.courant); }
    else if (e.key === 'F3') { e.preventDefault(); e.stopPropagation(); this.#valider(champ, null); this.o.actions.rechercher?.(this.courant); }
    // Raccourci de l'application (Ctrl+S…) pendant la saisie : la cellule est validée, puis le raccourci remonte à
    // l'application (B1226A-M15 : il était arrêté ici, Ctrl+S ne faisait rien).
    else if ((e.ctrlKey || e.altKey || e.metaKey) && actionDe(e, 'application')) this.#valider(champ, null);
    else e.stopPropagation();
  }

  // ---------------------------------------------------------------- clavier (mode ligne)

  #deplacerSelection(sens, etendre) {
    const lignes = this.lignesAffichees;
    const i = this.index.get(this.courant) ?? 0;
    const j = Math.max(0, Math.min(lignes.length - 1, i + sens));
    if (!etendre) this.ancre = null;
    else this.ancre ??= this.courant;
    this.selectionner(lignes[j].item[this.o.cle], { etendre });
  }

  /** Fonctions de la grille (raccourcis clavier et menu contextuel) : fonction à exécuter, ou null si indisponible. */
  #fonction(action) {
    const a = this.o.actions;
    return {
      insererApres: () => this.#apresInsertion(a.inserer('apres', this.courant)),
      insererAvant: () => this.#apresInsertion(a.inserer('avant', this.courant)),
      insererEnfant: () => this.#apresInsertion(a.inserer('enfant', this.courant)),
      monter: () => a.decaler(this.courant, -1),
      descendre: () => a.decaler(this.courant, 1),
      indenter: () => a.indenter(this.selection),
      desindenter: () => a.desindenter(this.selection),
      etendreHaut: () => this.#deplacerSelection(-1, true),
      etendreBas: () => this.#deplacerSelection(1, true),
      couper: a.copier && (() => a.copier(this.selection, true)),
      copier: a.copier && (() => a.copier(this.selection, false)),
      coller: a.coller && (() => a.coller(this.courant)),
      dupliquer: () => a.dupliquer(this.selection),
      supprimer: () => a.supprimer(this.selection),
      vider: () => this.#vider(),
      annuler: () => a.annuler(),
      retablir: () => a.retablir(),
      ouvrirMetre: a.ouvrirMetre && (() => a.ouvrirMetre(this.courant)),
      rechercher: a.rechercher && (() => a.rechercher(this.courant)),
      replier: () => { this.replies.add(this.courant); this.rendre(); },
      deplier: () => { this.replies.delete(this.courant); this.rendre(); },
      menu: () => this.#menu(null),
    }[action] ?? null;
  }

  /**
   * Suppr : vide la cellule de la colonne active sur les lignes sélectionnées où elle est modifiable (même chemin qu'une
   * saisie vide : une étape annulable par ligne) ; la suppression de la ligne est Ctrl+Suppr.
   */
  #vider() {
    const c = this.o.colonnes[this.colonne];
    for (const r of lignesAVider(this.lignesAffichees, this.selection.length ? this.selection : [this.courant], c, this.o.cle)) {
      this.o.actions.modifier(r.item[this.o.cle], c.champ(r.item), '', c);
    }
    this.rendre();
  }

  /** Menu contextuel de la ligne courante : fonctions et raccourcis (aide-mémoire). */
  #menu(e) {
    if (this.edition) return;
    if (e) {
      const tr = e.target.closest('tr[data-id]');
      if (!tr) return;
      const id = Number(tr.dataset.id);
      // Clic droit hors de la sélection : la ligne cliquée devient la sélection.
      if (!this.selection.includes(id)) this.selectionner(id);
      this.conteneur.focus({ preventScroll: true });
    }
    if (this.courant === null || this.courant === undefined) return;
    const ligne = this.ligneCourante();
    // Libellé de chaque action : socle.grille.menu.<action> du dictionnaire.
    const element = (action) => {
      const f = this.#fonction(action);
      return f ? { libelle: texte(`socle.grille.menu.${action}`), raccourci: libelleRaccourci(action), action: f } : null;
    };
    let elements = [
      element('insererApres'), element('insererAvant'), element('insererEnfant'),
      { separateur: true },
      element('couper'), element('copier'), element('coller'), element('dupliquer'), element('vider'), element('supprimer'),
      { separateur: true },
      element('monter'), element('descendre'), element('indenter'), element('desindenter'),
      ...(ligne?.aEnfants ? [this.replies.has(this.courant) ? element('deplier') : element('replier')] : []),
      { separateur: true },
      element('ouvrirMetre'), element('rechercher'),
      { separateur: true },
      element('annuler'), element('retablir'),
    ].filter(Boolean);
    elements = this.o.actions.menuContextuel?.(elements, this.courant) ?? elements;
    const cible = e ?? { target: this.tbody.querySelector(`tr[data-id="${this.courant}"]`) ?? this.conteneur };
    ouvrirMenuContextuel(e ?? cible, elements);
  }

  #clavier(e) {
    if (this.edition) return;
    // « - » sur une cellule numérique modifiable : début d'un nombre négatif, pas le raccourci « replier » (B1225B, M13).
    if (e.key === '-' && !e.ctrlKey && !e.altKey && !e.metaKey && this.#numeriqueModifiable()) {
      e.preventDefault();
      this.editer(this.colonne, e.key);
      return;
    }
    const f = this.#fonction(actionDe(e));
    if (f) { e.preventDefault(); f(); return; }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const executer = (f) => { e.preventDefault(); f(); };
    switch (e.key) {
      case 'ArrowDown': return executer(() => this.#deplacerSelection(1, false));
      case 'ArrowUp': return executer(() => this.#deplacerSelection(-1, false));
      case 'ArrowRight': return executer(() => { this.colonne = Math.min(this.o.colonnes.length - 1, this.colonne + 1); this.rendre(); });
      case 'ArrowLeft': return executer(() => { this.colonne = Math.max(0, this.colonne - 1); this.rendre(); });
      case 'Home': return executer(() => this.selectionner(this.lignesAffichees[0]?.item[this.o.cle]));
      case 'End': return executer(() => this.selectionner(this.lignesAffichees.at(-1)?.item[this.o.cle]));
      case 'F2':
      case 'Enter': return executer(() => this.editer());
      default:
        // Frappe directe : démarre l'édition de la cellule avec le caractère saisi, comme un tableur.
        if (e.key.length === 1) executer(() => this.editer(this.colonne, e.key));
    }
  }

  #numeriqueModifiable() {
    const r = this.ligneCourante();
    return Boolean(r) && this.o.colonnes[this.colonne]?.editeur === 'nombre' && this.colonnesEditables(r.item).includes(this.colonne);
  }

  /** Insertion demandée hors clavier (bouton) : la ligne créée est courante et sa saisie ouverte. */
  inserer(position, refId, options = {}) {
    this.edition?.champ?.blur();
    this.#apresInsertion(this.o.actions.inserer(position, refId, options));
  }

  #apresInsertion(id) {
    if (id === undefined || id === null) return;
    this.courant = id;
    this.selection = [id];
    this.rendre();
    this.editer(this.colonnesEditables(this.ligneCourante()?.item ?? {})[0] ?? 0);
  }

  #clic(e) {
    const tr = e.target.closest('tr[data-id]');
    // Bouton droit : menu contextuel (#menu), sans passer en édition.
    if (!tr || e.target.closest('.editeur') || e.button === 2) return;
    // Bouton posé par l'hôte dans une cellule : son `click` serait perdu si la grille était redessinée dès le mousedown.
    if (e.target.closest('td button')) return;
    const id = Number(tr.dataset.id);
    const td = e.target.closest('td[data-col]');
    const colonne = td ? Number(td.dataset.col) : null;
    if (this.edition) this.edition.champ?.blur();
    // Double-clic, ou clic sur la cellule déjà active : passage en édition. Le premier clic redessine la
    // grille, le navigateur ne peut donc pas s'appuyer sur l'événement dblclick.
    const celluleActive = id === this.courant && colonne !== null && colonne === this.colonne && this.selection.length === 1;
    if (!e.ctrlKey && !e.shiftKey && colonne !== null && (e.detail >= 2 ? id === this.courant : celluleActive)) {
      e.preventDefault();
      this.colonne = colonne;
      this.editer(colonne, null, { riche: e.detail >= 2 });
      return;
    }
    if (e.ctrlKey) {
      this.selection = this.selection.includes(id) ? this.selection.filter((x) => x !== id) : [...this.selection, id];
      this.courant = id;
      this.rendre();
    } else {
      this.selectionner(id, { etendre: e.shiftKey, colonne: td ? Number(td.dataset.col) : null });
    }
    // Focus différé (après le mousedown) : une saisie ouverte entre-temps au clavier garde le sien, sinon elle serait
    // validée en cours de frappe et les premiers caractères perdus.
    setTimeout(() => { if (!this.edition) this.focus(); });
  }

  // ---------------------------------------------------------------- glisser-déposer (Pointer Events)

  /** Cible de dépôt sous le pointeur : ligne et position (tiers haut avant, tiers bas après, milieu enfant). */
  #cibleSous(x, y) {
    const tr = document.elementFromPoint(x, y)?.closest?.('tr[data-id]');
    if (!tr || !this.tbody.contains(tr)) return null;
    const r = tr.getBoundingClientRect();
    const t = (y - r.top) / r.height;
    return { tr, cibleId: Number(tr.dataset.id), position: t < 1 / 3 ? 'avant' : t > 2 / 3 ? 'apres' : 'enfant' };
  }

  /** Marque la ligne cible et affiche le badge près du pointeur (comment la ligne sera intégrée). */
  #indiquerDepot(cible, autorise, x, y) {
    this.tbody.querySelectorAll('.depot-avant,.depot-apres,.depot-enfant,.depot-interdit')
      .forEach((t) => t.classList.remove('depot-avant', 'depot-apres', 'depot-enfant', 'depot-interdit'));
    if (!cible) { this.badge?.remove(); this.badge = null; return; }
    cible.tr.classList.add(autorise ? `depot-${cible.position}` : 'depot-interdit');
    if (!this.badge) {
      this.badge = document.createElement('div');
      this.badge.className = 'badge-depot';
      document.body.append(this.badge);
    }
    this.badge.classList.toggle('interdit', !autorise);
    this.badge.textContent = autorise ? (this.o.actions.libelleDepot?.(cible.cibleId, cible.position) ?? cible.position) : texte('socle.grille.depot_impossible');
    this.badge.style.left = `${x + 14}px`;
    this.badge.style.top = `${y + 16}px`;
  }

  #finDepot() {
    this.#indiquerDepot(null);
    this.conteneur.classList.remove('glissement-externe');
  }

  #survolExterne(e) {
    const ext = this.o.actions.depotExterne;
    const types = [...(e.dataTransfer?.types ?? [])];
    if (!ext || !types.some((t) => ext.types.includes(t))) return;
    const cible = this.#cibleSous(e.clientX, e.clientY);
    const autorise = Boolean(cible) && ext.autorise(cible.cibleId, cible.position, types);
    this.conteneur.classList.add('glissement-externe');
    this.#indiquerDepot(cible, autorise, e.clientX, e.clientY);
    // Défilement automatique près des bords.
    const rect = this.conteneur.getBoundingClientRect();
    if (e.clientY < rect.top + 40) this.conteneur.scrollTop -= 12;
    else if (e.clientY > rect.bottom - 40) this.conteneur.scrollTop += 12;
    if (autorise) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }
  }

  #depotExterne(e) {
    const ext = this.o.actions.depotExterne;
    const cible = this.#cibleSous(e.clientX, e.clientY);
    const types = [...(e.dataTransfer?.types ?? [])];
    this.#finDepot();
    if (!ext || !cible || !types.some((t) => ext.types.includes(t)) || !ext.autorise(cible.cibleId, cible.position, types)) return;
    e.preventDefault();
    ext.deposer(cible.cibleId, cible.position, e.dataTransfer);
    this.focus();
  }

  #debutGlisser(e) {
    const poignee = e.target.closest('td.poignee');
    if (!poignee || e.button !== 0) return;
    const tr = poignee.closest('tr[data-id]');
    const id = Number(tr.dataset.id);
    if (!this.selection.includes(id)) this.selectionner(id);
    e.preventDefault();
    const ids = [...this.selection];
    const conteneur = this.conteneur;
    let cible = null;
    let defilement = 0;
    let rafId = 0;
    conteneur.classList.add('glissement');

    const nettoyer = () => this.tbody.querySelectorAll('.depot-avant,.depot-apres,.depot-enfant,.depot-interdit')
      .forEach((x) => x.classList.remove('depot-avant', 'depot-apres', 'depot-enfant', 'depot-interdit'));

    const defiler = () => {
      if (defilement !== 0) conteneur.scrollTop += defilement;
      rafId = requestAnimationFrame(defiler);
    };
    rafId = requestAnimationFrame(defiler);

    const bouger = (ev) => {
      const rect = conteneur.getBoundingClientRect();
      // Défilement automatique près des bords de la grille.
      defilement = ev.clientY < rect.top + 40 ? -12 : ev.clientY > rect.bottom - 40 ? 12 : 0;
      nettoyer();
      // Tiers haut = avant, tiers bas = après, milieu = enfant ; badge : comment la ligne sera intégrée.
      const c = this.#cibleSous(ev.clientX, ev.clientY);
      const autorise = Boolean(c) && this.o.actions.depotAutorise(ids, c.cibleId, c.position);
      this.#indiquerDepot(c, autorise, ev.clientX, ev.clientY);
      cible = autorise ? { cibleId: c.cibleId, position: c.position } : null;
    };

    const finir = () => {
      cancelAnimationFrame(rafId);
      document.removeEventListener('pointermove', bouger);
      document.removeEventListener('pointerup', finir);
      document.removeEventListener('pointercancel', finir);
      conteneur.classList.remove('glissement');
      nettoyer();
      this.#indiquerDepot(null);
      if (cible) this.o.actions.deplacer(ids, cible.cibleId, cible.position);
      this.focus();
    };
    document.addEventListener('pointermove', bouger);
    document.addEventListener('pointerup', finir);
    document.addEventListener('pointercancel', finir);
  }
}
