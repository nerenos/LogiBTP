import { creerCombo } from '@logibtp/socle/ui';

/**
 * Combo du terrain dont les propositions se lisent sur le serveur : utilisable aussitôt (recherche à la frappe), ses
 * propositions de départ arrivent ensuite, sauf si une recherche a commencé ou si la zone a reçu un autre combo.
 * chercher(texte) : promesse d'options ; changer(valeur, option) : choix (valeur '' : aucun). Renvoie le combo courant par `combo()`.
 */
export function poserComboRecherche(zone, chercher, { changer = () => {}, valeur = '', options = [], titre = '' } = {}) {
  let courant = null;
  const poser = (propositions) => {
    const c = creerCombo({ options: propositions, valeur, vide: true, titre, rechercher: chercher });
    c.addEventListener('change', () => changer(c.valeurCombo));
    zone.replaceChildren(c);
    courant = c;
  };
  poser(options);
  const initial = courant;
  const manquantes = (lues) => options.filter((o) => !lues.some((l) => l.valeur === o.valeur));
  chercher('').then((lues) => {
    const libre = zone.contains(initial) && document.activeElement !== initial && String(initial.valeurCombo) === String(valeur);
    if (libre) poser([...manquantes(lues), ...lues]);
  }).catch(() => { /* sans réseau : propositions de départ */ });
  return { combo: () => courant };
}
