import { texte, texteHtml, icone } from '@logibtp/socle/dictionnaire';
import { echapper, declarerRaccourcis, actionDe, formatJourHeure } from '@logibtp/socle/ui';
import { ECHELLES, colonnes, lignesEntete, aujourdhui, arrondirAuPas, depuisMinutes } from '../src/temps.js';
import { empiler, cumuler, ligneA, visibles } from '../src/disposition.js';
import { creerAxe } from '../src/axe.js';

// Barres au clavier (WCAG 2.1.1, 2.5.7) : la zone du planning est un arrêt de Tab ; la barre sélectionnée est annoncée
// (aria-activedescendant), les flèches en changent, Entrée l'ouvre, Maj+flèches la déplacent, Ctrl+Maj+flèches la
// raccourcissent ou l'allongent d'une colonne de l'échelle (même chemin que le glisser : `actions.deplacer`).
declarerRaccourcis('planning_barre', {
  libelle: texte('planning.clavier.groupe'),
  actions: {
    precedente: { libelle: texte('planning.clavier.precedente'), defaut: 'ArrowLeft' },
    suivante: { libelle: texte('planning.clavier.suivante'), defaut: 'ArrowRight' },
    dessus: { libelle: texte('planning.clavier.dessus'), defaut: 'ArrowUp' },
    dessous: { libelle: texte('planning.clavier.dessous'), defaut: 'ArrowDown' },
    ouvrir: { libelle: texte('planning.clavier.ouvrir'), defaut: 'Enter' },
    menu: { libelle: texte('planning.clavier.menu'), defaut: ['Shift+F10', 'ContextMenu'] },
    reculer: { libelle: texte('planning.clavier.reculer'), defaut: 'Shift+ArrowLeft' },
    avancer: { libelle: texte('planning.clavier.avancer'), defaut: 'Shift+ArrowRight' },
    raccourcir: { libelle: texte('planning.clavier.raccourcir'), defaut: 'Ctrl+Shift+ArrowLeft' },
    allonger: { libelle: texte('planning.clavier.allonger'), defaut: 'Ctrl+Shift+ArrowRight' },
  },
});
let instances = 0;

/**
 * Vue du planning (module Planning, sans métier) : axe du temps en colonnes, lignes (ressources, chantiers…) en
 * lignes, tâches en barres positionnées ; virtualisation (seules les lignes et les barres visibles sont dessinées),
 * barres qui se chevauchent empilées en voies (hauteur fixe ou adaptée), glisser pour déplacer (changer de ligne),
 * bords pour agrandir, au pas du glisser ; Ctrl = copier, Alt + clic = scinder ; zoom par la largeur des colonnes et
 * la hauteur des lignes. Méthode patron : `contenuBarre`, `classeBarre`, `titreBarre`, `enteteLigne`, `classeLigne`.
 *
 * Données : lignes [{ cle, libelle, ... }], taches [{ cle, ligne, debut, fin (minutes), libelle, couleur, ... }].
 * Options : debut, fin (minutes), echelle (HEURE, DEMI_JOUR, JOUR, SEMAINE), largeurColonne (px), hauteurVoie (px),
 * hauteurAdaptee (vrai : une voie par barre superposée), pas (minutes, 15), lecture, largeurEntete (px), aujourdhui (minuit du
 * jour marqué en rouge, minutes ; défaut : le jour local, null = aucun), lignesTexte (lignes de texte des barres, 1 par défaut :
 * fixe la hauteur des voies, sauf hauteurVoie donnée), masque ({ heures: [debut, fin] en minutes du jour, jours: [0 = dimanche…] } :
 * heures hors de la journée travaillée et jours masqués à toutes les échelles, une colonne valant ses minutes visibles ; null = axe continu),
 * feries ([{ jour (minuit, minutes), libelle }] : jours fériés ou fermés, en bandes comme les week-ends, libellé en bulle de l'en-tête),
 * actions { deplacer({ tache, debut, fin, ligne, mode (deplacer, debut, fin), copie }) → booléen | promesse, scinder({ tache, instant }),
 * selection(tache), ouvrir(tache), menu(e, tache | null, { ligne, instant }), menuLigne(e, ligne), deposer(e, { ligne, instant, tache }), largeurEntete(px) }.
 */
export class VuePlanning {
  #o;
  #lignes = [];
  #parLigne = new Map();
  #positions = [0];
  #hauteurs = [];
  #voies = new Map();
  #dureeMax = 0;
  #image = 0;
  #glisser = null;
  #prefixe = '';
  #axe = null;
  selection = null;

  constructor(conteneur, options = {}) {
    this.conteneur = conteneur;
    this.#o = { echelle: 'JOUR', largeurColonne: 48, hauteurVoie: VuePlanning.hauteurVoie(options.lignesTexte ?? 1), lignesTexte: 1, hauteurAdaptee: true, pas: 15, largeurEntete: 220, aujourdhui: aujourdhui(), feries: [], actions: {}, ...options };
    conteneur.classList.add('vue-planning');
    conteneur.classList.toggle('lecture', Boolean(this.#o.lecture));
    conteneur.innerHTML = `<div class="vp-poignee-entete" title="${texteHtml('planning.vue.largeur_titres')}"></div><div class="vp-coin"></div><div class="vp-entete"><div class="vp-entete-plan"></div></div>
      <div class="vp-lignes"><div class="vp-lignes-plan"></div></div><div class="vp-corps"><div class="vp-plan"><div class="vp-fond"></div><div class="vp-barres"></div><div class="vp-surcouche"></div></div></div>`;
    this.corps = conteneur.querySelector('.vp-corps');
    this.#prefixe = `vp${++instances}`;
    this.corps.tabIndex = 0;
    this.corps.setAttribute('role', 'listbox');
    this.corps.setAttribute('aria-label', this.#o.libelle ?? texte('planning.vue.nom'));
    this.corps.addEventListener('keydown', (e) => this.#clavier(e));
    this.plan = conteneur.querySelector('.vp-plan');
    this.corps.addEventListener('scroll', () => this.#programmer(), { passive: true });
    this.corps.addEventListener('pointerdown', (e) => { this.#cacherBulle(); this.#appui(e); });
    this.corps.addEventListener('pointermove', (e) => this.#survol(e), { passive: true });
    this.corps.addEventListener('pointerleave', () => this.#cacherBulle());
    this.corps.addEventListener('wheel', () => this.#cacherBulle(), { passive: true });
    this.corps.addEventListener('dblclick', (e) => { const t = this.#tacheDe(e.target); if (t) this.#o.actions.ouvrir?.(t); });
    // Clic droit : sur une barre (la tâche), une zone vide (ligne et instant) ou le titre d'une ligne (menuLigne).
    this.corps.addEventListener('contextmenu', (e) => {
      if (!this.#o.actions.menu) return;
      e.preventDefault();
      const t = this.#tacheDe(e.target);
      if (t) this.#selectionner(t);
      const p = this.#point(e);
      this.#o.actions.menu(e, t, { ligne: this.#lignes[p.ligne], instant: arrondirAuPas(p.instant, this.#o.pas) });
    });
    conteneur.querySelector('.vp-lignes').addEventListener('contextmenu', (e) => {
      const el = e.target.closest('.vp-ligne');
      const l = el ? this.#lignes[Number(el.dataset.i)] : null;
      if (!l || !this.#o.actions.menuLigne) return;
      e.preventDefault();
      this.#o.actions.menuLigne(e, l);
    });
    // Dépôt HTML5 : la barre survolée est mise en évidence (dépôt sur une tâche) ; l'action reçoit la ligne, l'instant et la tâche.
    const cible = (el) => {
      const b = el?.closest?.('.vp-barre') ?? null;
      if (this.cible === b) return;
      this.cible?.classList.remove('cible');
      this.cible = b;
      b?.classList.add('cible');
    };
    this.corps.addEventListener('dragover', (e) => { if (this.#o.actions.deposer && !this.#o.lecture) { e.preventDefault(); cible(e.target); } });
    this.corps.addEventListener('dragleave', (e) => { if (!this.corps.contains(e.relatedTarget)) cible(null); });
    this.corps.addEventListener('drop', (e) => {
      cible(null);
      if (!this.#o.actions.deposer || this.#o.lecture) return;
      e.preventDefault();
      const p = this.#point(e);
      this.#o.actions.deposer(e, { ligne: this.#lignes[p.ligne], instant: arrondirAuPas(p.instant, this.#o.pas), tache: this.#tacheDe(e.target) });
    });
    new ResizeObserver(() => this.#programmer()).observe(this.corps);
    this.#preparerPoignee(conteneur.querySelector('.vp-poignee-entete'));
    this.#appliquerDimensions();
  }

  // --- Méthode patron (spécialisation par le module ou le cœur) ---

  /** HTML du contenu d'une barre (échappé). */
  contenuBarre(t) { return echapper(t.libelle ?? ''); }
  /** Période de la barre pour les lecteurs d'écran, après le texte visible (le nom commence par ce que l'on voit). */
  #periodeMasquee(t) {
    return `<span class="visuellement-masque"> · ${echapper(`${formatJourHeure(depuisMinutes(t.debut), { longueur: 'complet' })} ${icone('planning_vers')} ${formatJourHeure(depuisMinutes(t.fin), { longueur: 'complet' })}`)}</span>`;
  }
  /** Avancement d'une barre en % (barre de progression en bas de la barre ; null = aucune). */
  avancementBarre(t) { return t.avancement == null ? null : Math.max(0, Math.min(100, Number(t.avancement) || 0)); }
  /** Classes supplémentaires d'une barre. */
  classeBarre(t) { return t.classe ?? ''; }
  /** Bulle d'une barre (HTML), affichée dès le survol ; null = infobulle du navigateur (`titreBarre`). */
  bulleBarre() { return null; }
  /** Infobulle d'une barre (sans bulle). */
  titreBarre(t) { return `${t.libelle ?? ''}\n${formatJourHeure(depuisMinutes(t.debut), { longueur: 'complet' })} ${icone('planning_vers')} ${formatJourHeure(depuisMinutes(t.fin), { longueur: 'complet' })}`; }
  /** HTML de l'en-tête d'une ligne. */
  enteteLigne(l) { return echapper(l.libelle ?? ''); }
  /** Classes supplémentaires d'une ligne. */
  classeLigne(l) { return l.classe ?? ''; }
  /** Décorations d'une ligne dessinées sous les barres : [{ debut, fin, classe, titre, texte }] (capacité, jalons…). */
  decorationsLigne() { return []; }

  // --- Données et réglages ---

  /** Hauteur d'une voie (px) pour n lignes de texte par barre : lignes de 15 px, marges pour la barre d'avancement. */
  static hauteurVoie(n) { return 15 * Math.max(1, n) + 12; }

  get options() { return this.#o; }
  get minutesParPixel() { return this.#minutesColonne() / this.#o.largeurColonne; }

  /** Minutes visibles d'une colonne type : celles de l'échelle, réduites aux heures travaillées et aux jours visibles du masque. */
  #minutesColonne() {
    const m = this.#masqueEffectif();
    if (!m) return ECHELLES[this.#o.echelle].minutes;
    const jour = m.heures ? m.heures[1] - m.heures[0] : 1440;
    return { HEURE: 60, DEMI_JOUR: jour / 2, JOUR: jour, SEMAINE: (7 - m.jours.length) * jour }[this.#o.echelle] ?? ECHELLES[this.#o.echelle].minutes;
  }
  /** Position (px) d'un instant ; un instant masqué est placé au début de la période visible suivante. */
  x(m) { return this.#axe.x(m); }
  /** Instant (minutes) d'une position (px). */
  instantDe(px, fin = false) { return this.#axe.instant(px, fin); }

  /** Masque appliqué (toutes les échelles : heures hors de la journée travaillée, jours masqués). */
  #masqueEffectif() {
    const { masque } = this.#o;
    if (!masque || (!masque.heures && !masque.jours?.length)) return null;
    return { heures: masque.heures ?? null, jours: masque.jours ?? [] };
  }

  /** Remplace les lignes et les tâches (tâches d'une ligne inconnue ignorées). */
  definirDonnees(lignes, taches) {
    this.#lignes = lignes;
    this.#parLigne = new Map(lignes.map((l) => [l.cle, []]));
    this.#dureeMax = 0;
    for (const t of taches) {
      const l = this.#parLigne.get(t.ligne);
      if (!l) continue;
      l.push(t);
      if (t.fin - t.debut > this.#dureeMax) this.#dureeMax = t.fin - t.debut;
    }
    for (const l of this.#parLigne.values()) l.sort((a, b) => a.debut - b.debut);
    // Sélection conservée au rechargement (même clé de barre).
    if (this.selection) this.selection = this.tachesDe(this.selection.ligne).find((t) => String(t.cle) === String(this.selection.cle)) ?? null;
    this.#disposer();
  }

  /** Taches d'une ligne (triées par début). */
  tachesDe(cleLigne) { return this.#parLigne.get(cleLigne) ?? []; }

  /** Modifie une tâche (ligne, début, fin…) puis redessine sa ligne. */
  majTache(t, changements = {}) {
    const avant = t.ligne;
    this.#retirer(t);
    Object.assign(t, changements);
    const l = this.#parLigne.get(t.ligne);
    if (l) {
      l.push(t);
      l.sort((a, b) => a.debut - b.debut);
      if (t.fin - t.debut > this.#dureeMax) this.#dureeMax = t.fin - t.debut;
    }
    this.#disposerLignes([avant, t.ligne]);
  }

  ajouterTache(t) { this.#parLigne.get(t.ligne)?.push(t); this.majTache(t); }

  supprimerTache(t) { const l = t.ligne; this.#retirer(t); this.#disposerLignes([l]); }

  #retirer(t) {
    const l = this.#parLigne.get(t.ligne);
    const i = l ? l.indexOf(t) : -1;
    if (i >= 0) l.splice(i, 1);
  }

  /** Change la période, l'échelle, la largeur des colonnes, la hauteur des voies… puis redessine. */
  /** Réglages (zoom, échelle, lignes de texte, masque…) : la vue reste centrée sur la barre sélectionnée, sinon sur son centre. */
  regler(options) {
    const sel = this.selection && this.#parLigne.get(this.selection.ligne)?.includes(this.selection) ? this.selection : null;
    const centre = this.#instantCentre();
    Object.assign(this.#o, options);
    if ('lignesTexte' in options && !('hauteurVoie' in options)) this.#o.hauteurVoie = VuePlanning.hauteurVoie(this.#o.lignesTexte);
    this.conteneur.classList.toggle('lecture', Boolean(this.#o.lecture));
    this.#appliquerDimensions();
    this.#disposer();
    if ('debut' in options) return;
    if (sel) this.montrer(sel);
    else if (centre != null) this.allerA(centre);
  }

  /** Fait défiler pour montrer une barre : centrée (son début si elle est plus large que la vue), sa ligne au milieu. */
  montrer(t) {
    const a = this.x(t.debut);
    const b = this.x(t.fin);
    this.corps.scrollLeft = Math.max(0, b - a > this.corps.clientWidth - 40 ? a - 20 : (a + b - this.corps.clientWidth) / 2);
    const i = this.#lignes.findIndex((l) => l.cle === t.ligne);
    if (i >= 0) this.corps.scrollTop = Math.max(0, this.#positions[i] + this.#hauteurs[i] / 2 - this.corps.clientHeight / 2);
    this.#programmer();
  }

  /** Largeur de la colonne des titres des lignes (px, de 80 à 800) ; `actions.largeurEntete(px)` à la fin d'un réglage. */
  reglerLargeurEntete(px, fin = true) {
    this.#o.largeurEntete = Math.round(Math.max(80, Math.min(800, px)));
    this.conteneur.style.setProperty('--vp-entete', `${this.#o.largeurEntete}px`);
    if (fin) this.#o.actions.largeurEntete?.(this.#o.largeurEntete);
  }

  /** Poignée au bord droit des titres : glisser pour régler, double-clic pour ajuster au texte des lignes affichées. */
  #preparerPoignee(p) {
    p.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const depart = e.clientX;
      const largeur = this.#o.largeurEntete;
      p.classList.add('active');
      const bouger = (m) => this.reglerLargeurEntete(largeur + m.clientX - depart, false);
      const finir = () => {
        window.removeEventListener('pointermove', bouger);
        window.removeEventListener('pointerup', finir);
        p.classList.remove('active');
        this.reglerLargeurEntete(this.#o.largeurEntete);
      };
      window.addEventListener('pointermove', bouger);
      window.addEventListener('pointerup', finir);
    });
    p.addEventListener('dblclick', () => {
      const lignes = [...this.conteneur.querySelectorAll('.vp-ligne')];
      if (!lignes.length) return;
      // Largeur du texte de chaque titre affiché, mesurée sans retour à la ligne ni coupure.
      const mesure = document.createElement('div');
      mesure.style.cssText = 'position:absolute;visibility:hidden;white-space:nowrap;padding:3px 6px;';
      mesure.className = 'vp-ligne';
      this.conteneur.querySelector('.vp-lignes-plan').append(mesure);
      let max = 0;
      for (const l of lignes) { mesure.innerHTML = l.innerHTML; max = Math.max(max, mesure.scrollWidth); }
      mesure.remove();
      this.reglerLargeurEntete(max + 12);
    });
  }

  /** Zoom horizontal (facteur sur la largeur des colonnes), centré. */
  zoomer(facteur) { this.regler({ largeurColonne: Math.max(8, Math.min(400, Math.round(this.#o.largeurColonne * facteur))) }); }

  /** Fait défiler pour montrer l'instant (minutes) au centre. */
  allerA(m) { this.corps.scrollLeft = Math.max(0, this.x(m) - this.corps.clientWidth / 2); }

  #instantCentre() {
    return this.corps.clientWidth && this.#axe ? this.instantDe(this.corps.scrollLeft + this.corps.clientWidth / 2) : null;
  }

  #appliquerDimensions() {
    const s = this.conteneur.style;
    s.setProperty('--vp-entete', `${this.#o.largeurEntete}px`);
    s.setProperty('--vp-voie', `${this.#o.hauteurVoie}px`);
    s.setProperty('--vp-lignes', String(this.#o.lignesTexte));
    this.conteneur.classList.toggle('multiligne', this.#o.lignesTexte > 1);
    this.#axe = creerAxe(this.#o.debut, this.#o.fin, this.minutesParPixel, this.#masqueEffectif());
    this.plan.style.width = `${Math.max(0, this.#axe.largeur)}px`;
    this.conteneur.querySelector('.vp-entete-plan').style.width = this.plan.style.width;
    this.#dessinerEntete();
    this.#dessinerFond();
  }

  #disposer() {
    this.#voies = new Map();
    this.#hauteurs = this.#lignes.map((l) => this.#hauteurLigne(l));
    this.#positions = cumuler(this.#hauteurs);
    this.#tailleVerticale();
    this.#programmer();
  }

  #disposerLignes(cles) {
    let change = false;
    for (const cle of new Set(cles)) {
      const i = this.#lignes.findIndex((l) => l.cle === cle);
      if (i < 0) continue;
      const h = this.#hauteurLigne(this.#lignes[i]);
      if (h !== this.#hauteurs[i]) { this.#hauteurs[i] = h; change = true; }
    }
    if (change) { this.#positions = cumuler(this.#hauteurs); this.#tailleVerticale(); }
    this.#programmer();
  }

  #hauteurLigne(l) {
    const barres = this.#parLigne.get(l.cle) ?? [];
    const { voies, nb } = empiler(barres);
    for (const [b, v] of voies) this.#voies.set(b, v);
    const n = this.#o.hauteurAdaptee ? Math.max(1, nb) : 1;
    return n * this.#o.hauteurVoie + 6;
  }

  #tailleVerticale() {
    const h = `${this.#positions.at(-1)}px`;
    this.plan.style.height = h;
    this.conteneur.querySelector('.vp-lignes-plan').style.height = h;
  }

  /** En-tête sur deux ou trois lignes : mois et année, jours (ou semaines), découpage de la journée (heures, demi-journées). */
  #dessinerEntete() {
    const { debut, fin, echelle } = this.#o;
    const lignes = lignesEntete(debut, fin, echelle);
    const larg = (a, b) => Math.max(0, this.x(Math.min(b, fin)) - this.x(Math.max(a, debut)));
    const feries = new Map(this.#o.feries.map((f) => [f.jour, f.libelle]));
    this.conteneur.style.setProperty('--vp-hauteur-entete', `${lignes.length * 20 + 2}px`);
    this.conteneur.querySelector('.vp-entete-plan').innerHTML = lignes.map((l, i) => `<div class="vp-entete-ligne niveau-${l.niveau.toLowerCase()}${i < lignes.length - 1 ? ' large' : ''}" style="top:${i * 20}px">${l.cellules.map((x) => {
      const w = larg(x.debut, x.fin);
      if (w <= 0) return ''; // cellule masquée
      const ferie = x.fin - x.debut === 1440 ? feries.get(x.debut) : undefined;
      return `<div class="${[x.weekend ? 'weekend' : '', ferie !== undefined ? 'ferie' : ''].join(' ').trim()}" style="left:${this.x(Math.max(x.debut, debut))}px;width:${w}px" title="${echapper(ferie ? `${x.libelle} · ${ferie}` : x.libelle)}"><span>${w >= 26 ? echapper(x.libelle) : ''}</span></div>`;
    }).join('')}</div>`).join('') + this.#aujourdhui();
  }

  /** Libellés des lignes regroupées (mois, jours découpés) décalés pour rester visibles au bord gauche. */
  #libellesVisibles() {
    const g = this.corps.scrollLeft;
    for (const d of this.conteneur.querySelectorAll('.vp-entete-ligne.large > div')) {
      const left = d.offsetLeft;
      if (left + d.offsetWidth < g) continue;
      const span = d.firstElementChild;
      if (!span) continue;
      const decalage = Math.max(0, Math.min(g - left, d.offsetWidth - span.offsetWidth - 8));
      span.style.marginLeft = decalage ? `${decalage}px` : '';
    }
  }

  /** Repère du jour (bordures rouges) : le jour, ou sa semaine à l'échelle SEMAINE. */
  #aujourdhui() {
    const j = this.#o.aujourdhui;
    if (j == null) return '';
    const a = this.#o.echelle === 'SEMAINE' ? colonnes(j, j + 1, 'SEMAINE')[0].debut : j;
    const b = a + (this.#o.echelle === 'SEMAINE' ? 10080 : 1440);
    if (b <= this.#o.debut || a >= this.#o.fin || this.x(b) <= this.x(a)) return '';
    return `<div class="vp-aujourdhui" style="left:${this.x(a)}px;width:${this.x(b) - this.x(a)}px" title="${texteHtml('planning.vue.aujourdhui')}"></div>`;
  }

  /**
   * Fond : séparations des colonnes par un dégradé répété (aucun élément par colonne) ; temps masqué : colonnes de
   * largeurs différentes, une séparation par colonne visible. Week-ends et jours fériés en bandes.
   */
  #dessinerFond() {
    const { debut, fin, echelle, largeurColonne } = this.#o;
    const fond = this.conteneur.querySelector('.vp-fond');
    const masque = Boolean(this.#masqueEffectif());
    fond.classList.toggle('sans-degrade', masque);
    fond.style.backgroundSize = `${largeurColonne}px 100%`;
    fond.style.backgroundPositionX = `${this.x(colonnes(debut, debut + 1, echelle)[0]?.debut ?? debut)}px`;
    const separations = masque ? colonnes(debut, fin, echelle).filter((c) => this.x(c.fin) > this.x(c.debut))
      .map((c) => `<div class="vp-colonne" style="left:${this.x(c.debut)}px"></div>`).join('') : '';
    fond.innerHTML = separations + (echelle === 'SEMAINE' ? '' : colonnes(debut, fin, 'JOUR').filter((x) => x.weekend)
      .map((x) => [this.x(x.debut), this.x(x.fin)]).filter(([a, b]) => b > a).map(([a, b]) => `<div class="vp-weekend" style="left:${a}px;width:${b - a}px"></div>`).join(''))
      + this.#o.feries.filter((f) => f.jour + 1440 > debut && f.jour < fin).map((f) => [this.x(Math.max(f.jour, debut)), this.x(Math.min(f.jour + 1440, fin)), f.libelle])
        .filter(([a, b]) => b > a).map(([a, b, l]) => `<div class="vp-ferie" style="left:${a}px;width:${b - a}px" title="${echapper(l ?? texte('planning.vue.ferie'))}"></div>`).join('')
      + this.#axe.coupures.map((x) => `<div class="vp-coupure" style="left:${x}px" title="${texteHtml('planning.vue.periode_masquee')}"></div>`).join('') + this.#aujourdhui();
  }

  /** Dessine tout de suite (sans attendre l'image suivante). */
  actualiser() { this.#dessiner(); }

  /** Dessin à la prochaine image (minuterie de repli : fenêtre en arrière-plan sans images). */
  #programmer() {
    if (this.#image) return;
    const lancer = () => {
      if (!this.#image) return;
      cancelAnimationFrame(this.#image.image);
      clearTimeout(this.#image.minuterie);
      this.#image = 0;
      this.#dessiner();
    };
    this.#image = { image: requestAnimationFrame(lancer), minuterie: setTimeout(lancer, 100) };
  }

  /** Dessine les lignes et les barres visibles (avec une marge), synchronise les en-têtes. */
  #dessiner() {
    const c = this.corps;
    this.conteneur.querySelector('.vp-entete-plan').style.transform = `translateX(${-c.scrollLeft}px)`;
    this.#libellesVisibles();
    this.conteneur.querySelector('.vp-lignes-plan').style.transform = `translateY(${-c.scrollTop}px)`;
    if (!this.#lignes.length) { this.plan.querySelector('.vp-barres').innerHTML = ''; this.conteneur.querySelector('.vp-lignes-plan').innerHTML = ''; return; }
    const marge = 200;
    const i0 = Math.max(0, ligneA(this.#positions, c.scrollTop - marge));
    const i1 = ligneA(this.#positions, c.scrollTop + c.clientHeight + marge);
    const t0 = this.instantDe(c.scrollLeft - marge);
    const t1 = this.instantDe(c.scrollLeft + c.clientWidth + marge);
    const lignes = [];
    const barres = [];
    const avecBulle = this.bulleBarre !== VuePlanning.prototype.bulleBarre;
    for (let i = i0; i <= i1; i++) {
      const l = this.#lignes[i];
      const y = this.#positions[i];
      lignes.push(`<div class="vp-ligne ${this.classeLigne(l)}" data-i="${i}" style="top:${y}px;height:${this.#hauteurs[i]}px">${this.enteteLigne(l)}</div>`);
      barres.push(`<div class="vp-separation" style="top:${y + this.#hauteurs[i] - 1}px"></div>`);
      for (const d of this.decorationsLigne(l)) {
        if (d.fin <= t0 || d.debut >= t1) continue;
        const gauche = this.x(Math.max(d.debut, this.#o.debut));
        barres.push(`<div class="vp-deco ${d.classe ?? ''}" style="left:${gauche}px;width:${Math.max(2, this.x(Math.min(d.fin, this.#o.fin)) - gauche)}px;top:${y + 1}px;height:${this.#hauteurs[i] - 3}px"
          title="${echapper(d.titre ?? '')}">${echapper(d.texte ?? '')}</div>`);
      }
      for (const t of visibles(this.#parLigne.get(l.cle) ?? [], t0, t1, this.#dureeMax)) {
        const v = this.#o.hauteurAdaptee ? this.#voies.get(t) ?? 0 : 0;
        const gauche = this.x(Math.max(t.debut, this.#o.debut));
        const largeur = Math.max(3, this.x(Math.min(t.fin, this.#o.fin)) - gauche);
        barres.push(`<div class="vp-barre ${this.classeBarre(t)}${t === this.selection ? ' selection' : ''}" data-cle="${echapper(String(t.cle))}" data-ligne="${i}"
          id="${this.#idBarre(t)}" role="option" aria-selected="${t === this.selection}"
          style="left:${gauche}px;width:${largeur}px;top:${y + 3 + v * this.#o.hauteurVoie}px;height:${this.#o.hauteurVoie - 2}px;${t.couleur ? `--vp-couleur:${t.couleur};` : ''}"
          ${avecBulle ? '' : `title="${echapper(this.titreBarre(t))}"`}>${this.contenuBarre(t)}${this.#periodeMasquee(t)}${this.#progression(t)}</div>`);
      }
    }
    this.conteneur.querySelector('.vp-lignes-plan').innerHTML = lignes.join('');
    this.plan.querySelector('.vp-barres').innerHTML = barres.join('');
    // Liste de choix seulement quand elle a des barres (une listbox vide est refusée par les lecteurs d'écran).
    if (this.plan.querySelector('.vp-barre')) this.corps.setAttribute('role', 'listbox'); else this.corps.removeAttribute('role');
    const sel = this.selection && document.getElementById(this.#idBarre(this.selection));
    if (sel) this.corps.setAttribute('aria-activedescendant', sel.id); else this.corps.removeAttribute('aria-activedescendant');
  }

  #idBarre(t) { return `${this.#prefixe}-${String(t.ligne).replace(/[^\w-]/g, '_')}-${String(t.cle).replace(/[^\w-]/g, '_')}`; }

  /** Barre voisine au clavier : même ligne (précédente / suivante), ou ligne voisine non vide (barre la plus proche dans le temps). */
  #voisine(t, action) {
    if (!t) {
      const i = Math.max(0, ligneA(this.#positions, this.corps.scrollTop));
      const m = this.#instantCentre() ?? 0;
      for (let k = i; k < this.#lignes.length; k++) {
        const ts = this.tachesDe(this.#lignes[k].cle);
        if (ts.length) return ts.reduce((a, b) => (Math.abs(b.debut - m) < Math.abs(a.debut - m) ? b : a));
      }
      return null;
    }
    const ts = this.tachesDe(t.ligne);
    const j = ts.indexOf(t);
    if (action === 'precedente') return ts[j - 1] ?? null;
    if (action === 'suivante') return ts[j + 1] ?? null;
    const pas = action === 'dessus' ? -1 : 1;
    for (let k = this.#lignes.findIndex((l) => l.cle === t.ligne) + pas; k >= 0 && k < this.#lignes.length; k += pas) {
      const autres = this.tachesDe(this.#lignes[k].cle);
      if (autres.length) return autres.reduce((a, b) => (Math.abs(b.debut - t.debut) < Math.abs(a.debut - t.debut) ? b : a));
    }
    return null;
  }

  /** Fait défiler jusqu'à la barre si elle sort de la zone affichée. */
  #rendreVisible(t) {
    const c = this.corps;
    const i = this.#lignes.findIndex((l) => l.cle === t.ligne);
    const a = this.x(t.debut);
    const horsX = a < c.scrollLeft || a > c.scrollLeft + c.clientWidth - 20;
    const horsY = i >= 0 && (this.#positions[i] < c.scrollTop || this.#positions[i] + this.#hauteurs[i] > c.scrollTop + c.clientHeight);
    if (horsX || horsY) this.montrer(t);
  }

  #clavier(e) {
    if (e.target !== this.corps) return;
    const action = actionDe(e, 'planning_barre');
    if (!action) return;
    const t = this.selection && this.tachesDe(this.selection.ligne).includes(this.selection) ? this.selection : null;
    if (['precedente', 'suivante', 'dessus', 'dessous'].includes(action)) {
      e.preventDefault();
      const v = this.#voisine(t, action);
      if (v) { this.#selectionner(v); this.#rendreVisible(v); }
      return;
    }
    if (!t) return;
    e.preventDefault();
    if (action === 'ouvrir') { this.#o.actions.ouvrir?.(t); return; }
    if (action === 'menu') {
      if (!this.#o.actions.menu) return;
      const b = document.getElementById(this.#idBarre(t));
      const r = (b ?? this.corps).getBoundingClientRect();
      const ev = { clientX: r.left + 4, clientY: r.bottom, pageX: r.left + 4 + scrollX, pageY: r.bottom + scrollY, target: b ?? this.corps, preventDefault() {}, stopPropagation() {} };
      this.#o.actions.menu(ev, t, { ligne: this.#lignes.find((l) => l.cle === t.ligne), instant: t.debut });
      return;
    }
    if (this.#o.lecture) return;
    const d = ECHELLES[this.#o.echelle]?.minutes ?? 1440;
    const pas = this.#o.pas;
    const p = { avancer: [d, d, 'deplacer'], reculer: [-d, -d, 'deplacer'], allonger: [0, d, 'fin'], raccourcir: [0, -d, 'fin'] }[action];
    if (!p) return;
    const debut = arrondirAuPas(t.debut + p[0], pas);
    const fin = Math.max(debut + pas, p[2] === 'deplacer' ? t.fin + (debut - t.debut) : arrondirAuPas(t.fin + p[1], pas));
    this.#proposer({ tache: t, debut, fin, ligne: t.ligne, mode: p[2], copie: false });
  }

  /** Déplacement ou redimensionnement proposé (glisser ou clavier) : accepté par `actions.deplacer`, puis appliqué. */
  async #proposer(proposition) {
    let accepte = true;
    if (this.#o.actions.deplacer) accepte = await this.#o.actions.deplacer(proposition);
    if (accepte && !proposition.copie) this.majTache(proposition.tache, { debut: proposition.debut, fin: proposition.fin, ligne: proposition.ligne });
    else this.#programmer();
  }

  #progression(t) {
    const av = this.avancementBarre(t);
    return av == null ? '' : `<span class="vp-progression${av >= 100 ? ' complete' : ''}"><i style="width:${av}%"></i></span>`;
  }

  /** Bulle au survol d'une barre (immédiate, suit le pointeur ; jamais pendant un glisser). */
  #survol(e) {
    if (this.#glisser || e.buttons) { this.#cacherBulle(); return; }
    const t = this.#tacheDe(e.target);
    const html = t ? this.bulleBarre(t) : null;
    if (!html) { this.#cacherBulle(); return; }
    if (!this.bulle) {
      this.bulle = document.createElement('div');
      this.bulle.className = 'vp-bulle';
      document.body.append(this.bulle);
    }
    if (this.bulle.tache !== t) { this.bulle.innerHTML = html; this.bulle.tache = t; }
    this.bulle.hidden = false;
    const r = this.bulle.getBoundingClientRect();
    const x = e.clientX + 14 + r.width > window.innerWidth ? e.clientX - 14 - r.width : e.clientX + 14;
    const y = e.clientY + 16 + r.height > window.innerHeight ? e.clientY - 10 - r.height : e.clientY + 16;
    this.bulle.style.left = `${Math.max(4, x)}px`;
    this.bulle.style.top = `${Math.max(4, y)}px`;
  }

  #cacherBulle() {
    if (this.bulle) { this.bulle.hidden = true; this.bulle.tache = null; }
  }

  /** Retire la bulle du document (fermeture de la page). */
  detruire() { this.bulle?.remove(); this.bulle = null; }

  #tacheDe(el) {
    const b = el.closest?.('.vp-barre');
    if (!b) return null;
    const l = this.#lignes[Number(b.dataset.ligne)];
    return this.tachesDe(l?.cle).find((t) => String(t.cle) === b.dataset.cle) ?? null;
  }

  /** Ligne et instant sous le pointeur. */
  #point(e) {
    const r = this.plan.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    return { ligne: ligneA(this.#positions, y), instant: this.instantDe(x), x, y };
  }

  #selectionner(t) {
    this.selection = t;
    this.#o.actions.selection?.(t);
    this.#programmer();
  }

  #appui(e) {
    if (e.button !== 0) return;
    const b = e.target.closest('.vp-barre');
    const t = this.#tacheDe(e.target);
    if (!t) { if (this.selection) this.#selectionner(null); return; }
    this.#selectionner(t);
    if (this.#o.lecture) return;
    const p = this.#point(e);
    if (e.altKey && this.#o.actions.scinder) {
      this.#o.actions.scinder({ tache: t, instant: arrondirAuPas(p.instant, this.#o.pas) });
      return;
    }
    const r = b.getBoundingClientRect();
    const bord = 6;
    const mode = e.clientX - r.left < bord ? 'debut' : r.right - e.clientX < bord ? 'fin' : 'deplacer';
    // La tâche reste en place ; la surcouche (créée au premier mouvement) montre où elle ira.
    this.#glisser = { t, mode, depart: p, ligne: p.ligne, debut: t.debut, fin: t.fin, bouge: false, hauteur: b.offsetHeight, voie: b.offsetTop - this.#positions[p.ligne], couleur: t.couleur, contenu: b.innerHTML, classe: this.classeBarre(t) };
    try { this.corps.setPointerCapture(e.pointerId); } catch { /* pointeur simulé */ }
    const bouger = (ev) => this.#bouger(ev);
    const finir = () => {
      this.corps.removeEventListener('pointermove', bouger);
      this.corps.removeEventListener('pointerup', lacher);
      this.corps.removeEventListener('pointercancel', lacher);
      document.removeEventListener('keydown', echap, true);
    };
    const lacher = (ev) => { finir(); this.#lacher(ev); };
    // Échap (geste fixe) : abandon du glisser, la tâche ne bouge pas.
    const echap = (ev) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopPropagation();
      finir();
      const g = this.#glisser;
      this.#glisser = null;
      g?.surcouche?.remove();
      g?.etiquette?.remove();
    };
    document.addEventListener('keydown', echap, true);
    this.corps.addEventListener('pointermove', bouger);
    this.corps.addEventListener('pointerup', lacher);
    this.corps.addEventListener('pointercancel', lacher);
  }

  #bouger(e) {
    const g = this.#glisser;
    if (!g) return;
    const p = this.#point(e);
    if (!g.bouge && Math.abs(p.x - g.depart.x) < 3 && Math.abs(p.y - g.depart.y) < 3) return;
    if (!g.bouge) this.#creerSurcouche(g);
    g.bouge = true;
    // Position au pixel près (l'axe peut masquer des périodes), arrondie au pas ; aucun calcul de fin : en
    // déplacement, la longueur affichée est gardée ; le calcul est fait au lâcher.
    const dx = p.x - g.depart.x;
    const instant = (m, fin = false) => arrondirAuPas(this.instantDe(this.x(m) + dx, fin), this.#o.pas);
    const { t, mode } = g;
    let gauche;
    let largeur;
    if (mode === 'deplacer') {
      g.debut = instant(t.debut);
      g.fin = t.fin + (g.debut - t.debut);
      g.ligne = this.#lignes[p.ligne]?.ligneFixe ? g.depart.ligne : Math.max(0, p.ligne);
      gauche = this.x(g.debut);
      largeur = this.x(t.fin) - this.x(t.debut);
    } else {
      if (mode === 'debut') g.debut = Math.min(t.fin - this.#o.pas, instant(t.debut));
      else g.fin = Math.max(t.debut + this.#o.pas, instant(t.fin, true));
      gauche = this.x(g.debut);
      largeur = this.x(g.fin) - gauche;
    }
    g.copie = e.ctrlKey && mode === 'deplacer';
    // Même voie sur la ligne d'origine, première voie ailleurs.
    const top = this.#positions[g.ligne] + (g.ligne === g.depart.ligne ? g.voie : 3);
    Object.assign(g.surcouche.style, { left: `${gauche}px`, width: `${Math.max(3, largeur)}px`, top: `${top}px` });
    const date = (m) => formatJourHeure(depuisMinutes(m));
    const debut = texte('planning.vue.glisser_debut', { date: date(g.debut) });
    g.etiquette.textContent = mode === 'deplacer' ? `${g.copie ? `${icone('ajouter')} ${texte('planning.vue.glisser_copie')} · ` : ''}${debut}` : mode === 'debut' ? debut : texte('planning.vue.glisser_fin', { date: date(g.fin) });
    // Étiquette au-dessus de la surcouche, ou dessous en haut du planning.
    const dessous = top - this.corps.scrollTop < 24;
    g.etiquette.classList.toggle('dessous', dessous);
    Object.assign(g.etiquette.style, { left: `${Math.max(gauche, this.corps.scrollLeft + 2)}px`, top: `${dessous ? top + g.hauteur + 4 : top}px` });
  }

  /** Surcouche du glisser : contour de la future position et étiquette de l'instant, hors des barres redessinées. */
  #creerSurcouche(g) {
    const couche = this.plan.querySelector('.vp-surcouche');
    g.surcouche = document.createElement('div');
    g.surcouche.className = `vp-barre vp-projection ${g.classe}`;
    g.surcouche.style.height = `${g.hauteur}px`;
    if (g.couleur) g.surcouche.style.setProperty('--vp-couleur', g.couleur);
    g.surcouche.innerHTML = g.contenu;
    g.etiquette = document.createElement('div');
    g.etiquette.className = 'vp-projection-etiquette';
    couche.append(g.surcouche, g.etiquette);
  }

  async #lacher(e) {
    const g = this.#glisser;
    this.#glisser = null;
    if (!g) return;
    g.surcouche?.remove();
    g.etiquette?.remove();
    if (!g.bouge) return;
    const ligne = this.#lignes[g.ligne]?.cle ?? g.t.ligne;
    await this.#proposer({ tache: g.t, debut: g.debut, fin: g.fin, ligne, mode: g.mode, copie: e.ctrlKey && g.mode === 'deplacer' });
  }
}
