import { texte } from '@logibtp/socle/dictionnaire';
import { Dec, arrondir, ErreurCalcul } from '@logibtp/socle';
import { MAX_DECIMAL } from './lexeur.js';

// Fonctions du langage de script (réplique de Script/Fonctions.cs). Clé : nom normalisé (minuscules sans
// accents). Valeurs typées : { t: 'N', v: Dec } | { t: 'C', v: string } | { t: 'B', v: boolean }.
// Un hôte ajoute ses fonctions par l'option `fonctions` de analyserScript / executerScript.

export const N = (v) => ({ t: 'N', v });
export const C = (v) => ({ t: 'C', v });
export const B = (v) => ({ t: 'B', v });

/** Valeur numérique d'un argument, sinon erreur TYPE. */
export function nombre(valeur, quoi) {
  if (valeur.t !== 'N') throw new ErreurCalcul('TYPE', texte('metre.script.argument_numerique', { quoi }));
  return valeur.v;
}

/** Nombre entier d'un argument (nombre de décimales, exposant), sinon erreur ARGUMENTS. */
function entier(valeur, quoi, min, max) {
  const v = nombre(valeur, quoi);
  if (!v.isInteger() || v.lt(min) || v.gt(max)) throw new ErreurCalcul('ARGUMENTS', texte('metre.script.argument_entier', { quoi, min, max }));
  return v.toNumber();
}

const radians = (degres) => degres.toNumber() * Math.PI / 180;
const trigo = (v) => arrondir(new Dec(v), 10);

const unNombre = (nom, f) => (args) => N(f(nombre(args[0], nom)));

export const FONCTIONS = {
  entiersuperieur: {
    min: 1, max: 1, signature: 'EntierSupérieur(x)', get description() { return texte('metre.fonctions.descriptions.entiersuperieur'); },
    appliquer: unNombre('EntierSupérieur', (x) => x.ceil()),
  },
  entierinferieur: {
    min: 1, max: 1, signature: 'EntierInférieur(x)', get description() { return texte('metre.fonctions.descriptions.entierinferieur'); },
    appliquer: unNombre('EntierInférieur', (x) => x.floor()),
  },
  arrondi: {
    min: 1, max: 2, signature: 'Arrondi(x; décimales)', get description() { return texte('metre.fonctions.descriptions.arrondi'); },
    appliquer: (args) => N(arrondir(nombre(args[0], 'Arrondi'), args[1] ? entier(args[1], texte('metre.fonctions.argument_decimales', { fonction: 'Arrondi' }), 0, 10) : 0)),
  },
  tronque: {
    min: 1, max: 2, signature: 'Tronque(x; décimales)', get description() { return texte('metre.fonctions.descriptions.tronque'); },
    appliquer: (args) => N(nombre(args[0], 'Tronque').toDecimalPlaces(args[1] ? entier(args[1], texte('metre.fonctions.argument_decimales', { fonction: 'Tronque' }), 0, 10) : 0, Dec.ROUND_DOWN)),
  },
  min: {
    min: 1, max: null, signature: 'Min(a; b; …)', get description() { return texte('metre.fonctions.descriptions.min'); },
    appliquer: (args) => N(args.map((a) => nombre(a, 'Min')).reduce((m, x) => (x.lt(m) ? x : m))),
  },
  max: {
    min: 1, max: null, signature: 'Max(a; b; …)', get description() { return texte('metre.fonctions.descriptions.max'); },
    appliquer: (args) => N(args.map((a) => nombre(a, 'Max')).reduce((m, x) => (x.gt(m) ? x : m))),
  },
  abs: {
    min: 1, max: 1, signature: 'Abs(x)', get description() { return texte('metre.fonctions.descriptions.abs'); },
    appliquer: unNombre('Abs', (x) => x.abs()),
  },
  racine: {
    min: 1, max: 1, signature: 'Racine(x)', get description() { return texte('metre.fonctions.descriptions.racine'); },
    appliquer: unNombre('Racine', (x) => {
      if (x.isNeg() && !x.isZero()) throw new ErreurCalcul('RACINE_NEGATIVE', 'Racine d\'un nombre négatif');
      return x.sqrt();
    }),
  },
  puissance: {
    min: 2, max: 2, signature: 'Puissance(x; n)', get description() { return texte('metre.fonctions.descriptions.puissance'); },
    appliquer: (args) => {
      const x = nombre(args[0], 'Puissance');
      const n = entier(args[1], texte('metre.fonctions.argument_exposant', { fonction: 'Puissance' }), -100, 100);
      if (x.isZero() && n < 0) throw new ErreurCalcul('DIVISION_ZERO', texte('metre.script.division_zero'));
      let r = new Dec(1);
      for (let k = 0; k < Math.abs(n); k++) r = r.times(x);
      // Limites du decimal C# : dépassement au-delà de sa plus grande valeur, inverse d'une puissance devenue nulle.
      if (r.abs().gt(MAX_DECIMAL) || (n < 0 && r.abs().lt('1e-28'))) throw new ErreurCalcul('DEPASSEMENT', texte('metre.script.trop_grande'));
      return N(n < 0 ? new Dec(1).div(r) : r);
    },
  },
  // Trigonométrie en degrés (comme MDE) : calcul en double, résultat arrondi à 10 décimales (parité avec le C#).
  cosinus: {
    min: 1, max: 1, signature: 'Cosinus(angle)', get description() { return texte('metre.fonctions.descriptions.cosinus'); },
    appliquer: unNombre('Cosinus', (a) => trigo(Math.cos(radians(a)))),
  },
  sinus: {
    min: 1, max: 1, signature: 'Sinus(angle)', get description() { return texte('metre.fonctions.descriptions.sinus'); },
    appliquer: unNombre('Sinus', (a) => trigo(Math.sin(radians(a)))),
  },
  tangente: {
    min: 1, max: 1, signature: 'Tangente(angle)', get description() { return texte('metre.fonctions.descriptions.tangente'); },
    appliquer: unNombre('Tangente', (a) => {
      if (trigo(Math.cos(radians(a))).isZero()) throw new ErreurCalcul('DIVISION_ZERO', texte('metre.script.division_zero'));
      return trigo(Math.tan(radians(a)));
    }),
  },
  arctangente: {
    min: 1, max: 1, signature: 'ArcTangente(x)', get description() { return texte('metre.fonctions.descriptions.arctangente'); },
    appliquer: unNombre('ArcTangente', (x) => trigo(Math.atan(x.toNumber()) * 180 / Math.PI)),
  },
  taille: {
    min: 1, max: 1, signature: 'Taille(chaîne)', get description() { return texte('metre.fonctions.descriptions.taille'); },
    appliquer: (args) => {
      if (args[0].t !== 'C') throw new ErreurCalcul('TYPE', texte('metre.fonctions.taille_chaine'));
      return N(new Dec(args[0].v.length));
    },
  },
};
