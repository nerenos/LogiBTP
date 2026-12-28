// Environnement d'affichage : onglet actif et panneaux ancrables (détail de la ligne, plan du document…).
// Trois zones autour de la grille (gauche, droite, bas), chacune redimensionnable ; plusieurs panneaux peuvent partager
// une zone (empilés). Chaque panneau a sa position, son état réduit et sa visibilité, gardés dans le navigateur.
import { texte, iconeHtml } from '@logibtp/socle/dictionnaire';
import { lirePreferences, ecrirePreferences, activerOnglets } from '@logibtp/socle/ui';

const POSITIONS = ['gauche', 'droite', 'bas'];
const ZONES = { gauche: 280, droite: 340, bas: 260 };
/** Fenêtre étroite : les panneaux de côté (620 px à deux) ne laissent plus la place de la grille (B1227B-M8). */
const FENETRE_ETROITE = '(max-width: 1280px)';
const DOCKS = { detail: { position: 'droite', reduit: false, visible: true }, plan: { position: 'gauche', reduit: false, visible: true } };

function lire(defauts) {
  const o = lirePreferences();
  const docks = {};
  for (const [id, defaut] of Object.entries({ ...DOCKS, ...defauts })) {
    // Ancienne préférence (un seul panneau, `dock`) reprise pour le détail.
    const ancien = id === 'detail' && o.dock && !o.docks ? { position: o.dock.position, reduit: o.dock.reduit } : {};
    const p = { ...defaut, ...ancien, ...o.docks?.[id] };
    if (!POSITIONS.includes(p.position)) p.position = defaut.position;
    docks[id] = p;
  }
  const zones = { ...ZONES, ...(o.dock && !o.zones ? { [o.dock.position]: o.dock.position === 'bas' ? o.dock.hauteur : o.dock.largeur } : {}), ...o.zones };
  return { onglet: typeof o.onglet === 'string' ? o.onglet : 'lignes', docks, zones };
}

const ecrire = (p) => ecrirePreferences({ onglet: p.onglet, docks: p.docks, zones: p.zones });

export class Disposition {
  /**
   * Panneaux : éléments `.dock[data-dock-id]` (boutons [data-dock] de position, [data-action="reduire"],
   * [data-action="fermer"]) ; zones : `[data-zone]` et séparateurs `[data-sep]` dans #vue-lignes. racine : conteneur de
   * la page (les éléments d'une page qui se ferme peuvent être encore présents dans le document). docks : état par
   * défaut des panneaux propres à la page ({ id: { position, reduit, visible } }).
   */
  constructor({ surOnglet, surDock = null, racine = document, docks = {} }) {
    this.racine = racine;
    this.p = lire(docks);
    this.surOnglet = surOnglet;
    this.surDock = surDock;
    // Fenêtre étroite : panneaux de côté repliés d'office, sans toucher aux préférences ; ceux que l'utilisateur ouvre le restent.
    this.ouverts = new Set();
    this.etroite = globalThis.matchMedia?.(FENETRE_ETROITE) ?? { matches: false };
    const suivre = () => { if (this.vue.isConnected) this.appliquer(); else this.etroite.removeEventListener('change', suivre); };
    this.etroite.addEventListener?.('change', suivre);
    // Onglets déclarés par les boutons [data-onglet-vue] ; chacun affiche la section #vue-<nom>.
    this.onglets = [...this.racine.querySelectorAll('[data-onglet-vue]')].map((b) => b.dataset.ongletVue);
    if (!this.onglets.includes(this.p.onglet)) this.p.onglet = 'lignes';
    this.vue = this.racine.querySelector('#vue-lignes');
    this.docks = new Map([...this.racine.querySelectorAll('.dock[data-dock-id]')].map((d) => [d.dataset.dockId, d]));
    this.racine.querySelectorAll('[data-onglet-vue]').forEach((b) => b.addEventListener('click', () => this.onglet(b.dataset.ongletVue)));
    for (const [id, dock] of this.docks) {
      this.p.docks[id] ??= { position: 'droite', reduit: false, visible: true };
      dock.querySelectorAll('[data-dock]').forEach((b) => b.addEventListener('click', () => this.positionner(id, b.dataset.dock)));
      dock.querySelector('[data-action="reduire"]')?.addEventListener('click', () => this.reduire(id, !this.estReduit(id)));
      dock.querySelector('[data-action="fermer"]')?.addEventListener('click', () => this.afficher(id, false));
    }
    this.vue.querySelectorAll('[data-sep]').forEach((s) => this.#separateur(s, s.dataset.sep));
    // Onglets au clavier (WCAG 2.1.1, 4.1.2) : tabindex itinérant, ← / → / Début / Fin, section affichée en tabpanel.
    const nav = this.racine.querySelector('[data-onglet-vue]')?.parentElement;
    if (nav) activerOnglets(nav, { selecteur: '[data-onglet-vue]', panneau: () => this.racine.querySelector(`#vue-${this.p.onglet}`) });
    this.appliquer();
  }

  /** Panneau replié : par l'utilisateur, ou d'office sur le côté d'une fenêtre étroite. */
  estReduit(id) {
    const d = this.p.docks[id];
    return d.reduit || (this.etroite.matches && d.position !== 'bas' && !this.ouverts.has(id));
  }

  /** Panneaux visibles d'une zone, dans l'ordre du document. */
  dansZone(zone) { return [...this.docks.keys()].filter((id) => this.p.docks[id].visible && this.p.docks[id].position === zone); }

  appliquer() {
    const { onglet, docks, zones } = this.p;
    this.racine.querySelectorAll('[data-onglet-vue]').forEach((b) => {
      const actif = b.dataset.ongletVue === onglet;
      b.classList.toggle('actif', actif);
      b.setAttribute('aria-selected', String(actif));
    });
    for (const nom of this.onglets) {
      const section = this.racine.querySelector(`#vue-${nom}`);
      if (section) section.hidden = nom !== onglet;
    }
    for (const zone of POSITIONS) {
      const conteneur = this.vue.querySelector(`[data-zone="${zone}"]`);
      const ids = this.dansZone(zone);
      for (const id of ids) if (this.docks.get(id).parentElement !== conteneur) conteneur.append(this.docks.get(id));
      const reduite = ids.length > 0 && ids.every((id) => this.estReduit(id));
      const taille = !ids.length ? '0px' : reduite ? (zone === 'bas' ? '2.2rem' : '2.4rem') : `${zones[zone]}px`;
      this.vue.style.setProperty(`--zone-${zone}`, taille);
      this.vue.style.setProperty(`--sep-${zone}`, ids.length ? '6px' : '0px');
      conteneur.hidden = !ids.length;
      conteneur.classList.toggle('zone-reduite', reduite);
      this.vue.querySelector(`[data-sep="${zone}"]`).hidden = !ids.length;
    }
    for (const [id, dock] of this.docks) {
      const d = docks[id];
      dock.hidden = !d.visible;
      dock.classList.toggle('dock-reduit', this.estReduit(id));
      dock.querySelectorAll('[data-dock]').forEach((b) => {
        b.classList.toggle('actif', b.dataset.dock === d.position);
        b.setAttribute('aria-pressed', String(b.dataset.dock === d.position));
      });
      const bouton = dock.querySelector('[data-action="reduire"]');
      if (bouton) {
        bouton.innerHTML = iconeHtml(this.estReduit(id) ? 'document_agrandir' : 'document_reduire');
        bouton.title = texte(this.estReduit(id) ? 'document.disposition.agrandir' : 'document.disposition.reduire');
        bouton.setAttribute('aria-label', bouton.title);
      }
    }
    this.racine.querySelectorAll('[data-basculer-dock]').forEach((b) => {
      const visible = Boolean(docks[b.dataset.basculerDock]?.visible);
      b.classList.toggle('actif', visible);
      b.setAttribute('aria-pressed', String(visible));
    });
  }

  onglet(nom) {
    this.p.onglet = this.onglets.includes(nom) ? nom : 'lignes';
    ecrire(this.p);
    this.appliquer();
    this.surOnglet?.(this.p.onglet);
  }

  /**
   * Onglets sans objet pour la pièce ouverte ({ nom: masqué }) ; l'onglet gardé d'une autre pièce peut en être un :
   * l'entête s'affiche alors, sans changer la préférence (B1227B-M3).
   */
  masquerOnglets(masques) {
    for (const [nom, masque] of Object.entries(masques)) {
      const bouton = this.racine.querySelector(`[data-onglet-vue="${nom}"]`);
      if (bouton) bouton.hidden = masque;
    }
    if (!masques[this.p.onglet]) return;
    this.p.onglet = this.onglets.includes('entete') ? 'entete' : 'lignes';
    this.appliquer();
    this.surOnglet?.(this.p.onglet);
  }

  positionner(id, position) {
    Object.assign(this.p.docks[id], { position, reduit: false, visible: true });
    this.ouverts.add(id);
    ecrire(this.p);
    this.appliquer();
  }

  reduire(id, reduit) {
    this.#replier(id, reduit);
    ecrire(this.p);
    this.appliquer();
  }

  /** Fenêtre étroite : replier un panneau de côté n'est pas une préférence, il se rouvre dans une grande fenêtre. */
  #replier(id, reduit) {
    if (reduit) this.ouverts.delete(id); else this.ouverts.add(id);
    if (!reduit || !this.etroite.matches || this.p.docks[id].position === 'bas') this.p.docks[id].reduit = reduit;
  }

  /** Panneau affiché ou fermé (bouton de la barre [data-basculer-dock], croix du panneau). */
  afficher(id, visible = !this.p.docks[id].visible) {
    Object.assign(this.p.docks[id], { visible, reduit: false });
    this.ouverts.add(id);
    ecrire(this.p);
    this.appliquer();
    this.surDock?.(id, visible);
  }

  /** Redimensionnement d'une zone par glisser (Pointer Events) : largeur à gauche ou à droite, hauteur en bas. */
  #separateur(sep, zone) {
    sep.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      sep.setPointerCapture(e.pointerId);
      for (const id of this.dansZone(zone)) this.#replier(id, false);
      this.appliquer();
      const rect = this.vue.getBoundingClientRect();
      document.body.classList.add('redimensionnement');
      const bouger = (ev) => {
        const z = this.p.zones;
        if (zone === 'bas') z.bas = Math.round(Math.min(Math.max(rect.bottom - ev.clientY, 120), rect.height * 0.8));
        else if (zone === 'droite') z.droite = Math.round(Math.min(Math.max(rect.right - ev.clientX, 180), rect.width * 0.6));
        else z.gauche = Math.round(Math.min(Math.max(ev.clientX - rect.left, 180), rect.width * 0.6));
        this.appliquer();
      };
      const finir = () => {
        sep.removeEventListener('pointermove', bouger);
        sep.removeEventListener('pointerup', finir);
        sep.removeEventListener('pointercancel', finir);
        document.body.classList.remove('redimensionnement');
        ecrire(this.p);
      };
      sep.addEventListener('pointermove', bouger);
      sep.addEventListener('pointerup', finir);
      sep.addEventListener('pointercancel', finir);
    });
    // Double-clic sur le séparateur : réduire ou agrandir les panneaux de la zone.
    sep.addEventListener('dblclick', () => {
      const ids = this.dansZone(zone);
      const reduit = !ids.every((id) => this.estReduit(id));
      for (const id of ids) this.#replier(id, reduit);
      ecrire(this.p);
      this.appliquer();
    });
  }
}
