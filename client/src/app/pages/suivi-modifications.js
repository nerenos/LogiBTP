// Page de paramétrage faite de plusieurs sections, chacune avec son bouton d'enregistrement (T1223d, U-4) : une section
// est modifiée dès qu'un de ses champs change ou qu'une de ses lignes est ajoutée ou retirée ; elle ne l'est plus quand son
// enregistrement réussit. La page répond « modifiee » par ce suivi : le routeur demande alors avant de la quitter.

const BOUTONS_LIGNE = '[data-ajouter], [data-ajout], [data-retirer]';

/**
 * Suivi des modifications d'une page. `sections` : sélecteur des sections. Un champ sous `[data-hors-saisie]` (choix de ce
 * que la section affiche) ne compte pas. `enregistree()` : à appeler quand un enregistrement réussit, pour la section du
 * dernier bouton pressé.
 */
export class SuiviModifications {
  #modifiees = new Set();
  #derniere = null;

  constructor(racine, sections) {
    const section = (e) => e.target.closest?.(sections) ?? null;
    const noter = (e) => { if (section(e) && !e.target.closest('[data-hors-saisie]')) this.#modifiees.add(section(e)); };
    racine.addEventListener('input', noter);
    racine.addEventListener('change', noter);
    // En capture : la section se redessine au clic, son bouton n'est alors plus dans la page.
    racine.addEventListener('click', (e) => {
      if (!e.target.closest?.('button')) return;
      this.#derniere = section(e);
      if (e.target.closest(BOUTONS_LIGNE)) noter(e);
    }, true);
  }

  get modifiee() { return this.#modifiees.size > 0; }

  enregistree() { this.#modifiees.delete(this.#derniere); }
}
