// @logibtp/document – module Document : moteur de document générique (classe mère) et outils associés.
export { MoteurDocument, calculerDocument, VERSION_MOTEUR, normaliserLibelle, TEXTES_DOCUMENT } from './moteur-document.js';
export { numeroter, lireFormat, formaterRang, lireDepart } from './numerotation.js';
export { comparerResultats, CHAMPS_DOCUMENT, CHAMPS_LIGNE } from './comparaison.js';
export { etatSolde } from './soldes.js';
export { positionInsertion, referenceAjout, parentEnfant } from './insertion.js';
export { unitesOptionnelles } from './options.js';
export { calculerEcheances, dateEcheance, lignesCondition, acompteCondition, montantRetenue, MODES_REGLEMENT } from './echeances.js';
export { regle, FAMILLES_REGLE, estFamilleAchat, envoiDistinct, etatAffiche, libelleValidationTiers } from './regles-type.js';
export { classesLignes, styleDeClasse, styleLigne, stylesLignes, normaliserStyle, erreursStyle, erreursStylesDocument, fusionnerStylesParDefaut, PROPRIETES_STYLE_LIGNE, STYLES_DEFAUT_LIGNE } from './styles-lignes.js';
export * from './zones-entete.js';
export * from './types.js';
export * from './codes.js';
