// @logibtp/socle/ui – composants d'interface réutilisables par tous les modules.
export * from './arbre.js';
export { GrilleArbre } from './grille.js';
export { Magasin } from './etat.js';
export { ListeDeroulante, AssistantFormule } from './liste-deroulante.js';
export { creerCombo, comboDepuisSelect, activerCombos } from './combo.js';
export { activerNomsChamps, nommerChamp, nomChampTableau } from './noms-champs.js';
export { boutonIcone, activerOnglets, activerArbre, activerLignesCliquables, terminerSaisie } from './clavier.js';
export { creerJetons, decouperJetons, ajouterJetons, retirerJeton } from './jetons.js';
export { champDate, activerDates } from './champ-date.js';
export { lireNombre, nombreSaisi, formatNombre, formatLibre, formatDate, formatDateHeure, formatHeure, formatJour, formatJourHeure, htmlSur, echapper, estHtml, decoderEntites, retirerMiseEnForme } from './format.js';
export { lirePreferences, ecrirePreferences, lireStockage, ecrireStockage } from './preferences.js';
export { magasinIdb } from './idb.js';
export { separateur } from './separateur.js';
export { telechargerFichier, telechargerCsv, celluleCsv } from './fichier.js';
export {
  actionDe, combinaison, estModificateur, libelleRaccourci, libelleTouches, touchesDe, configurerRaccourcis, declarerRaccourcis, catalogueRaccourcis,
  conflitsRaccourci, personnaliserRaccourci, reinitialiserRaccourcis, definirAideRaccourcis, ouvrirAideRaccourcis,
} from './raccourcis.js';
export { ouvrirMenuContextuel, fermerMenuContextuel } from './menu-contextuel.js';
export { basculerAideMemoire, fermerAideMemoire } from './aide-memoire.js';
export { editerLibelle } from './editeur-riche.js';
export { THEMES, appliquerTheme, DENSITES, appliquerDensite, densiteCompacte } from './theme.js';
export { ouvrirDialogue, confirmer, alerter, saisir, ouvrirModale, fermerModale } from './dialogue.js';
export { PadSignature, epaisseurTrait } from './signature.js';
export { notifier, titreNotification, corpsNotificationHtml, EVENEMENT_NOTIFICATION, DELAI_NOTIFICATION } from './notification.js';
export { hoteFlottant, afficherAuDessus, masquerDessus, suivreCouche } from './couche.js';
export { activerInfobulles, bulleHtml, positionBulle } from './infobulle.js';
export { activerTitresCourts, afficherTitres, ongletsDebordent } from './onglets.js';
export { suivreTraitement, boutonTraitement, ErreurTraitement, traitementActif, surChangementTraitements, marquerTraitementsActifs, libelleEtatTraitement, iconeEtatTraitement, etatTraitementHtml } from './suivi-traitement.js';
export { declarerComptes, nomCompte } from './comptes.js';
export { outillerTableau, correspond, valeurTri, comparerTri, triSuivant, boutonTriHtml, texteCompteur } from './outils-tableau.js';
