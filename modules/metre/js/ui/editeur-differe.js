// Éditeur de scripts chargé à la demande : CodeMirror (≈ 1 Mo de code) n'est téléchargé et évalué qu'à la création
// du premier éditeur, pas au démarrage de l'application. Même interface que EditeurScript (editeur-script.js) ; les
// appels faits avant la fin du chargement sont rejoués dans l'ordre, et `valeur` rend d'ici là le dernier texte posé.

export class EditeurScriptDiffere {
  #reel = null;
  #file = [];
  #texte;

  constructor(conteneur, options = {}) {
    this.#texte = options.texte ?? '';
    /** Promesse de l'éditeur réel (tests, appelants qui doivent attendre). */
    this.pret = import('./editeur-script.js').then(({ EditeurScript }) => {
      this.#reel = new EditeurScript(conteneur, { ...options, texte: this.#texte });
      for (const f of this.#file.splice(0)) f(this.#reel);
      return this.#reel;
    });
  }

  #appeler(f) {
    if (this.#reel) f(this.#reel);
    else this.#file.push(f);
  }

  get valeur() { return this.#reel ? this.#reel.valeur : this.#texte; }

  get aLeFocus() { return this.#reel?.aLeFocus ?? false; }

  remplacer(texte) {
    if (this.#reel) this.#reel.remplacer(texte);
    else this.#texte = texte;
  }

  inserer(texte) { this.#appeler((e) => e.inserer(texte)); }

  insererModele(modele) { this.#appeler((e) => e.insererModele(modele)); }

  allerA(ligne, colonne = 1) { this.#appeler((e) => e.allerA(ligne, colonne)); }

  focusSaisie() { this.#appeler((e) => e.focusSaisie()); }

  focus() { this.#appeler((e) => e.focus()); }

  rafraichirDiagnostics() { this.#appeler((e) => e.rafraichirDiagnostics()); }

  detruire() { this.#appeler((e) => e.detruire()); }
}
