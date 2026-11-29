import { texte } from '@logibtp/socle/dictionnaire';

// Modèles insérés par l'éditeur de scripts (structures du langage, appels de fonction) : à part de editeur-script.js
// pour que le panneau du métré les affiche sans charger CodeMirror (chargé à la demande : editeur-differe.js).

/** Structures du langage insérées comme modèles à compléter (Tab : champ suivant). */
export const STRUCTURES = [
  { get libelle() { return texte('metre.editeur.structures.si'); }, modele: 'Si ${condition} alors\n\t${}\nFin' },
  { get libelle() { return texte('metre.editeur.structures.si_sinon'); }, modele: 'Si ${condition} alors\n\t${}\nSinon\n\t${}\nFin' },
  { get libelle() { return texte('metre.editeur.structures.sinonsi'); }, modele: 'SinonSi ${condition} alors\n\t${}' },
  { get libelle() { return texte('metre.editeur.structures.pour'); }, modele: 'Pour ${i} = ${début} à ${fin}\n\t${}\nFin' },
  { get libelle() { return texte('metre.editeur.structures.pour_pas'); }, modele: 'Pour ${i} = ${début} à ${fin} pas ${pas}\n\t${}\nFin' },
  { get libelle() { return texte('metre.editeur.structures.sortir'); }, modele: 'Sortir' },
  { get libelle() { return texte('metre.editeur.structures.continuer'); }, modele: 'Continuer' },
  { get libelle() { return texte('metre.editeur.structures.numerique'); }, modele: '${Nom} est un numérique = ${valeur}' },
  { get libelle() { return texte('metre.editeur.structures.chaine'); }, modele: '${Nom} est une chaîne = "${texte}"' },
  { get libelle() { return texte('metre.editeur.structures.booleen'); }, modele: '${Nom} est un booléen = ${Vrai}' },
  { get libelle() { return texte('metre.editeur.structures.locale'); }, modele: 'local ${Nom} est un numérique = ${valeur}' },
  { get libelle() { return texte('metre.editeur.structures.renvoyer'); }, modele: 'Renvoyer ${quantité}' },
  { get libelle() { return texte('metre.editeur.structures.commentaire'); }, modele: '// ${}' },
];

/** Modèle d'appel d'une fonction depuis sa signature : Arrondi(x; décimales) → Arrondi(${x}; ${décimales}). */
export function modeleFonction(f) {
  const m = /^([^(]+)\((.*)\)$/.exec(f.signature);
  if (!m) return f.signature;
  const args = m[2].split(';').map((a) => a.trim()).filter((a) => a && a !== '…');
  return `${m[1]}(${args.map((a) => `\${${a}}`).join('; ')})`;
}
