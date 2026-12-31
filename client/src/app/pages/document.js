import { texte, texteHtml, icone, iconeHtml, pluriel, nouveau } from '@logibtp/socle/dictionnaire';
import { urlDocument, TYPE_FICHE, TYPE_DOCUMENT, TYPES_AVANCEMENT_MARCHE, TYPES_SOUS_TRAITABLES, MODULE_FACULTATIF, SUJET_FENETRE, CHAMPS_ERREUR_DOCUMENT, MODELE_EDITION, AVERTISSEMENT_GESTION, PASTILLES_ETAT_DOCUMENT, ETAT_EMISSION_FE } from '../codes.js';
import { FAMILLE_DOCUMENT, STATUT_DOCUMENT, STATUTS_HORS_VIGUEUR, TYPE_AVANCEMENT, estFamilleAchat, envoiDistinct, etatAffiche, libelleValidationTiers, montantRetenue, referenceAjout, MODE_PIED } from '@logibtp/document';
import { PageBase } from '@logibtp/navigation';
import { ExplorateurGed } from '@logibtp/ged/ui';
import { ArborescenceBtp } from '../ged/arborescence.js';
import { activerTitresCourts, echapper, formatNombre, formatDateHeure, actionDe, libelleRaccourci, ouvrirMenuContextuel, basculerAideMemoire, fermerAideMemoire, confirmer, ouvrirDialogue, ouvrirModale, saisir, separateur as separateurZones, lirePreferences, ecrirePreferences } from '@logibtp/socle/ui';
import { D, aujourdhui, texteDate, ACTION_DROIT } from '@logibtp/socle';
import { ONGLETS_DOCUMENT } from '../raccourcis.js';
import { Disposition, GestionVuesDocument, PlanDocument, RechercheLignes, NotificationsDocument } from '@logibtp/document/ui';
import { PanneauMetre, messagesMetres } from '@logibtp/metre/ui';
import { TL, VERSION_MOTEUR, controleClientEntete, controlesSaisie, controlesValidation, LIBELLES_CONTROLE_SAISIE, modeOuvrage } from '../../calcul/index.js';
import { api } from '../api.js';
import { lireAttente, ecrireAttente, retirerAttente, marquerAttente, estHorsLigne, ETATS_ATTENTE, urlAttente, ETAT_ATTENTE } from '../hors-ligne/attente.js';
import { envoyerDocument, SUJET_ATTENTE } from '../hors-ligne/synchro.js';
import { appliquerReponse } from '../documents/reponse.js';
import { sousTraiter } from '../sous-traitance/sous-traiter.js';
import { EditeurDevisBtp, DictionnaireBtp } from '../editeur-btp.js';
import { PanneauxBtp, individusStructure } from '../panneaux-btp.js';
import { AnalyseCoefficients } from '../analyse-coefs.js';
import { messagesFrais } from '../frais-annexes.js';
import { EnvoiBibliotheque } from '../bibliotheque/envoi.js';
import { AppelBibliotheque } from '../bibliotheque/appel.js';
import { completerRattachement, rattachementDemande, creerFicheCodeLibre, codePrevisionnel } from '../structure/structure.js';
import { creerDepuisMarche } from '../structure/document-marche.js';
import { proposerMarche, creationDifferee } from '../structure/marche-commande.js';
import { transformerDocument } from '../documents/transformation.js';
import { resumeReceptions } from '../documents/receptions.js';
import { actionsSolde, soldable, solderCommande } from '../documents/solde-commande.js';
import { rendreLitige, contester, leverLitige } from '../documents/litige.js';
import { confirmerAvertissements, complementEnvoiDiffere, lignesSansPrix, resumeValidationAchat, resumeValidationOrdre, nomTiersAchat, resumeValidationAvancement, acompteDeduit, depassementsServeur } from '../documents/avertissements.js';
import { afficherAccesRefuse } from './acces-refuse.js';
import { margeAffichee } from '../documents/marge-affichee.js';
import { montantsVenteMasques } from '../documents/montants-vente.js';
import { etatNouvelIndice, etatValidation, peutValider, proposerDemandeApresRefus, refuserBrouillon, rendreValidationDemandee, urlDemandeValidation, demanderNouvelIndice } from '../documents/demande-validation.js';
import { proposerMarcheSousTraitance } from '../structure/marche-sous-traitance.js';
import { choisirSources } from '../documents/sources.js';
import { choisirTiersMultiples, relationsFonction } from '../annuaire/choix.js';

/** Types alimentés par d'autres documents (ajout de sources en brouillon) ; types créés depuis un marché. */
const TYPES_SOURCES = /_(RECEPTION|FACTURE|FACTURE_AVT|SITUATION|PRODUCTION|AVOIR)$/;
// Situations de travaux et de production : colonnes croisées et préchargement de l'une par l'autre (§ 4.12, R8).
const TYPES_CROISES = [TYPE_AVANCEMENT.SITUATION, TYPE_AVANCEMENT.PRODUCTION];
const MARCHE_TYPES = [TYPE_DOCUMENT.V_RECEPTION, TYPE_DOCUMENT.V_SITUATION, TYPE_DOCUMENT.V_PRODUCTION, TYPE_DOCUMENT.V_FACTURE_AVT];
import { statutsAffiches, versionRemplacee, confirmerVersionRemplacee, rendreMentionEnvoi } from '../documents/indices.js';
import { afficherTracabilite } from '../documents/tracabilite.js';
import { creeeParAgent, pastillePieceHtml } from '../agents/origines.js';
import { etatDemandeAgent, demanderPourElement } from '../agents/demander.js';
import { TYPE_PARAMETRE_RECETTE } from '@logibtp/mcp';
import { saisieRestauree, TABLES_RESTAUREES } from '../documents/restauration.js';
import { afficherReglements } from '../documents/reglements-document.js';
import { ouvrirImport, creerDepuisImport, rendreBandeauImport, tracabiliteImport } from '../import/devis-a-verifier.js';
import { formatImport } from '../import/formats.js';
import { PanneauSuivi } from '../crm/panneau-suivi.js';
import { voisins } from '../suite-liste.js';
import { afficherChronologieDocument, ongletChronologieVisible, requeteFluxPiece, NOEUD_FE } from '../documents/chronologie-document.js';
import { rendreCompletudeFe, marquerEmiseFe } from '../documents/completude-fe.js';
import { rendreCopieDe } from '../documents/copie-de.js';
import { rendreEnvoiFe } from '../documents/envoi-fe.js';
import { notesLignePrix } from '../documents/aides-lignes.js';
import { activerDepotFactures, TYPES_DEPOT_FACTURE } from '../facture-electronique/depot-facture.js';
import { apiFe } from '../facture-electronique/api-fe.js';

// Document (devis, facture…) dans l'éditeur du cœur, toujours lu dans la base : /document/<id>,
// /document/nouveau?type=<code>, /document/import?jeton=<jeton> (devis importé à vérifier avant sa création, ouvert
// par la page d'import).

/** Barre et zones de la page (textes et icônes lus dans le dictionnaire). */
const enteteDock = (titre, fermer = '') => `
        <header class="dock-entete">
          <span class="dock-titre">${titre}</span>
          <div class="dock-boutons">
            <button type="button" data-dock="gauche" aria-pressed="false" title="${texteHtml('document_btp.page.dock.gauche')}" aria-label="${texteHtml('document_btp.page.dock.gauche')}">${iconeHtml('document_btp_ancrer_gauche')}</button>
            <button type="button" data-dock="bas" aria-pressed="false" title="${texteHtml('document_btp.page.dock.bas')}" aria-label="${texteHtml('document_btp.page.dock.bas')}">${iconeHtml('document_btp_ancrer_bas')}</button>
            <button type="button" data-dock="droite" aria-pressed="false" title="${texteHtml('document_btp.page.dock.droite')}" aria-label="${texteHtml('document_btp.page.dock.droite')}">${iconeHtml('document_btp_ancrer_droite')}</button>
            <button type="button" data-action="reduire" title="${texteHtml('document_btp.page.dock.reduire')}" aria-label="${texteHtml('document_btp.page.dock.reduire')}">${iconeHtml('document_reduire')}</button>
            ${fermer ? `<button type="button" data-action="fermer" title="${fermer}" aria-label="${fermer}">${iconeHtml('retirer')}</button>` : ''}
          </div>
        </header>`;
const separateur = (cote) => `<div class="separateur" data-sep="${cote}" title="${texteHtml('document_btp.page.separateur')}"></div>`;

const gabarit = () => `
  <div class="document-barre barre-outils" role="toolbar">
    <nav class="onglets" role="tablist">
      <button role="tab" data-onglet-vue="entete" title="${texteHtml('document_btp.page.onglets.entete_aide', { raccourci: libelleRaccourci('ongletEntete', 'document') })}">${texteHtml('document_btp.page.onglets.entete')}</button>
      <button role="tab" data-onglet-vue="reglements" data-titre="${texteHtml('document_btp.page.onglets.reglements')}" data-court="${texteHtml('document_btp.page.onglets.reglements_court')}" data-aide="${texteHtml('document_btp.page.onglets.reglements_aide', { raccourci: libelleRaccourci('ongletReglements', 'document') })}" title="${texteHtml('document_btp.page.onglets.reglements_aide', { raccourci: libelleRaccourci('ongletReglements', 'document') })}">${texteHtml('document_btp.page.onglets.reglements')}</button>
      <button role="tab" data-onglet-vue="lignes" title="${texteHtml('document_btp.page.onglets.lignes_aide', { raccourci: libelleRaccourci('ongletLignes', 'document') })}">${texteHtml('document_btp.page.onglets.lignes')}</button>
      <button role="tab" data-onglet-vue="analyse" title="${texteHtml('document_btp.page.onglets.analyse_aide', { raccourci: libelleRaccourci('ongletAnalyse', 'document') })}" aria-label="${texteHtml('document_btp.page.onglets.analyse_aide', { raccourci: libelleRaccourci('ongletAnalyse', 'document') })}">${iconeHtml('document_btp_analyse')}</button>
      <button role="tab" data-onglet-vue="pieces" title="${texteHtml('document_btp.page.onglets.pieces_aide', { raccourci: libelleRaccourci('ongletPieces', 'document') })}" aria-label="${texteHtml('document_btp.page.onglets.pieces_aide', { raccourci: libelleRaccourci('ongletPieces', 'document') })}">${iconeHtml('navigation_btp_ged')}</button>
      <button role="tab" data-onglet-vue="suivi" title="${texteHtml('document_btp.page.onglets.suivi_aide', { raccourci: libelleRaccourci('ongletSuivi', 'document') })}" aria-label="${texteHtml('document_btp.page.onglets.suivi_aide', { raccourci: libelleRaccourci('ongletSuivi', 'document') })}">${iconeHtml('document_btp_suivi')}</button>
      <button role="tab" data-onglet-vue="chronologie" hidden title="${texteHtml('document_btp.page.onglets.chronologie_aide', { raccourci: libelleRaccourci('ongletChronologie', 'document') })}" aria-label="${texteHtml('document_btp.page.onglets.chronologie_aide', { raccourci: libelleRaccourci('ongletChronologie', 'document') })}">${iconeHtml('document_btp_chronologie')}</button>
      <button role="tab" data-onglet-vue="options" title="${texteHtml('document_btp.page.onglets.options_aide', { raccourci: libelleRaccourci('ongletOptions', 'document') })}" aria-label="${texteHtml('document_btp.page.onglets.options_aide', { raccourci: libelleRaccourci('ongletOptions', 'document') })}">${iconeHtml('document_btp_options')}</button>
    </nav>
    <div class="groupe groupe-outils">
      <button data-action="annuler" title="${texteHtml('document_btp.page.annuler')}">${iconeHtml('document_btp_annuler')}</button>
      <button data-action="retablir" title="${texteHtml('document_btp.page.retablir')}">${iconeHtml('document_btp_retablir')}</button>
      <button data-action="bibliotheque" title="${texteHtml('document_btp.page.bibliotheque_aide')}">${iconeHtml('document_textes')} ${texteHtml('document_btp.page.bibliotheque')}</button>
      <button data-action="metre-document" title="${texteHtml('document_btp.page.metre_document_aide')}">${iconeHtml('document_btp_metre')} ${texteHtml('document_btp.page.metre_document')}</button>
      <button data-action="precedent" hidden>${iconeHtml('precedent')}</button>
      <button data-action="suivant" hidden>${iconeHtml('suivant')}</button>
    </div>
    <span class="groupe groupe-outils" data-vues></span>
    <span class="groupe groupe-outils"><button type="button" data-basculer-dock="plan" aria-pressed="false" title="${texteHtml('document_btp.page.plan_aide')}">${iconeHtml('document_btp_plan')} ${texteHtml('document_btp.page.plan')}</button>
      <button type="button" data-basculer-dock="notifications" aria-pressed="false" class="compteur-notifications" title="${texteHtml('document_btp.page.notifications_aide')}">${iconeHtml('avertissement')} 0</button>
      <button data-action="rechercher" title="${texteHtml('document_btp.page.rechercher')}">${iconeHtml('rechercher')}</button></span>
    <!-- Calé à droite : Enregistrer (clic) et ses suites dans le menu ▾, puis Aperçu, Envoyer, Fermer en icônes. -->
    <div class="groupe groupe-outils barre-droite">
      <span class="bouton-menu bouton-menu-superchamps">
        <button data-action="enregistrer" class="principal" title="${texteHtml('document_btp.page.enregistrer_aide')}">${texteHtml('document_btp.page.enregistrer')}</button><button type="button" class="principal bouton-menu-fleche" data-ouvrir-actions title="${texteHtml('document_btp.page.actions_aide')}" aria-label="${texteHtml('document_btp.page.actions_libelle')}" aria-haspopup="menu">${iconeHtml('replier')}</button>
        <div class="menu-deroulant-contenu menu-actions-document" role="menu" data-menu-actions hidden>
        <button role="menuitem" class="mo-ligne" data-action="valider" title="${texteHtml('document_btp.page.actions.valider_aide')}">${texteHtml('document_btp.page.actions.valider')}</button>
        <button role="menuitem" class="mo-ligne" data-action="demander-validation" title="${texteHtml('document_btp.page.actions.demander_validation_aide')}" hidden>${texteHtml('document_btp.page.actions.demander_validation', { icone: icone('document_btp_demander_validation') })}</button>
        <button role="menuitem" class="mo-ligne" data-action="envoyer" title="${texteHtml('document_btp.page.actions.envoyer_aide')}" hidden>${texteHtml('document_btp.page.actions.envoyer')}</button>
        <button role="menuitem" class="mo-ligne" data-action="valider-tiers" title="${texteHtml('document_btp.page.actions.valider_tiers_aide')}" hidden>${texteHtml('document_btp.page.actions.valider_tiers')}</button>
        <button role="menuitem" class="mo-ligne" data-action="rejeter" title="${texteHtml('document_btp.page.actions.rejeter_aide')}" hidden>${texteHtml('document_btp.page.actions.rejeter')}</button>
        <button role="menuitem" class="mo-ligne" data-action="numero" title="${texteHtml('document_btp.page.actions.numero_aide')}" hidden>${texteHtml('document_btp.page.actions.numero')}</button>
        <button role="menuitem" class="mo-ligne" data-action="devalider" title="${texteHtml('document_btp.page.actions.devalider_aide')}" hidden>${texteHtml('document_btp.page.actions.devalider')}</button>
        <button role="menuitem" class="mo-ligne" data-action="demander-indice" hidden>${texteHtml('document_btp.page.actions.demander_indice', { icone: icone('document_btp_demander_validation') })}</button>
        <button role="menuitem" class="mo-ligne" data-action="transformer" title="${texteHtml('document_btp.page.actions.transformer_aide')}">${texteHtml('document_btp.page.actions.transformer')}</button>
        <button role="menuitem" class="mo-ligne" data-action="clore" title="${texteHtml('document_btp.page.actions.clore_aide')}" hidden>${texteHtml('document_btp.page.actions.clore', { icone: icone('document_btp_clore') })}</button>
        <button role="menuitem" class="mo-ligne" data-action="litige" hidden>${texteHtml('document_btp.litige.contester')}</button>
        <button role="menuitem" class="mo-ligne" data-action="lever-litige" hidden>${texteHtml('document_btp.litige.lever')}</button>
        <button role="menuitem" class="mo-ligne" data-action="annuler-avoir" title="${texteHtml('document_btp.page.actions.annuler_avoir_aide')}" hidden>${texteHtml('document_btp.page.actions.annuler_avoir')}</button>
        <button role="menuitem" class="mo-ligne" data-action="consultation" title="${texteHtml('document_btp.page.actions.consultation_aide')}" hidden>${texteHtml('document_btp.page.actions.consultation', { icone: icone('document_btp_consultation') })}</button>
        <button role="menuitem" class="mo-ligne" data-action="sous-traiter" title="${texteHtml('document_btp.page.actions.sous_traiter_aide')}" hidden>${texteHtml('document_btp.page.actions.sous_traiter', { icone: icone('document_btp_sous_traiter') })}</button>
        <button role="menuitem" class="mo-ligne" data-action="precharger" title="${texteHtml('document_btp.page.actions.precharger_aide')}" hidden>${texteHtml('document_btp.page.actions.precharger', { icone: icone('document_btp_precharger') })}</button>
        <button role="menuitem" class="mo-ligne" data-action="maj-bibliotheque" title="${texteHtml('document_btp.page.actions.maj_bibliotheque_aide')}" hidden>${texteHtml('document_btp.page.actions.maj_bibliotheque', { icone: icone('document_btp_maj_bibliotheque') })}</button>
        <button role="menuitem" class="mo-ligne" data-action="sources" title="${texteHtml('document_btp.page.actions.sources_aide')}" hidden>${texteHtml('document_btp.page.actions.sources', { icone: icone('ajouter') })}</button>
        <button role="menuitem" class="mo-ligne danger" data-action="supprimer" title="${texteHtml('document_btp.page.actions.supprimer_aide')}" hidden><span>${iconeHtml('supprimer')} ${texteHtml('document_btp.page.actions.supprimer')}</span></button>
        </div>
      </span>
      <!-- Pièce de stock (T1223d, S12) : « Valider » sans ouvrir le menu ▾. -->
      <button type="button" data-valider-direct hidden title="${texteHtml('document_btp.page.actions.valider_aide')}">${texteHtml('document_btp.page.actions.valider')}</button>
      <button data-action="agent" class="bouton-icone" hidden title="${texteHtml('mcp.demande.bouton_aide')}" aria-label="${texteHtml('mcp.demande.bouton')}">${iconeHtml('mcp_agent')}</button>
      <button data-action="apercu" class="bouton-icone" title="${texteHtml('document_btp.page.apercu_aide')}" aria-label="${texteHtml('document_btp.page.apercu')}">${iconeHtml('document_btp_apercu')}</button>
      <button data-action="courriel" class="bouton-icone" title="${texteHtml('document_btp.page.courriel_aide', { icone: icone('document_btp_envoyer') })}" aria-label="${texteHtml('document_btp.page.courriel')}">${iconeHtml('document_btp_envoyer')}</button>
      <button data-action="fermer-page" class="bouton-icone" title="${texteHtml('document_btp.page.fermer_aide')}" aria-label="${texteHtml('document_btp.page.fermer')}">${iconeHtml('retirer')}</button>
    </div>
  </div>
  <div class="document-verrou" hidden></div>
  <div class="document-litige" hidden></div>
  <div class="document-attente" hidden></div>
  <div class="document-import" hidden></div>
  <div class="document-completude-fe" hidden></div>
  <div class="document-envoi-fe" hidden></div>
  <div class="document-copie" hidden></div>
  <div class="document-envois" hidden></div>
  <div class="document-validation-demandee" hidden></div>
  <div class="document-agent" hidden></div>
  <div class="document-zone">
    <section id="vue-entete" class="vue vue-entete" role="tabpanel">
      <div id="entete" class="panneau entete"></div>
      <section id="totaux-entete" class="panneau totaux-entete"></section>
    </section>
    <section id="vue-analyse" class="vue vue-analyse" role="tabpanel"></section>
    <section id="vue-pieces" class="vue vue-pieces" role="tabpanel"></section>
    <!-- Suivi (D7) : notes du CRM en haut, traçabilité en bas ; séparateur à glisser, chaque partie réductible. -->
    <section id="vue-suivi" class="vue vue-suivi" role="tabpanel">
      <div class="suivi-partie suivi-crm" data-partie="crm">
        <div class="suivi-entete"><h3>${texteHtml('document_btp.page.suivi.crm')}</h3>
          <button type="button" class="bouton-icone" data-reduire-partie="crm" title="${texteHtml('document_btp.page.suivi.reduire')}">${iconeHtml('replier')}</button></div>
        <div id="suivi-crm" class="suivi-contenu"></div>
      </div>
      <div class="separateur separateur-suivi" data-sep-suivi title="${texteHtml('document_btp.page.separateur')}"></div>
      <div class="suivi-partie suivi-tracabilite" data-partie="tracabilite">
        <div class="suivi-entete"><h3>${texteHtml('document_btp.page.suivi.tracabilite')}</h3>
          <button type="button" class="bouton-icone" data-reduire-partie="tracabilite" title="${texteHtml('document_btp.page.suivi.reduire')}">${iconeHtml('replier')}</button></div>
        <div id="tracabilite" class="suivi-contenu"></div>
      </div>
    </section>
    <!-- Chronologie (facturation électronique, lot 11) : étapes des flux de la pièce, puis historique du document. -->
    <section id="vue-chronologie" class="vue vue-chronologie" role="tabpanel"></section>
    <section id="vue-options" class="vue vue-options" role="tabpanel"><div id="options" class="panneau entete"></div></section>
    <section id="vue-reglements" class="vue vue-reglements" role="tabpanel"></section>
    <section id="vue-lignes" class="vue vue-lignes" role="tabpanel">
      <div class="zone-dock" data-zone="gauche"></div>
      ${separateur('gauche')}
      <div class="zone-lignes">
        <section id="ecarts" class="panneau ecarts" hidden></section>
        <div class="barre-filtre" hidden></div>
        <div id="recherche-lignes" hidden></div>
        <div id="grille"></div>
        <footer class="pied-lignes">
          <button type="button" data-ajouter-ligne hidden title="${texteHtml('document_btp.page.ajouter_ligne_aide')}">${iconeHtml('ajouter')} ${texteHtml('document_btp.page.ajouter_ligne')}</button>
          <span class="aide aide-raccourcis" data-aide-raccourcis role="button" tabindex="0" title="${texteHtml('document_btp.page.raccourcis_aide')}">${texteHtml('document_btp.page.raccourcis')} ${iconeHtml('document_btp_info')}</span>
          <div id="totaux" class="totaux-compacts"></div>
        </footer>
      </div>
      ${separateur('droite')}
      <div class="zone-dock" data-zone="droite"></div>
      ${separateur('bas')}
      <div class="zone-dock" data-zone="bas"></div>
      <aside class="dock" data-dock-id="plan">${enteteDock(texteHtml('document_btp.page.dock.plan'), texteHtml('document_btp.page.dock.plan_fermer'))}
        <div class="dock-contenu"><section id="plan"></section></div>
      </aside>
      <aside class="dock" data-dock-id="detail">${enteteDock(texteHtml('document_btp.page.dock.detail'))}
        <div class="dock-contenu">
          <section id="detail" class="detail"></section>
          <section id="controles" class="controles" hidden></section>
        </div>
      </aside>
      <aside class="dock" data-dock-id="notifications">${enteteDock(texteHtml('document_btp.page.dock.notifications'), texteHtml('document_btp.page.dock.notifications_fermer', { icone: icone('avertissement') }))}
        <div class="dock-contenu"><section id="notifications"></section></div>
      </aside>
    </section>
  </div>
  <aside id="metre" class="tiroir" hidden></aside>`;

/**
 * Définitions de tous les types de documents lues une fois par session en ligne : gardées par le service worker, elles
 * permettent de créer hors ligne un document d'un type jamais ouvert sur ce poste.
 */
function prechargerDefinitions(types) {
  try {
    if (sessionStorage.getItem('logibtp.definitions')) return;
    sessionStorage.setItem('logibtp.definitions', '1');
  } catch { return; }
  setTimeout(async () => {
    for (const t of types) await api.definition(t.tyd_code).catch(() => {});
  }, 5000);
}

/** Contenu de saisie à partir d'un document complet renvoyé par l'API. */
const versSaisie = (d) => ({
  document: d.document, lignes: d.lignes, metres: d.metres ?? [], variables: d.variables ?? [], ventilations: d.ventilations ?? [],
  // Échéancier enregistré et règlement du tiers (lecture seule, section Règlement de l'entête).
  echeances: d.echeances ?? [], reglement_tiers: d.reglement_tiers ?? null, contexte_echeancier: d.contexte_echeancier ?? null,
  // Zones supplémentaires d'entête (colonnes x_), enregistrées avec le document.
  zones: d.zones ?? {},
  // Pièce issue d'une transformation (lien, calculé par le serveur) : la marge nette n'y est pas montrée.
  transformee: d.transformee ?? false,
  // Prix et montants de vente retirés par le serveur (droit « montants de vente », B1228A-M3) : pièce en lecture seule.
  montants_masques: d.montants_masques ?? false,
});


/**
 * Verrou repris après une lecture seule (« Réessayer », battement) : faut-il recharger la pièce ? Oui si le verrou est
 * obtenu, qu'un autre le tenait juste avant, que la saisie n'est pas gardée sur ce poste et que la version du serveur
 * a changé (T1223a, lot 13, Q25). Version illisible : non (la saisie reste protégée par le contrôle de version).
 */
export async function verrouARecharger({ avant, reponse, attente, versionLocale, lireVersion }) {
  if (!avant || !reponse?.ok || attente) return false;
  try {
    return (await lireVersion()) !== versionLocale;
  } catch {
    return false;
  }
}

/** Heures sans saisie au-delà desquelles une fenêtre restée ouverte rend son verrou (VerrouDocumentService.HeuresInactivite). */
export const HEURES_INACTIVITE_VERROU = 12;

/** Fenêtre sans clavier ni souris depuis trop longtemps pour garder son verrou. */
export const verrouEndormi = (derniereActivite, maintenant = Date.now()) => maintenant - derniereActivite >= HEURES_INACTIVITE_VERROU * 3600000;

export class PageDocument extends PageBase {
  icone = icone('document_btp_page');

  $(s) { return this.conteneur.querySelector(s); }
  $$(s) { return [...this.conteneur.querySelectorAll(s)]; }

  async ouvrir() {
    const app = this.app;
    this.conteneur.innerHTML = gabarit();
    this.conteneur.classList.add('page-document');
    // Titres courts des onglets quand la ligne déborde (socle).
    this.arretTitresCourts?.();
    this.arretTitresCourts = activerTitresCourts(this.$('nav.onglets'));
    // Factur-X ou XML glissé sur une facture d'achat (lot 14 de la facturation électronique) : facture reçue hors
    // plateforme, pièce créée en brouillon comme pour un flux reçu (ouverte ensuite) ; la GED garde ses propres dépôts.
    this.retirerDepotFacture = activerDepotFactures(this.conteneur, {
      app, accepte: () => TYPES_DEPOT_FACTURE.includes(this.editeur?.definition?.type?.tyd_code),
    });
    this.disposition = new Disposition({
      racine: this.conteneur,
      // Notifications du document : en bas, ouvertes par le compteur ⚠ de la barre (Alt+7).
      docks: { notifications: { position: 'bas', reduit: false, visible: false } },
      surOnglet: (o) => {
        if (o === 'lignes') this.editeur?.grille.focus();
        if (o === 'analyse') this.analyse?.rendre();
        if (o === 'pieces') this.afficherPieces();
        if (o === 'suivi') { this.afficherSuivi(); this.afficherTracabilite(); }
        if (o === 'reglements') this.afficherReglements();
        if (o === 'chronologie') this.afficherChronologie();
      },
      // Plan fermé : le filtre d'affichage qu'il a posé est retiré.
      surDock: (id, visible) => { if (id === 'plan' && !visible && this.editeur?.filtre !== null) this.editeur?.filtrer(null); },
    });
    this.#lierSuivi();
    const actions = {
      enregistrer: () => this.enregistrer(), valider: () => this.valider(), transformer: () => this.transformer(),
      precedent: () => this.precedent(), suivant: () => this.suivant(),
      'demander-validation': () => this.demanderValidation(),
      'demander-indice': () => demanderNouvelIndice(this.app, this.pieceDemandee()),
      envoyer: () => this.etapeCycle((id) => api.envoyer(id), texte('document_btp.page.cycle.envoye')),
      'valider-tiers': () => this.etapeCycle((id) => api.validerTiers(id), this.libelleTiers('fait', texte('document_btp.page.cycle.valide_tiers'))),
      devalider: async () => {
        const motif = await saisir(texte('document_btp.page.cycle.devalider_motif'), '', { obligatoire: true });
        if (!motif?.trim()) return;
        try {
          const nouveau = await api.devalider(this.editeur.saisie.document.ent_id, motif.trim());
          this.app.publier(SUJET_FENETRE.ENREGISTRE, { ids: [this.editeur.saisie.document.ent_id, nouveau.document.ent_id] });
          this.app.message(texte('document_btp.page.cycle.nouvelle_version', { indice: nouveau.document.ent_indice }), 'succes');
          await this.app.naviguer(urlDocument(nouveau.document.ent_id));
        } catch (e) { this.app.erreur(e); }
      },
      numero: () => this.changerNumero(),
      rejeter: async () => {
        const motif = await saisir(texte('document_btp.page.cycle.rejet_motif'), '', { obligatoire: true });
        if (motif?.trim()) this.etapeCycle((id) => api.rejeter(id, motif.trim()), texte('document_btp.page.cycle.rejete'));
      },
      sources: () => this.ajouterSources(),
      supprimer: () => this.supprimerPiece(),
      precharger: () => this.prechargerSituation(),
      consultation: () => this.lotConsultation(),
      'sous-traiter': () => this.sousTraiter(),
      'maj-bibliotheque': () => this.editeur?.mettreAJourBibliothequeSelection().catch((e) => this.app.erreur(e)),
      ficheElement: () => (this.selection === null ? null : this.editeur?.ouvrirElementLigne(this.selection)),
      'annuler-avoir': () => this.annulerParAvoir(),
      clore: () => this.solder(null),
      litige: () => contester(this), 'lever-litige': () => leverLitige(this),
      annuler: () => this.editeur?.magasin.annuler(), retablir: () => this.editeur?.magasin.retablir(),
      // Bibliothèque dans une autre fenêtre (liste de tous les éléments) ; l'insertion reste par F3 ou par code.
      bibliotheque: () => app.naviguer('/liste/bibliotheque?vue=14', { nouvelleFenetre: true }),
      'metre-document': () => this.metre?.ouvrirDocument(),
      rechercher: () => { this.disposition.onglet('lignes'); this.recherche?.ouvrir(); },
      apercu: () => this.apercu(),
      // « Demander à l'agent » (module MCP, lot 13) : recette choisie, prompt prérempli avec l'identifiant de la pièce, copié.
      agent: () => this.#demanderAgent(),
      // Courriel : destinataires, modèle et pièces « à envoyer » proposés par l'application (module Mail).
      courriel: () => {
        const id = this.editeur?.saisie.document.ent_id;
        if (!id || id < 0) { app.message(texte('document_btp.page.enregistrer_avant_courriel'), 'avertissement'); return; }
        confirmerVersionRemplacee({ document: this.editeur.saisie.document, statut: this.codeStatut(), action: 'courriel', confirmer })
          .then((ok) => { if (ok) app.naviguer(`/mail/nouveau?type=document&id=${id}`, { nouvelleFenetre: true }); });
      },
      'fermer-page': () => app.fermerPage('/liste/documents'),
      // Notifications : panneau affiché ou masqué, suivante / précédente (F8, Maj+F8) à partir de la ligne courante.
      notifications: () => this.disposition.afficher('notifications'),
      notificationSuivante: () => this.allerNotification(1),
      notificationPrecedente: () => this.allerNotification(-1),
    };
    // Raccourcis ⓘ : bulle au survol, aide-mémoire complet (fenêtre déplaçable) au clic.
    const aide = this.conteneur.querySelector('[data-aide-raccourcis]');
    aide.addEventListener('click', () => this.aideRaccourcis());
    aide.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.aideRaccourcis(); } });
    this.#voisinage();
    this.$('[data-ajouter-ligne]').addEventListener('click', () => this.ajouterLigne());
    this.$('[data-valider-direct]').addEventListener('click', () => { this.valider().catch((x) => this.erreurDocument(x)); });
    this.conteneur.querySelector('.document-barre').addEventListener('click', (e) => {
      const plan = e.target.closest('[data-basculer-dock]');
      if (plan) { this.disposition.afficher(plan.dataset.basculerDock); return; }
      // Menu ▾ du bouton Enregistrer : ouvert ou fermé ; refermé par toute action.
      const menu = this.$('[data-menu-actions]');
      if (e.target.closest('[data-ouvrir-actions]')) { this.rendreValidation(); menu.hidden = !menu.hidden; if (!menu.hidden) menu.querySelector('button:not([hidden]):not(:disabled)')?.focus(); return; }
      menu.hidden = true;
      const b = e.target.closest('button[data-action]');
      if (b && actions[b.dataset.action]) Promise.resolve(actions[b.dataset.action]()).catch((x) => this.erreurDocument(x));
    });
    // Raccourcis de la page (groupe document, personnalisables) : Alt+1… onglets, Ctrl+F recherche dans les lignes
    // (sans filtre, à la place de celle du navigateur ; onglet Analyse : dans la liste des éléments), fonctions de la barre.
    this.clavier = (e) => {
      if (e.defaultPrevented) return;
      const action = actionDe(e, 'document');
      if (!action) return;
      if (ONGLETS_DOCUMENT[action]) {
        e.preventDefault();
        // Onglet masqué (Chronologie d'une pièce sans flux…) : raccourci sans effet.
        if (!this.$(`[data-onglet-vue="${ONGLETS_DOCUMENT[action]}"]`)?.hidden) this.disposition.onglet(ONGLETS_DOCUMENT[action]);
        return;
      }
      if (action === 'rechercher') {
        if (!this.recherche) return;
        e.preventDefault();
        if (this.disposition.p.onglet === 'analyse') { this.analyse?.ouvrirRecherche(); return; }
        this.disposition.onglet('lignes');
        this.recherche.ouvrir();
        return;
      }
      if (actions[action]) { e.preventDefault(); Promise.resolve(actions[action]()).catch((x) => this.erreurDocument(x)); }
    };
    document.addEventListener('keydown', this.clavier);
    // Activité de la fenêtre : garde le verrou, et le reprend s'il a été rendu.
    this.derniereActivite = Date.now();
    this.activite = () => {
      this.derniereActivite = Date.now();
      if (this.verrouRendu) this.prendreVerrou().catch((x) => this.app.erreur(x));
    };
    for (const e of ['keydown', 'pointerdown']) document.addEventListener(e, this.activite, true);
    // Clic droit dans l'entête et les options (hors champ) : actions de la barre du document.
    for (const vue of ['#vue-entete', '#vue-options']) this.$(vue).addEventListener('contextmenu', (e) => this.#menuEntete(e));
    // Menu des actions du document : refermé par un clic ailleurs ou Échap.
    this.fermerMenuActions = (e) => {
      const menu = this.conteneur.querySelector('[data-menu-actions]');
      if (!menu || menu.hidden || (e.type === 'keydown' ? e.key !== 'Escape' : menu.parentElement.contains(e.target))) return;
      menu.hidden = true;
      if (e.type === 'keydown') e.stopPropagation();
    };
    document.addEventListener('pointerdown', this.fermerMenuActions, true);
    document.addEventListener('keydown', this.fermerMenuActions, true);
    document.body.classList.add('avec-document');
    // Bibliothèque : appel par code (colonne Code), F3, bibliothèque du document (entête).
    const s = await app.services();
    this.bibliotheques = await s.bibliotheque.bibliotheques().catch(() => []);
    // Facturation électronique active : référentiel d'émission (nature de la pièce dans l'onglet Options) ; sans droit : rien.
    this.emissionFe = app.moduleActif?.(MODULE_FACULTATIF.FACTURE_ELECTRONIQUE) && app.peut(NOEUD_FE, ACTION_DROIT.CONSULTER) ? await api.referentielEmissionFe().catch(() => null) : null;
    // Structure des affaires : listes de choix du rattachement (entête) et marché proposé à la validation d'une commande.
    this.servicesStructure = s.structure;
    this.servicesFiche = s.fiche;
    this.servicesAnnuaire = s.annuaire;
    this.servicesGed = s.ged;
    this.structure = await s.structure?.referentiels().catch(() => null) ?? null;
    // Mise à jour ou création d'éléments de la bibliothèque depuis les lignes du document.
    this.envoi = new EnvoiBibliotheque({
      fiche: s.fiche, bibliotheque: s.bibliotheque, editeur: () => this.editeur, bibDocument: () => this.appel.bibDocument(),
      message: (t, n) => app.message(t, n),
    });
    // Coefficients par défaut (bibliothèque) : couleur des coefficients des lignes.
    const params = await s.bibliotheque.parametres?.().catch(() => null);
    this.coefsDefaut = { fg: params?.coef_fg_defaut ?? 1, benef: params?.coef_benef_defaut ?? 1 };
    this.natures = await s.bibliotheque.natures?.().catch(() => []) ?? [];
    this.comptes = await api.comptesComptables().catch(() => []);
    // Règle de ventilation du module Comptabilité (compte hérité des lignes).
    this.regleVentilation = app.acces('comptabilite') ? await api.comptabilite.regle().catch(() => null) : null;
    this.appel = new AppelBibliotheque({
      fournisseur: s.bibliotheque, editeur: () => this.editeur, message: (t, n) => app.message(t, n),
      bibliotheque: () => this.bibliotheques.find((b) => b.id === Number(this.editeur?.saisie.document.ent_bib_id))?.code ?? null,
    });

    const { id } = this.params;
    this.types = await api.typesDocument();
    // Saisie faite hors ligne envoyée au serveur (par cette fenêtre ou une autre) : identifiants définitifs repris.
    this.desabonnerEnvoi = app.abonner(SUJET_FENETRE.HORS_LIGNE_ENVOYE, (e) => this.#surEnvoiHorsLigne(e));
    // File changée (conflit ou refus noté par l'envoi) : bandeau de la saisie hors ligne relu.
    this.desabonnerAttente = app.abonner(SUJET_ATTENTE, async () => {
      const id = this.editeur?.saisie.document.ent_id;
      if (id === undefined || !this.attente) return;
      this.attente = await lireAttente(app.utilisateur(), id).catch(() => this.attente);
      this.rafraichir();
    });
    if (!app.apiPerdue) prechargerDefinitions(this.types);
    // Création depuis les listes : /document/nouveau?type=<code> ; rattachement (marché, ou filtre de la liste) :
    // &projet=<id>&affaire=<id>&chantier=<id>&marche=<id>.
    if (id === 'nouveau') {
      await this.nouveau(this.requete.type ?? TYPE_DOCUMENT.V_DEVIS);
      // Pièce d'avancement : déjà créée depuis son marché, ou choix abandonné (retour à la liste, sans éditeur).
      if (this.editeur && !TYPES_AVANCEMENT_MARCHE.includes(this.requete.type)) {
        const r = rattachementDemande(this.requete, this.editeur.saisie.document, this.structure);
        if (r) await this.rattacher(r);
      }
    } else if (id === 'import') {
      await ouvrirImport(this, this.requete.jeton);
    } else {
      try { await this.chargerDocument(Number(id)); } catch (e) {
        if (e?.statut !== 403) throw e;
        this.#accesRefuse();
      }
    }
  }

  /** Pièce refusée par les droits (403) : page durable avec retour, au lieu d'un éditeur à moitié monté (B1225B, M26). */
  #accesRefuse() {
    this.editeur = null;
    this.conteneur.classList.remove('page-document');
    afficherAccesRefuse(this.conteneur, this.app, 'document_btp.page.acces_refuse');
  }

  async chargerDocument(id) {
    await this.liberer();
    this.importEnCours = null;
    // Saisie enregistrée sur ce poste (hors ligne) et pas encore envoyée : rouverte telle quelle.
    this.attente = await lireAttente(this.app.utilisateur(), id).catch(() => null);
    if (!this.attente && id < 0) throw new Error(texte('document_btp.page.hors_ligne_introuvable'));
    const complet = this.attente?.saisie ?? await api.document(id);
    // Version du serveur au début de la saisie : base de la fusion si le document change entre-temps (lot 4).
    this.depart = this.attente ? null : complet;
    const type = this.types.find((t) => t.tyd_id === complet.document.ent_tyd_id);
    const definition = await api.definition(type.tyd_code);
    await this.charger(definition, complet);
    await this.prendreVerrou();
  }

  // ---------------------------------------------------------------- verrou de modification (en ligne)

  /** Document modifiable par cet utilisateur (statut, validation, droit) : il est alors verrouillé à l'ouverture. */
  #modifiable() {
    const ed = this.editeur;
    const doc = ed.saisie.document;
    const statut = ed.definition.statuts?.find((s) => s.std_id === doc.ent_std_id);
    return statut?.std_modifiable !== false && !doc.ent_verrouille && (ed.definition.droits ?? []).includes('MODIFIER');
  }

  /**
   * Prise (ou renouvellement) du verrou. Pris par un autre utilisateur : lecture seule et bandeau. Celui d'une
   * fenêtre fermée ou d'une connexion perdue tombe après douze heures, un administrateur peut le lever avant ; la fenêtre
   * restée ouverte sans saisie rend le sien après la même durée et le reprend à la saisie suivante (Q14, T1223d). Le même
   * utilisateur reprend son propre verrou sans avertissement.
   */
  async prendreVerrou() {
    // Document créé hors ligne (pas encore sur le serveur) : rien à verrouiller.
    if (!this.editeur || !this.#modifiable() || this.editeur.saisie.document.ent_id < 0) { this.#etatVerrou(null); return; }
    this.jeton ??= crypto.randomUUID();
    const id = this.editeur.saisie.document.ent_id;
    clearInterval(this.battement);
    const bloqueAvant = this.bloque;
    const endormi = this.verrouRendu;
    this.verrouRendu = false;
    // Serveur injoignable : saisie permise (enregistrée sur ce poste), verrou repris au retour de l'API.
    let r;
    try {
      r = await api.verrouillerDocument(id, this.jeton);
    } catch (e) {
      if (!estHorsLigne(e)) throw e;
      r = null;
    }
    this.verrouAReprendre = r === null;
    this.verrouDetenu = r?.ok ? id : null;
    // Verrou obtenu après une lecture seule : la pièce a pu changer entre-temps ; rechargée avant la saisie (T1223a, lot 13).
    const recharge = await verrouARecharger({
      // Verrou rendu par inactivité : saisie en cours gardée, le contrôle de version la protège.
      avant: bloqueAvant ?? (endormi && !this.modifiee ? {} : null), reponse: r, attente: this.attente, versionLocale: this.editeur.saisie.document.ent_version,
      lireVersion: async () => (await api.document(id)).document.ent_version,
    });
    if (recharge) {
      this.bloque = null;
      await this.chargerDocument(id);
      this.app.message(bloqueAvant ? texte('document_btp.page.verrou.recharge', { utilisateur: bloqueAvant.utilisateur }) : texte('document_btp.page.verrou.recharge_inactivite'), 'info');
      return;
    }
    this.#etatVerrou(r && !r.ok ? r.verrou : null);
    // Battement : dernière activité (information pour l'administrateur) ; détecte un déverrouillage forcé.
    this.battement = setInterval(() => {
      if (this.verrouAReprendre && !this.app.apiPerdue) { this.prendreVerrou().catch(() => {}); return; }
      if (!this.verrouDetenu) return;
      if (verrouEndormi(this.derniereActivite ?? Date.now())) { this.liberer().then(() => { this.verrouRendu = true; }); return; }
      api.verrouillerDocument(this.verrouDetenu, this.jeton).then((x) => {
        if (!x.ok) { this.verrouDetenu = null; this.#etatVerrou(x.verrou); this.app.message(texte('document_btp.page.verrou.repris', { utilisateur: x.verrou?.utilisateur }), 'erreur'); }
      }).catch(() => {});
    }, 30000);
  }

  #etatVerrou(verrou) {
    this.bloque = verrou;
    const zone = this.$('.document-verrou');
    const magasin = this.editeur?.magasin;
    const masques = Boolean(this.editeur?.saisie.montants_masques);
    if (magasin) {
      magasin.lectureSeule = Boolean(verrou) || masques;
      magasin.surRefus = () => this.app.message(masques ? texte('document_btp.page.montants_masques') : texte('document_btp.page.verrou.lecture_seule', { utilisateur: verrou?.utilisateur }), 'avertissement');
    }
    zone.hidden = !verrou && !masques;
    if (!verrou && masques) zone.innerHTML = `${iconeHtml('verrou')} ${texteHtml('document_btp.page.montants_masques')}`;
    if (verrou) {
      const h = formatDateHeure;
      // Plus de battement depuis deux minutes : fenêtre fermée ou poste hors ligne (sa saisie sera envoyée à son retour).
      const inactif = Date.now() - Date.parse(verrou.vu) > 120000;
      zone.innerHTML = `${iconeHtml('verrou')} ${texteHtml('document_btp.page.verrou.ouvert_html', { utilisateur: verrou.utilisateur, depuis: h(verrou.depuis) })}
        <span class="aide">${texteHtml(inactif ? 'document_btp.page.verrou.inactif' : 'document_btp.page.verrou.actif', { vu: h(verrou.vu) })}</span>
        <button type="button" data-verrou="reessayer">${texteHtml('document_btp.page.verrou.reessayer')}</button>
        ${this.app.estAdmin() ? `<button type="button" data-verrou="forcer" class="danger" title="${texteHtml('document_btp.page.verrou.forcer_aide')}">${texteHtml('document_btp.page.verrou.forcer')}</button>` : ''}`;
      zone.querySelector('[data-verrou="reessayer"]').addEventListener('click', () => this.prendreVerrou().catch((e) => this.app.erreur(e)));
      zone.querySelector('[data-verrou="forcer"]')?.addEventListener('click', async () => {
        if (!await confirmer(texte('document_btp.page.verrou.confirmer', { utilisateur: verrou.utilisateur }))) return;
        try {
          await api.forcerDeverrouillageDocument(this.editeur.saisie.document.ent_id);
          await this.prendreVerrou();
          this.app.message(texte('document_btp.page.verrou.deverrouille'), 'succes');
        } catch (e) { this.app.erreur(e); }
      });
    }
    this.rafraichir();
  }

  /** Libération du verrou (changement de document, page quittée, onglet fermé : requête keepalive). */
  async liberer() {
    clearInterval(this.battement);
    const id = this.verrouDetenu;
    this.verrouDetenu = null;
    if (id !== null && id !== undefined) await api.deverrouillerDocument(id, this.jeton).catch(() => {});
  }

  async charger(definition, complet) {
    // Statut de l'entête : pastille de la même teinte que dans les listes (T1223d, R13).
    for (const s of definition.statuts ?? []) s.teinte = PASTILLES_ETAT_DOCUMENT.find((p) => p.valeur === etatAffiche(definition, s.std_code))?.teinte;
    this.validationDemandee = complet?.validation_demandee ?? null;
    // Pièce rouverte : alerte de quantité reçue avec elle, et jamais celle de la pièce précédente (T1231a, M15).
    this.avertissementsServeur = depassementsServeur(complet?.avertissements_ouverture);
    definition.statutsType ??= definition.statuts;
    definition.statuts = statutsAffiches(definition.statutsType, complet?.document, complet?.etat);
    // Rechargement : conteneur neuf, sinon la grille précédente y garde ses écouteurs (menu et clavier en double).
    const ancienne = this.$('#grille');
    const zone = ancienne.cloneNode(false);
    ancienne.replaceWith(zone);
    this.panneaux = null;
    this.selection = null;
    this.editeur = new EditeurDevisBtp(zone, {
      definition,
      saisie: versSaisie(complet),
      montantsMasques: montantsVenteMasques(this.app, definition.type),
      surSelection: (id) => {
        this.selection = id;
        this.plan?.rendre();
        this.panneaux?.rendreDetail(this.$('#detail'), id);
        this.rendreControlesLigne();
        this.metre?.suivre(id); // le métré ouvert suit la ligne sélectionnée
      },
      surMessage: (t, o) => this.app.message(t, o?.niveau, o),
      ouvrirMetre: (ligId, mtrId) => this.metre.ouvrir(ligId, mtrId),
      appelerCode: (ligId, code) => this.appel.appeler(ligId, code),
      rechercher: (ligId) => this.appel.rechercher(ligId),
    });
    this.panneaux = new PanneauxBtp(this.editeur, {
      bibliotheques: this.bibliotheques, structure: this.structure, rattacher: (r) => this.rattacher(r).catch((x) => this.app.erreur(x)),
      // Bibliothèque depuis le détail de la ligne (lignes sélectionnées, ou la ligne du détail).
      actualiserPrix: (ids) => this.appel?.actualiser(ids), versBibliotheque: (ids) => this.envoi?.ouvrir(ids),
      choisirTexte: () => this.appel?.choisir('', { type: 'TEXTE' }),
      annuaire: this.servicesAnnuaire, intervenants: (type, id) => this.servicesStructure.intervenants(type, id),
      // Ordres (famille E, module Exécution actif) : panneau Exécution de l'entête, répartition du détail.
      execution: this.app.moduleActif(MODULE_FACULTATIF.EXECUTION) ? { app: this.app, individus: () => individusStructure(this.servicesAnnuaire) } : null,
      // Pièces qui mouvementent le stock (module Stock actif) : lieux d'origine et de destination.
      stock: this.app.moduleActif(MODULE_FACULTATIF.STOCK) ? { lieux: () => api.stock.lieux() } : null,
      emissionFe: this.emissionFe,
      // Administrateur : « Enregistrer comme styles par défaut » dans les styles du document (paramétrage global).
      stylesDefaut: this.app.estAdmin() ? { styles: () => api.stylesLignes(), enregistrer: (l) => api.enregistrerStylesLignes(l) } : null,
      // Accusé de réception des commandes (lot 9, A24e) : enregistré à part, fichier rangé dans la GED du document.
      arc: {
        enregistrer: (id, arc) => api.arcDocument(id, arc),
        livraisonLigne: (id, ligId, date) => api.livraisonLigne(id, ligId, date),
        deposer: async (fichier, numero) => {
          const d = this.editeur.saisie.document;
          await this.servicesGed.deposer({ fichier, nom_fichier: fichier.name, meta: { titre: texte('document_btp.page.arc_titre', { numero: numero ?? d.ent_numero ?? '' }).trim(), categorie: 'arc',
            type_element: this.editeur.definition.type?.tyd_code ?? 'document', id_element: String(d.ent_groupe_id ?? d.ent_id) } });
          this.gedCle = null;
        },
      },
    });
    this.plan = new PlanDocument(this.$('#plan'), { editeur: this.editeur });
    this.recherche = new RechercheLignes(this.$('#recherche-lignes'), { editeur: this.editeur });
    // Éléments glissés depuis la fenêtre de la bibliothèque.
    this.editeur.surDepotExterne = (donnees, cibleId, position) => this.appel.deposer(donnees, cibleId, position);
    // Éléments liés aux lignes (unités de l'article, conversion du prix : D2, D3), lus à la demande.
    this.editeur.chargerElement = (id) => this.appel.fournisseur.element(id);
    if (typeof this.appel.fournisseur.elements === 'function') this.editeur.chargerElements = (ids) => this.appel.fournisseur.elements(ids);
    // Fiche de l'élément de la ligne (bouton de la cellule Code, menu contextuel, raccourci) : préférence « nouvelle
    // fenêtre », inversée par Ctrl / Maj.
    this.editeur.surOuvrirElement = (id, e) => this.app.ouvrirElement({ type: TYPE_FICHE.ELEMENT, id }, { nouvelleFenetre: Boolean(e?.ctrlKey || e?.shiftKey || e?.metaKey) });
    this.editeur.raccourciOuvrirElement = () => libelleRaccourci('ficheElement', 'document');
    this.editeur.chargerDernierPrix = (tiers, element) => api.dernierPrixAchat(tiers, element);
    // Écart de PA avec la bibliothèque (lot 9) : droit de modifier la bibliothèque exigé (le serveur le contrôle aussi).
    if (this.app.peut('bibliotheque', ACTION_DROIT.MODIFIER)) {
      this.editeur.chargerPaReferences = (ids, tiers) => api.paReferences(ids, tiers);
      this.editeur.mettreAJourPa = (demandes, simulation) => api.majPa(demandes, simulation);
    }
    this.analyse = new AnalyseCoefficients(this.$('#vue-analyse'), {
      editeur: this.editeur, natures: this.natures, message: (t, n) => this.app.message(t, n), appel: this.appel,
      imprimerFrais: () => this.apercu(MODELE_EDITION.FRAIS_ANNEXES),
    });
    this.editeur.coefsDefaut = this.coefsDefaut;
    this.editeur.natures = this.natures;
    // Provenance des lignes de vente (T1223d, Q10) : articles gérés en stock, lus à part ; sans ce droit, rien n'est affirmé.
    if (this.app.moduleActif(MODULE_FACULTATIF.STOCK) && this.app.acces('stock')) {
      const editeur = this.editeur;
      api.stock.articles().then((l) => { editeur.articlesStock = new Set(l.map((a) => a.id)); editeur.grille.rendre(); }).catch(() => {});
    }
    this.editeur.comptes = this.comptes;
    // Chantiers proposés pour la colonne Chantier des lignes d'achat.
    this.editeur.chantiers = this.structure?.chantiers ?? [];
    this.editeur.regleVentilation = this.regleVentilation;
    // Compte de produit ou de charge du tiers (avant les clés de la ventilation).
    this.editeur.chargerComptesTiers = this.regleVentilation ? (id) => api.comptabilite.comptesLignesTiers(id).catch(() => null) : null;
    // Tiers d'un achat : autoliquidation et pièces en défaut, annoncées dès son choix (B1226B, M30 et M31).
    this.editeur.chargerReglesTiers = (id) => api.reglesTiersAchat(id).catch(() => null);
    this.editeur.surReglesTiers = (id, r) => { this.#annoncerReglesTiers(id, r).catch((x) => this.app.erreur(x)); };
    // Condition de règlement du tiers choisi sur une pièce pas encore enregistrée (B1228A-M7) : aperçu de l'échéancier.
    this.editeur.chargerReglementTiers = (id, type) => api.reglementTiers(id, type).catch(() => null);
    this.editeur.surReglementTiers = () => {
      this.panneaux?.proposerAcompte();
      if (this.disposition?.p.onglet === 'reglements') this.panneaux.rendreEcheancier(this.$('#vue-reglements .reglement-conditions [data-echeancier]'));
    };
    this.editeur.surFiltre = () => this.afficherFiltre();
    // Mode débogage de la vue : rapport d'import (bandeau, traçabilité).
    this.editeur.surVue = () => {
      rendreBandeauImport(this);
      if (this.disposition.p.onglet === 'suivi') this.afficherTracabilite();
    };
    this.afficherFiltre();
    // Vues de colonnes : vue mémorisée (navigateur) ou vue par défaut du type et du modèle du document.
    this.vues = new GestionVuesDocument(this.$('[data-vues]'), {
      editeur: this.editeur, fournisseur: this.fournisseurVues(), admin: () => this.app.estAdmin(), message: (t) => this.app.message(t),
    });
    this.modeleAffiche = this.editeur.saisie.document.ent_modele ?? null;
    await this.vues.charger();
    await this.chargerRestes();
    await this.chargerReceptions();
    await this.chargerAvancement();
    await this.chargerCroisees();
    this.metre = new PanneauMetre(this.$('#metre'), this.editeur, {
      fermer: (ligId) => { this.editeur.grille.selectionner(ligId, { colonne: 3 }); this.editeur.grille.focus(); },
      message: (t) => this.app.message(t),
      dictionnaire: new DictionnaireBtp(this.editeur),
    });
    this.brancherNotifications();
    this.editeur.magasin.abonner(() => this.rafraichir());
    this.marque = this.editeur.magasin.pile.at(-1);
    this.ecarts = null;
    this.rafraichir();
    if (this.disposition.p.onglet === 'lignes') this.editeur.grille.focus();
  }

  /**
   * Panneau des notifications (en bas, masquable) : calcul du moteur, contrôles de saisie (avertissements), contrôles de
   * la validation, métrés ; icône dans la poignée des lignes, entrée du clic droit, compteur de la barre.
   */
  brancherNotifications() {
    const ed = this.editeur;
    const regles = ed.definition.regles ?? {};
    const lignes = () => ed.resultat.lignes ?? [];
    this.notifications = new NotificationsDocument(this.$('#notifications'), ed, {
      sources: [
        {
          cle: 'saisie', libelle: texte('document_btp.page.notifications.saisie'),
          messages: () => ed.saisie.montants_masques ? [] : [...this.controlesEntete(), ...controlesSaisie(lignes(), {
            famille: ed.definition.type?.tyd_famille ?? 'V', modeOuvrage: (l) => modeOuvrage(ed.saisie.document, l),
            typePrix: (l) => ed.typePrixEffectif(l), qteNulle: !ed.transforme,
            achat: estFamilleAchat(ed.definition.type?.tyd_famille), chantier: ed.saisie.document.ent_chantier_id ?? null,
          })],
        },
        {
          cle: 'validation', libelle: texte('document_btp.page.notifications.validation'),
          messages: () => controlesValidation(lignes(), regles).map((m) => ({ ...m, gravite: 'erreur', message: texte('document_btp.page.notifications.bloquant', { message: m.message }) })),
        },
        { cle: 'metres', libelle: texte('document_btp.page.notifications.metres'), messages: () => messagesMetres(ed.resultat) },
        // Contrôles du serveur au dernier enregistrement (quantité au-delà du reste du parent : B1225B, M18).
        { cle: 'serveur', libelle: texte('document_btp.page.notifications.serveur'), messages: () => (this.avertissementsServeur ?? []).map((m) => ({ ...m, gravite: 'avertissement' })) },
      ],
      libelles: { ...LIBELLES_CONTROLE_SAISIE, NATURE_OBLIGATOIRE: texte('document_btp.page.notifications.nature_manquante'), [AVERTISSEMENT_GESTION.CLIENT_CHANTIER]: texte('document_btp.page.notifications.client_different') },
      // Métré : ouvert à la position de l'erreur ; sinon la ligne (tranches dépliées, filtre retiré au besoin).
      aller: (m) => {
        this.disposition.onglet('lignes');
        if (m.source === 'metres') {
          // Métré du document : sans ligne.
          if (m.lig_id !== null && m.lig_id !== undefined) ed.allerA(m.lig_id, { focus: false });
          this.metre.ouvrir(m.lig_id ?? null, m.mtrId, m.ligne ? { ligne: m.ligne, colonne: m.colonne } : null);
        } else ed.allerA(m.lig_id);
      },
      surCompte: ({ erreurs, avertissements }) => {
        const b = this.$('.compteur-notifications');
        b.textContent = `${icone(erreurs ? 'erreur' : 'avertissement')} ${erreurs + avertissements}`;
        b.classList.toggle('avec-erreurs', erreurs > 0);
        b.classList.toggle('avec-avertissements', !erreurs && avertissements > 0);
      },
    });
    ed.notificationsLigne = (id) => this.notifications.messagesLigne(id);
    ed.surSignal = (id) => this.montrerNotifications(id);
    ed.surMenuContextuel = (elements, id) => {
      const n = this.notifications.messagesLigne(id).length;
      const ligne = this.editeur.saisie.lignes.find((x) => x.lig_id === id);
      const solde = this.lignesSoldables() ? actionsSolde(this.editeur.receptions?.get(id)) : {};
      return [...elements, { separateur: true },
        ...(solde.solder ? [{ libelle: texte('document_btp.solde.solder_menu'), action: () => this.solder(id) }] : []),
        ...(solde.annuler ? [{ libelle: texte('document_btp.solde.annuler_menu'), action: () => this.annulerSolde(id) }] : []),
        { libelle: texte('document_btp.editeur.ouvrir_element.menu'), raccourci: libelleRaccourci('ficheElement', 'document'), action: () => this.editeur.ouvrirElementLigne(id), actif: this.editeur.idElement(ligne) !== null },
        { libelle: n ? texte('document_btp.page.notifications.ligne_nombre', { nombre: n }) : texte('document_btp.page.notifications.ligne'), raccourci: libelleRaccourci('notifications', 'document'), action: () => this.montrerNotifications(id), actif: n > 0 },
        { libelle: texte('document_btp.page.notifications.suivante'), raccourci: libelleRaccourci('notificationSuivante', 'document'), action: () => this.allerNotification(1) },
        { libelle: texte('document_btp.page.notifications.precedente'), raccourci: libelleRaccourci('notificationPrecedente', 'document'), action: () => this.allerNotification(-1) }];
    };
    ed.grille.rendre();
  }

  /** Avertissements de l'entête, sans ligne : client du document différent de celui du marché ou du chantier. */
  controlesEntete() {
    const ed = this.editeur;
    const d = ed.saisie.document;
    const fiche = (liste, id) => (id ? liste?.find((x) => x.id === Number(id)) : null) ?? null;
    const ecart = controleClientEntete({
      famille: ed.definition.type?.tyd_famille, tiers: d.ent_tiers_id,
      marche: fiche(this.structure?.marches, d.ent_marche_id), chantier: fiche(this.structure?.chantiers, d.ent_chantier_id),
    });
    if (!ecart) return [];
    const cle = ecart.origine === TYPE_FICHE.MARCHE ? 'client_marche' : 'client_chantier';
    return [{ lig_id: null, code: ecart.code, gravite: 'avertissement', message: texte(`document_btp.page.notifications.${cle}`, { code: ecart.fiche, libelle: ecart.libelle }) }];
  }

  /** Contrôles du détail : notifications de la ligne courante (le panneau des notifications montre tout le document). */
  rendreControlesLigne() {
    if (!this.panneaux || !this.notifications) return;
    const messages = this.selection === null ? [] : this.notifications.messagesLigne(this.selection);
    this.panneaux.rendreMessages(this.$('#controles'), (id) => this.editeur.grille.selectionner(id), messages);
  }

  /** Panneau des notifications ouvert sur celles d'une ligne. */
  montrerNotifications(ligId) {
    if (!this.disposition.p.docks.notifications?.visible) this.disposition.afficher('notifications', true);
    this.notifications.montrerLigne(ligId);
  }

  /** Notification suivante (1) ou précédente (−1) : panneau affiché, ligne sélectionnée. */
  allerNotification(sens) {
    if (!this.notifications) return;
    if (!this.disposition.p.docks.notifications?.visible) this.disposition.afficher('notifications', true);
    if (!this.notifications.suivante(sens)) this.app.message(texte('document_btp.page.notifications.aucune'));
  }

  /** Modifications non enregistrées : la pile d'annulation a changé depuis l'ouverture ou le dernier enregistrement. */
  get modifiee() { return Boolean(this.editeur) && this.editeur.magasin.pile.at(-1) !== this.marque; }

  /** Bandeau au-dessus de la grille quand l'affichage est filtré sur une tranche. */
  afficherFiltre() {
    const barre = this.$('.barre-filtre');
    const ed = this.editeur;
    const description = ed.descriptionFiltres();
    barre.hidden = description === null;
    barre.replaceChildren();
    if (description !== null) {
      barre.innerHTML = `<span>${texteHtml('document_btp.page.filtre_html', { description })}</span><button type="button">${iconeHtml('retirer')} ${texteHtml('document_btp.page.tout_afficher')}</button>`;
      barre.querySelector('button').addEventListener('click', () => { ed.retirerFiltres(); ed.grille.focus(); });
    }
    this.plan?.rendre();
  }

  /** Vues de colonnes (API), partagées par les documents ouverts. */
  fournisseurVues() {
    return { vues: (type) => api.vuesDocument(type), enregistrer: (v) => api.enregistrerVueDocument(v), supprimer: (id) => api.supprimerVueDocument(id) };
  }

  /**
   * Règles du tiers d'achat arrivées (choix du tiers, ouverture) : pièces du sous-traitant en défaut signalées, puis TVA
   * autoliquidée proposée sur les lignes déjà posées. Document modifiable seulement, une fois par tiers.
   */
  async #annoncerReglesTiers(id, r) {
    const ed = this.editeur;
    if (!ed || ed.fige || ed.magasin.lectureSeule || Number(ed.saisie.document.ent_tiers_id) !== id) return;
    if (r.pieces?.length && ed.definition.type?.tyd_famille === FAMILLE_DOCUMENT.SOUS_TRAITANCE) {
      this.app.message(texte('document_btp.page.tiers_pieces', { pieces: r.pieces.join(', ') }), 'avertissement');
    }
    const lignes = ed.lignesHorsAutoliquidation();
    if (!lignes.length) return;
    if (await confirmer(pluriel('document_btp.page.autoliquidation', lignes.length, { nombre: lignes.length }), { ok: texte('document_btp.page.autoliquidation_ok') }) && this.editeur === ed) {
      ed.autoliquiderLignes(ed.lignesHorsAutoliquidation());
    }
  }

  rafraichir() {
    const ed = this.editeur;
    if (!ed) return;
    ed.reglesTiersAchat();
    this.panneaux?.proposerAcompte();
    // Modèle du document changé : vue mémorisée ou par défaut de ce modèle.
    const modele = ed.saisie.document.ent_modele ?? null;
    if (this.vues && modele !== this.modeleAffiche) {
      this.modeleAffiche = modele;
      this.vues.changerModele().catch((x) => this.app.erreur(x));
    }
    const p = this.panneaux;
    p.rendreEntete(this.$('#entete'));
    p.rendreOptions(this.$('#options'));
    this.#marquerErreurs();
    // Onglet Règlements affiché : aperçu de l'échéancier recalculé (net à payer, date).
    if (this.disposition?.p.onglet === 'reglements') p.rendreEcheancier(this.$('#vue-reglements .reglement-conditions [data-echeancier]'));
    this.plan?.rendre();
    if (this.disposition.p.onglet === 'analyse') this.analyse?.rendre();
    p.rendreDetail(this.$('#detail'), this.selection);
    p.rendreTotaux(this.$('#totaux'), { compact: true });
    p.rendreTotaux(this.$('#totaux-entete'));
    this.rendreAvancement(this.$('#totaux-entete'));
    this.rendreReceptions(this.$('#totaux-entete'));
    const doc = ed.saisie.document;
    const d = ed.resultat.document;
    this.titre = `${ed.definition.type?.tyd_libelle ?? texte('document_btp.page.document')} ${doc.ent_numero ?? ''}`.trim();
    // Le net à payer est affiché dans les totaux sous la grille.
    this.rendreControlesLigne();
    p.rendreEcarts(this.$('#ecarts'), this.ecarts, (decision, commentaire) => this.arbitrer(decision, commentaire).catch((x) => this.app.erreur(x)));
    this.$('[data-action="annuler"]').disabled = ed.magasin.pile.length === 0;
    this.$('[data-action="retablir"]').disabled = ed.magasin.pileRefaire.length === 0;
    const statut = ed.definition.statuts?.find((s) => s.std_id === doc.ent_std_id);
    const masques = ed.montantsMasques;
    const modifiable = statut?.std_modifiable !== false && !doc.ent_verrouille && !this.bloque && !ed.saisie.montants_masques;
    this.$('[data-action="enregistrer"]').disabled = !modifiable;
    this.$('[data-action="enregistrer"]').textContent = texte(this.importEnCours ? 'document_btp.page.creer_devis' : 'document_btp.page.enregistrer');
    this.pieceModifiable = modifiable && !this.importEnCours;
    this.$('[data-ajouter-ligne]').hidden = !modifiable || ed.lignesLimitees;
    this.rendreValidation();
    // Cycle de vie (CONCEPTION-REGLES-DOCUMENTS.md, P17) : envoi, validation du tiers.
    const enCours = !STATUTS_HORS_VIGUEUR.includes(statut?.std_code);
    // Envoi distinct de la validation : « Marquer envoyé » (remise en main propre, poste) ; l'accord du tiers n'attend pas l'envoi.
    const distinct = envoiDistinct(ed.definition);
    this.$('[data-action="envoyer"]').hidden = !doc.ent_approuve_le || Boolean(doc.ent_envoye_le) || (distinct && Boolean(doc.ent_valide_tiers_le)) || !enCours;
    this.$('[data-action="envoyer"]').textContent = texte(distinct ? 'document_btp.page.actions.marquer_envoye' : 'document_btp.page.actions.envoyer');
    this.$('[data-action="valider-tiers"]').hidden = !(doc.ent_envoye_le || (distinct && doc.ent_approuve_le)) || Boolean(doc.ent_valide_tiers_le) || !enCours;
    this.$('[data-action="valider-tiers"]').textContent = this.libelleTiers('action', texte('document_btp.page.actions.valider_tiers'));
    this.$('[data-action="rejeter"]').hidden = this.$('[data-action="valider-tiers"]').hidden;
    // Étapes du cycle de vie : droit VALIDER, comme sur le serveur ; sans lui, grisées avec le motif (T1223d, D3).
    const etapes = peutValider(ed.definition);
    for (const [action, aide] of [['envoyer', distinct ? 'marquer_envoye_aide' : 'envoyer_aide'], ['valider-tiers', 'valider_tiers_aide'], ['rejeter', 'rejeter_aide']]) {
      this.$(`[data-action="${action}"]`).disabled = !etapes;
      this.$(`[data-action="${action}"]`).title = texte(etapes ? `document_btp.page.actions.${aide}` : 'document_btp.page.demande_validation.sans_droit');
    }
    const droits = ed.definition.droits ?? [];
    const indice = etatNouvelIndice(this.app, { definition: ed.definition, document: doc, enVigueur: enCours });
    this.$('[data-action="devalider"]').hidden = !indice.devalider;
    const demanderIndice = this.$('[data-action="demander-indice"]');
    demanderIndice.hidden = !indice.demander;
    demanderIndice.disabled = !indice.active;
    demanderIndice.title = texte(indice.active ? 'document_btp.page.actions.demander_indice_aide' : 'document_btp.page.demande_validation.indice_hors_ligne');
    // Changement de numéro : droit de déverrouillage (administrateur), et FORCER en numérotation continue (contrôlés par le serveur).
    // Brouillon enregistré (T1223c, lot 11, Q11) : « Supprimer » à qui en a le droit sur le type ; le serveur garde ses refus.
    this.$('[data-action="supprimer"]').hidden = !this.peutSupprimer();
    this.$('[data-action="numero"]').hidden = !modifiable || !this.app.estAdmin() || Boolean(this.importEnCours)
      || (ed.definition.type?.tyd_numerotation_continue && !droits.includes('FORCER'));
    // Version remplacée par un nouvel indice : plus transformable, le serveur la refuserait (B1226B-M8).
    const remplacee = versionRemplacee(doc, statut?.std_code);
    const transformer = this.$('[data-action="transformer"]');
    transformer.disabled = !(ed.definition.transformations?.length) || Boolean(this.importEnCours) || remplacee;
    transformer.title = texte(remplacee ? 'document_btp.page.indices.transformer' : 'document_btp.page.actions.transformer_aide');
    rendreMentionEnvoi(this, {
      zone: this.$('.document-envois'), statut: statut?.std_code, moduleActif: this.app.moduleActif(MODULE_FACULTATIF.MAIL),
      envois: (id) => api.mail.messages({ vue: 'envoyes', type: 'document', id, taille: 1 }),
      envoyeeFe: async (id) => Boolean(this.emissionFe?.types?.[ed.definition.type?.tyd_code] && this.app.peut(NOEUD_FE, ACTION_DROIT.CONSULTER) && (await api.envoiFeDocument(id))?.flux_id),
    });
    // Documents alimentés par d'autres (BL, factures, situations) : ajout de sources tant qu'ils sont en brouillon.
    // Pièce comptable validée (facture, avoir) non annulée : annulation par avoir.
    this.$('[data-action="annuler-avoir"]').hidden = !doc.ent_verrouille || statut?.std_code === STATUT_DOCUMENT.ANNULE
      || !ed.definition.type?.tyd_numerotation_continue || doc.ent_nature_avoir === 'ANNULATION';
    this.rendreCloture();
    rendreLitige(this, statut?.std_code);
    this.$('[data-action="consultation"]').hidden = !doc.ent_id || !ed.definition.type?.tyd_consultation;
    this.$('[data-action="sous-traiter"]').hidden = !doc.ent_id || !doc.ent_verrouille || !this.app.moduleActif(MODULE_FACULTATIF.SOUS_TRAITANCE)
      || !TYPES_SOUS_TRAITABLES.includes(ed.definition.type?.tyd_code);
    this.$('[data-action="maj-bibliotheque"]').hidden = !ed.chargerPaReferences;
    this.$('[data-action="sources"]').hidden = !modifiable || !TYPES_SOURCES.test(ed.definition.type?.tyd_code ?? '');
    // Situation de travaux ou de production d'un marché en brouillon : reprise de l'avancement de l'autre situation (R8).
    const avancement = ed.definition.type?.tyd_avancement;
    const precharger = this.$('[data-action="precharger"]');
    precharger.hidden = !modifiable || !doc.ent_marche_id || !TYPES_CROISES.includes(avancement);
    // Libellé selon le type : la situation reprise est celle de l'autre type (travaux ↔ production ; T1223a, lot 6).
    if (!precharger.hidden) precharger.textContent = texte(`document_btp.page.actions.precharger_${avancement}`, { icone: icone('document_btp_precharger') });
    rendreBandeauImport(this);
    this.#rendreAttente();
    document.body.classList.toggle('lecture-seule', !modifiable);
    if (this.disposition?.p.onglet === 'pieces') this.afficherPieces();
    if (this.disposition?.p.onglet === 'suivi' && this.tracabiliteCle !== this.cleTracabilite()) this.afficherTracabilite();
    // Onglet Suivi : notes du groupe d'indices (module CRM actif) au-dessus de la traçabilité.
    this.$('#vue-suivi').classList.toggle('sans-crm', !this.app.moduleActif(MODULE_FACULTATIF.CRM));
    // Ordres (module Exécution) : coefficients par nature et marge dans l'ordre d'exécution seulement (E3, E17).
    const typeDoc = this.editeur.definition.type;
    // Onglet Règlements : pièces de vente et d'achat (ni les ordres d'exécution, ni les pièces de stock : B1227B-M4).
    const ordre = typeDoc?.tyd_famille === FAMILLE_DOCUMENT.EXECUTION;
    this.disposition?.masquerOnglets({
      analyse: masques || (ordre && typeDoc.tyd_code !== TYPE_DOCUMENT.E_OE),
      reglements: masques || ordre || typeDoc?.tyd_famille === FAMILLE_DOCUMENT.STOCK,
    });
    if (this.disposition?.p.onglet === 'suivi') this.afficherSuivi();
    // Onglet Règlements rafraîchi à chaque changement de version.
    if (this.disposition?.p.onglet === 'reglements' && this.reglementsCle !== this.cleTracabilite()) this.afficherReglements();
    this.#majOngletChronologie();
    // Facturation électronique (lot 22) : complétude de la facture électronique de la pièce enregistrée.
    rendreCompletudeFe(this, {
      zone: this.$('.document-completude-fe'), moduleActif: this.app.moduleActif(MODULE_FACULTATIF.FACTURE_ELECTRONIQUE),
      peutConsulter: this.app.peut(NOEUD_FE, ACTION_DROIT.CONSULTER), types: this.emissionFe?.types, controler: (id) => api.controleFeDocument(id),
    });
    this.rendreEnvoiFe();
    rendreCopieDe(this, {
      zone: this.$('.document-copie'), lire: (id) => api.document(id),
      ouvrir: (id, e) => this.app.naviguer(urlDocument(id), { nouvelleFenetre: Boolean(e?.ctrlKey || e?.shiftKey || e?.metaKey) }),
    });
    rendreValidationDemandee(this, this.$('.document-validation-demandee'));
    this.#rendrePastilleAgent();
    this.#rendreBoutonAgent();
    this.app.majPage();
  }

  /**
   * Origines des lignes de l'historique de la pièce (module MCP, lot 11), lues une fois par version enregistrée et
   * partagées par la pastille de l'entête et l'onglet Traçabilité.
   */
  #originesAgent(entId) {
    const cle = `${entId}-${this.editeur?.saisie.document.ent_version ?? ''}`;
    if (this.originesCle !== cle) {
      this.originesCle = cle;
      this.originesLues = api.originesHistorique(entId).catch(() => []);
    }
    return this.originesLues;
  }

  /** Pastille 🤖 de l'entête : pièce créée par un agent IA et pas encore reprise par un humain (module MCP actif). */
  async #rendrePastilleAgent() {
    const zone = this.$('.document-agent');
    const entId = this.editeur?.saisie.document.ent_id;
    if (!zone) return;
    if (!(entId > 0) || !this.app.moduleActif(MODULE_FACULTATIF.MCP)) { zone.hidden = true; return; }
    const creation = creeeParAgent(await this.#originesAgent(entId));
    if (this.editeur?.saisie.document.ent_id !== entId) return;
    zone.innerHTML = pastillePieceHtml(creation);
    zone.hidden = !creation;
  }

  /** Bouton « Demander à l'agent » : pièce enregistrée, module MCP actif, délégation ou droit « agents », recette pour une pièce. */
  async #rendreBoutonAgent() {
    const bouton = this.$('[data-action="agent"]');
    const entId = this.editeur?.saisie.document.ent_id;
    if (!bouton) return;
    if (!(entId > 0)) { bouton.hidden = true; return; }
    this.etatAgent = await etatDemandeAgent(this.app, TYPE_PARAMETRE_RECETTE.DOCUMENT);
    if (this.editeur?.saisie.document.ent_id !== entId) return;
    bouton.hidden = !this.etatAgent.visible;
  }

  #demanderAgent() {
    const d = this.editeur?.saisie.document;
    if (!d || !(d.ent_id > 0) || !this.etatAgent?.visible) return null;
    const libelle = `${this.editeur.definition.type?.tyd_libelle ?? texte('document_btp.page.document')} ${d.ent_numero ?? ''}`.trim();
    return demanderPourElement(this.app, { recettes: this.etatAgent.recettes, type: TYPE_PARAMETRE_RECETTE.DOCUMENT, id: d.ent_id, libelle });
  }

  /** Après l'avoir interne d'une facture rejetée ou refusée : pièce relue, nouvelle facture proposée à l'ouverture. */
  async #apresAvoirInterne(r) {
    const d = this.editeur.saisie.document;
    const a = r?.annulation;
    this.app.publier(SUJET_FENETRE.ENREGISTRE, { ids: [d.ent_id, a?.avoir_id, a?.copie_id].filter(Boolean) });
    await this.chargerDocument(d.ent_id);
    this.app.message(texte('document_btp.page.envoi_fe.annulation.cree', { numero: a?.avoir_numero ?? '' }), 'succes');
    if (a?.copie_id && await confirmer(texte('document_btp.page.envoi_fe.annulation.ouvrir_copie'))) {
      await this.app.naviguer(urlDocument(a.copie_id), { nouvelleFenetre: true });
    }
  }

  /** Bandeau de la saisie enregistrée sur ce poste et pas encore envoyée (état, date, erreur). */
  #rendreAttente() {
    const zone = this.$('.document-attente');
    const a = this.attente;
    zone.hidden = !a;
    if (!a) return;
    const le = formatDateHeure(a.le);
    zone.classList.toggle('probleme', a.etat !== ETAT_ATTENTE.ATTENTE);
    zone.innerHTML = a.etat === ETAT_ATTENTE.CONFLIT
      ? `${iconeHtml('avertissement')} <b>${echapper(ETATS_ATTENTE.CONFLIT)}</b> : ${texteHtml('document_btp.page.attente.conflit', { le })}
        <a href="${urlAttente(a)}" title="${texteHtml('document_btp.page.attente.comparer_aide')}">${iconeHtml('document_btp_fusion')} ${texteHtml('document_btp.page.attente.comparer')}</a>`
      : a.etat === ETAT_ATTENTE.FUSION
        ? `${iconeHtml('document_btp_fusion')} <b>${echapper(ETATS_ATTENTE.FUSION)}</b> : ${texteHtml('document_btp.page.attente.fusion')}`
      : a.etat === ETAT_ATTENTE.ERREUR
        ? `${iconeHtml('avertissement')} <b>${echapper(ETATS_ATTENTE.ERREUR)}</b> : ${texteHtml('document_btp.page.attente.erreur', { erreur: a.erreur ?? '', le })}`
        : `${iconeHtml('document_btp_attente')} ${texteHtml(a.id ? 'document_btp.page.attente.attente' : 'document_btp.page.attente.attente_creation', { le })}`;
  }

  /** Document créé hors ligne : brouillon local à identifiant provisoire négatif, créé sur le serveur à l'envoi. */
  async #nouveauHorsLigne(type) {
    let definition;
    try {
      definition = await api.definition(type.tyd_code);
    } catch (e) {
      if (estHorsLigne(e)) throw new Error(texte('document_btp.page.hors_ligne_type', { type: type.tyd_libelle.toLowerCase() }));
      throw e;
    }
    const brouillon = definition.statuts?.find((s) => s.std_code === STATUT_DOCUMENT.BROUILLON) ?? definition.statuts?.[0];
    const params = { ent_tyd_id: type.tyd_id, ent_tiers_id: null, ent_objet: nouveau(type.tyd_libelle) };
    const id = -Date.now();
    const document = {
      ent_id: id, ent_tyd_id: type.tyd_id, ent_numero: null, ent_std_id: brouillon?.std_id ?? 1, ent_version: 1, ent_indice: null,
      ent_tiers_id: null, ent_objet: params.ent_objet, ent_date: aujourdhui(), ent_precision_montant: 2,
      ent_num_format: { separateur: '.', niveaux: [{ style: '1' }] }, ent_modele: null, ent_bib_id: null, ent_intervenants: [], ent_proprietes: {},
    };
    this.attente = null;
    this.depart = null;
    await this.charger(definition, { document, lignes: [] });
    await ecrireAttente({ ...this.#entreeAttente(), creation: { params, initial: document } });
    this.attente = await lireAttente(this.app.utilisateur(), id);
    this.app.routeur.remplacerUrl(urlDocument(id));
    this.#trancheInitiale();
    this.disposition.onglet('entete');
    this.rafraichir();
    this.app.publier(SUJET_ATTENTE, {});
    this.app.message(texte('document_btp.page.cree_hors_ligne', { type: type.tyd_libelle }), 'avertissement');
  }

  /**
   * Création : une tranche vide d'emblée pour commencer la saisie ; hors pile d'annulation, le document reste « non
   * modifié » tant qu'on n'y saisit rien (la tranche n'est enregistrée qu'avec la première saisie).
   */
  #trancheInitiale() {
    const id = this.editeur?.insererTrancheVide();
    if (id) this.editeur.allerA(id, { focus: false });
  }

  /**
   * « Ajouter une ligne » sous la grille (T1223d, S12-2) : élément après la ligne courante, dans la tranche si c'en est
   * une, sinon à la fin ; la saisie s'ouvre aussitôt sur la nouvelle ligne, comme avec le raccourci.
   */
  ajouterLigne() {
    const ed = this.editeur;
    const { ref, position, memeType } = referenceAjout(ed.saisie.lignes, ed.grille.courant);
    ed.grille.inserer(position, ref, { memeType });
  }

  async nouveau(code) {
    const type = this.types.find((t) => t.tyd_code === code);
    if (!type) throw new Error(texte('document_btp.page.type_inconnu', { code }));
    // Situation, facture d'avancement (menu des ventes) : créée depuis le marché choisi ; abandon : retour à la liste.
    if (TYPES_AVANCEMENT_MARCHE.includes(code)) {
      const d = await creerDepuisMarche(this.app, { code, libelle: type.tyd_libelle, marche: Number(this.requete.marche) || null });
      if (!d) { await this.app.naviguer(`/liste/${code === TYPE_DOCUMENT.V_FACTURE_AVT ? 'factures' : 'situations'}`); return; }
      this.app.routeur.remplacerUrl(urlDocument(d.ent_id));
      await this.chargerDocument(d.ent_id);
      this.app.publier(SUJET_FENETRE.ENREGISTRE, { type: code, ids: [d.ent_id], cree: true });
      this.app.message(texte('document_btp.page.cree', { type: type.tyd_libelle, numero: d.ent_numero ?? '' }));
      return;
    }
    if (this.app.apiPerdue) { await this.#nouveauHorsLigne(type); return; }
    // Tiers choisi ensuite dans l'annuaire du document (obligatoire à la validation).
    const cree = await api.creer({ ent_tyd_id: type.tyd_id, ent_tiers_id: null, ent_objet: nouveau(type.tyd_libelle) });
    this.app.routeur.remplacerUrl(urlDocument(cree.document.ent_id));
    await this.chargerDocument(cree.document.ent_id);
    this.creee = cree.document.ent_id;
    this.#trancheInitiale();
    this.disposition.onglet('entete');
    this.app.publier(SUJET_FENETRE.ENREGISTRE, { type: code, ids: [cree.document.ent_id], cree: true });
    this.app.message(texte('document_btp.page.cree', { type: type.tyd_libelle, numero: cree.document.ent_numero ?? '' }));
  }

  /**
   * Enregistrement en un seul appel : le client envoie ses résultats, le serveur recalcule, compare,
   * renvoie les ID définitifs et les écarts. La pile d'annulation est conservée.
   */
  /** Document ouvert depuis une liste : boutons ◀ ▶ vers ses voisins dans les lignes affichées (suite-liste.js). */
  #voisinage() {
    this.voisinage = voisins(urlDocument(this.params.id));
    if (!this.voisinage) return;
    const { rang, total, precedent, suivant } = this.voisinage;
    for (const [action, cible] of [['precedent', precedent], ['suivant', suivant]]) {
      const b = this.$(`[data-action="${action}"]`);
      b.hidden = !cible;
      b.title = texte(`document_btp.page.voisins.${action}`, { rang, total });
    }
  }

  /**
   * Menu contextuel de l'entête : boutons visibles et actifs de la barre (mêmes règles), puis actions du menu ▾, avec
   * leurs raccourcis ; le menu du navigateur reste sur les champs (copier, coller) et les liens.
   */
  #menuEntete(e) {
    if (e.defaultPrevented || e.target.closest('input, textarea, select, a, [contenteditable="true"]')) return;
    const touches = {
      enregistrer: ['enregistrer', 'application'], precedent: ['precedente', 'application'], suivant: ['suivante', 'application'],
      annuler: ['annuler', 'grille'], retablir: ['retablir', 'grille'],
    };
    const element = (b) => {
      const [code, groupe] = touches[b.dataset.action] ?? [b.dataset.action, 'document'];
      // Bouton à texte : son texte ; bouton à icône : l'icône et son libellé (bulle sans le rappel de touche).
      const texteBouton = b.textContent.trim();
      const libelle = b.getAttribute('role') === 'menuitem' || (!b.classList.contains('bouton-icone') && /\p{L}{2}/u.test(texteBouton)) ? texteBouton
        : `${texteBouton} ${(b.getAttribute('aria-label') ?? b.title).replace(/\s*\([^)]*\)\s*$/, '')}`;
      return { libelle, titre: b.title, raccourci: libelleRaccourci(code, groupe), actif: !b.disabled, action: () => b.click() };
    };
    this.rendreValidation();
    const barre = this.conteneur.querySelector('.document-barre');
    const visibles = (selecteur) => [...barre.querySelectorAll(selecteur)].filter((b) => !b.hidden && !b.closest('[hidden]:not([data-menu-actions])'));
    ouvrirMenuContextuel(e, [
      ...visibles('button[data-action]:not([role="menuitem"])').map(element),
      { separateur: true },
      ...visibles('[data-menu-actions] button[data-action]').map(element),
    ]);
  }

  /** Document précédent ou suivant de la liste d'origine, à la place de celui-ci (modifications en cours : confirmation). */
  precedent() { if (this.voisinage?.precedent) this.app.naviguer(this.voisinage.precedent, { remplacer: true }); }

  suivant() { if (this.voisinage?.suivant) this.app.naviguer(this.voisinage.suivant, { remplacer: true }); }

  /**
   * Un seul enregistrement à la fois : demandé pendant un autre (double clic, « Enregistrer puis valider » trop rapide),
   * il l'attend, puis n'enregistre que ce qui a changé depuis ; deux envois de la même version finiraient en conflit.
   */
  async enregistrer() {
    if (this.enregistrementEnCours) {
      await this.enregistrementEnCours.catch(() => {});
      if (!this.modifiee) return;
      await this.enregistrer();
      return;
    }
    // Rien de changé : pas de nouvelle version (T1223d, Q5). Pièce tout juste créée : enregistrée pour être gardée.
    if (!this.modifiee && !this.attente && !this.importEnCours && this.pieceModifiable && this.creee !== this.editeur.saisie.document.ent_id) {
      this.app.message(texte('document_btp.page.rien_a_enregistrer'), 'info');
      return;
    }
    this.enregistrementEnCours = this.#enregistrerSaisie();
    try { await this.enregistrementEnCours; } finally { this.enregistrementEnCours = null; }
  }

  async #enregistrerSaisie() {
    if (this.$('[data-action="enregistrer"]').disabled) return;
    if (this.importEnCours) { await creerDepuisImport(this); return; }
    const ed = this.editeur;
    const r = ed.resultat;
    const envoi = {
      document: r.document, lignes: r.lignes, metres: r.metres, variables: r.variables, ventilations: r.ventilations ?? [],
      ventilations_lignes: r.ventilations_lignes ?? [], version_moteur_client: VERSION_MOTEUR,
    };
    const compte = this.app.utilisateur();
    const id = ed.saisie.document.ent_id;
    // Serveur injoignable, ou document créé hors ligne : enregistré sur ce poste, puis envoyé s'il répond (la page
    // reprend la réponse par le sujet hors-ligne-envoye).
    if (this.app.apiPerdue || id < 0) {
      await this.#enregistrerSurPoste(envoi);
      if (!this.app.apiPerdue) {
        await envoyerDocument(this.app, compte, id).catch(async (e) => {
          if (estHorsLigne(e)) return;
          this.attente = await marquerAttente(compte, id, { etat: ETAT_ATTENTE.ERREUR, erreur: e.message });
          this.rafraichir();
          throw e;
        });
      }
      return;
    }
    const saisieEnvoyee = structuredClone(ed.entree(ed.saisie));
    const etapeEnvoyee = ed.magasin.pile.at(-1);
    let rep;
    try {
      rep = await api.enregistrer(id, envoi);
    } catch (e) {
      if (estHorsLigne(e)) { await this.#enregistrerSurPoste(envoi); return; }
      // Saisie hors ligne refusée (version du serveur changée) : gardée sur ce poste, à fusionner (/fusion/document/:id).
      if (this.attente && e.statut === 409) { this.attente = await marquerAttente(compte, id, { etat: ETAT_ATTENTE.CONFLIT, erreur: e.message }); this.rafraichir(); }
      // Même refus en ligne (T1223a, lot 13) : la saisie est gardée sur ce poste, en conflit, et la fusion proposée.
      else if (e.statut === 409) { await this.garderEnConflit(envoi, e); return; }
      throw e;
    }
    // Saisie hors ligne de ce document : remplacée par cet enregistrement.
    if (this.attente) {
      await retirerAttente(compte, id).catch(() => {});
      this.attente = null;
      this.app.publier(SUJET_ATTENTE, {});
    }
    this.creee = null;
    // Champ de l'entête modifié pendant l'envoi : gardé, et encore à enregistrer (B1226B-M14 : la réponse l'effaçait).
    const continuee = ed.magasin.pile.at(-1) !== etapeEnvoyee;
    this.#appliquerReponse(rep, continuee);
    this.avertissementsServeur = depassementsServeur(rep.avertissements);
    if (this.notifications) { this.notifications.cache = null; this.notifications.rendre(); }
    this.dernierEnvoi = { entree: saisieEnvoyee, client: envoi, serveur: rep.document };
    this.marque = continuee ? etapeEnvoyee : ed.magasin.pile.at(-1);
    this.rafraichir();
    // Rafraîchissement ciblé de la ligne du document dans les listes (cette fenêtre et les autres).
    this.app.publier(SUJET_FENETRE.ENREGISTRE, { type: rep.document.document.ent_tyd_id, ids: [rep.document.document.ent_id] });
    this.app.message(rep.ecarts.length ? texte('document_btp.page.enregistre_ecarts', { nombre: rep.ecarts.length }) : texte('document_btp.page.enregistre', { version: rep.document.document.ent_version }),
      rep.ecarts.length ? 'avertissement' : 'succes');
  }

  /**
   * Enregistrement refusé en ligne (409 : document modifié entre-temps, T1223a lot 13, Q25) : la saisie est gardée sur
   * ce poste en conflit (comme une saisie hors ligne refusée) ; « Comparer et fusionner » ouvre la fusion.
   */
  async garderEnConflit(envoi, erreur) {
    const compte = this.app.utilisateur();
    const id = this.editeur.saisie.document.ent_id;
    await ecrireAttente(this.#entreeAttente(envoi));
    this.attente = await marquerAttente(compte, id, { etat: ETAT_ATTENTE.CONFLIT, erreur: erreur.message });
    this.marque = this.editeur.magasin.pile.at(-1);
    this.rafraichir();
    this.app.publier(SUJET_ATTENTE, {});
    if (await confirmer(texte('document_btp.page.conflit.message', { message: erreur.message }),
      { titre: texte('document_btp.page.conflit.titre'), ok: texte('document_btp.page.conflit.fusionner') })) {
      this.app.naviguer(urlAttente({ etat: ETAT_ATTENTE.CONFLIT, id_local: id }));
    }
  }

  /** Réponse de l'enregistrement appliquée à l'éditeur ; `identiteSeule` : l'entête saisi depuis l'envoi est gardé. */
  #appliquerReponse(rep, identiteSeule) {
    const ed = this.editeur;
    // Correspondance appliquée avant le rendu : la grille ne trouvait plus sa ligne courante (identifiant provisoire),
    // sélectionnait le titre, et le métré ouvert se fermait (B1226B-M4).
    ed.magasin.appliquerServeur((d) => {
      const map = appliquerReponse(d, rep, { identiteSeule });
      if (this.selection !== null) this.selection = map(this.selection);
      ed.grille.courant = map(ed.grille.courant);
      ed.grille.selection = ed.grille.selection.map(map);
      this.metre?.correspondre(map, map.metre);
    });
    this.ecarts = rep.ecarts?.length ? rep.ecarts : null;
  }

  /** Entrée de la file hors ligne pour la saisie en cours (dernier résultat du moteur et contenu de l'éditeur). */
  #entreeAttente(envoi) {
    const ed = this.editeur;
    const doc = ed.saisie.document;
    const r = ed.resultat;
    return {
      compte: this.app.utilisateur(), id_local: doc.ent_id, id: doc.ent_id > 0 ? doc.ent_id : null,
      envoi: envoi ?? {
        document: r.document, lignes: r.lignes, metres: r.metres, variables: r.variables, ventilations: r.ventilations ?? [],
        ventilations_lignes: r.ventilations_lignes ?? [], version_moteur_client: VERSION_MOTEUR,
      },
      saisie: structuredClone(ed.saisie), depart: this.depart ?? null, type_code: ed.definition.type?.tyd_code ?? null,
      libelle: `${ed.definition.type?.tyd_libelle ?? texte('document_btp.page.document')} ${doc.ent_numero ?? texte('document_btp.page.cree_hors_ligne_numero')}`, etat: ETAT_ATTENTE.ATTENTE,
    };
  }

  /** Enregistrement sur ce poste (serveur injoignable) : la saisie part dès le retour de l'API. */
  async #enregistrerSurPoste(envoi) {
    this.attente = await ecrireAttente(this.#entreeAttente(envoi));
    this.marque = this.editeur.magasin.pile.at(-1);
    this.rafraichir();
    this.app.publier(SUJET_ATTENTE, {});
    if (this.app.apiPerdue) this.app.message(texte('document_btp.page.serveur_injoignable'), 'avertissement');
  }

  /** Saisie hors ligne envoyée (cette fenêtre ou une autre) : identifiants définitifs, numéro, verrou repris. */
  #surEnvoiHorsLigne({ compte, id_local: idLocal, id, rep }) {
    const ed = this.editeur;
    if (!ed || compte !== this.app.utilisateur() || ed.saisie.document.ent_id !== idLocal) return;
    // Saisie continuée depuis l'envoi : elle reste à enregistrer, seule l'identité de l'entête est reprise.
    const modifiee = this.modifiee;
    this.#appliquerReponse(rep, modifiee);
    if (!modifiee) this.marque = ed.magasin.pile.at(-1);
    this.attente = null;
    this.depart = null;
    if (idLocal !== id) this.app.routeur.remplacerUrl(urlDocument(id));
    this.rafraichir();
    this.prendreVerrou().catch(() => {});
    this.app.publier(SUJET_FENETRE.ENREGISTRE, { type: ed.definition.type?.tyd_code, ids: [id], cree: idLocal !== id });
    this.app.message(texte('document_btp.page.envoye_serveur', { type: ed.definition.type?.tyd_libelle ?? texte('document_btp.page.document'), numero: rep.document.document.ent_numero ?? '' }), 'succes');
  }

  async arbitrer(decision, commentaire) {
    const e = this.dernierEnvoi;
    const rep = await api.casTest({
      ent_id: this.editeur.saisie.document.ent_id, cas_decision: decision, cas_commentaire: commentaire || null,
      version_client: VERSION_MOTEUR, document_entree: e.entree, resultat_client: e.client, resultat_serveur: e.serveur, ecarts: this.ecarts,
    });
    this.ecarts = null;
    this.rafraichir();
    this.app.message(texte(decision === 'S' ? 'document_btp.page.cas_serveur' : 'document_btp.page.cas_anomalie', { numero: rep.cas_id }), 'succes');
  }

  /**
   * Rattachement à la structure (marché → chantier → affaire complétés). Document modifiable : modification de la
   * saisie (enregistrée avec le document) ; validé : classement direct, sans toucher au contenu.
   */
  async rattacher(r) {
    const ed = this.editeur;
    const complet = completerRattachement(r, this.structure ?? { chantiers: [], marches: [] });
    if (this.#modifiable() && !this.bloque && !ed.magasin.lectureSeule) {
      const projetAvant = Number(ed.saisie.document.ent_projet_id) || null;
      ed.magasin.modifier((b) => { Object.assign(b.document, complet); }, texte('document_btp.etapes.rattachement'));
      // Annuaire encore vide (tiers seul) : intervenants du marché ou du chantier repris d'office.
      if (this.panneaux.intervenantsDocument().length <= 1) {
        const n = await this.panneaux.reprendreIntervenants();
        if (n) this.app.message(texte('document_btp.page.intervenants_repris', { nombre: n }));
      }
      // Projet nouvellement rattaché : client et adresse d'une pièce de vente (M9).
      if (complet.ent_projet_id && Number(complet.ent_projet_id) !== projetAvant) this.panneaux.appliquerProjet();
      return;
    }
    const doc = ed.saisie.document;
    Object.assign(doc, await this.servicesStructure.rattacher(doc.ent_id, complet));
    this.app.publier(SUJET_FENETRE.ENREGISTRE, { ids: [doc.ent_id] });
    // Sans nouveau calcul, les notifications gardées en cache compareraient encore l'ancien chantier.
    if (this.notifications) { this.notifications.cache = null; this.notifications.rendre(); }
    this.app.message(texte('document_btp.page.rattachement_enregistre'), 'succes');
    this.rafraichir();
  }

  /**
   * Onglet Pièces : documents de la GED liés au document (type du document, groupe des indices : les pièces suivent
   * les nouveaux indices), marquage des pièces jointes à envoyer (module Mail). Recréé quand le document change.
   */
  /** Clé de l'onglet Traçabilité : document et version (rafraîchi après un enregistrement ou une validation). */
  cleTracabilite() {
    const d = this.editeur?.saisie.document;
    return d ? `${d.ent_id}-${d.ent_version}-${this.importEnCours ? 'import' : ''}-${this.editeur.vue?.debogage ? 'dbg' : ''}` : null;
  }

  afficherTracabilite() {
    const zone = this.$('#tracabilite');
    const d = this.editeur?.saisie.document;
    if (!d) return;
    this.tracabiliteCle = this.cleTracabilite();
    if (this.importEnCours) { tracabiliteImport(this, zone); return; }
    if (!d.ent_id) { zone.innerHTML = `<p class="aide">${texteHtml('document_btp.page.tracabilite_indisponible')}</p>`; return; }
    afficherTracabilite(zone, {
      entId: d.ent_id, ged: this.servicesGed, debogage: Boolean(this.editeur.vue?.debogage),
      montantsMasques: montantsVenteMasques(this.app, this.editeur.definition.type),
      // Relances faites (module Relances actif, droit de lecture) : pièce et indices de son groupe.
      relances: this.app.moduleActif(MODULE_FACULTATIF.RELANCE) && this.app.peut('relances', ACTION_DROIT.CONSULTER) ? { piece: d.ent_id, groupe: d.ent_groupe_id ?? d.ent_id } : null,
      naviguer: (url, e) => this.app.naviguer(url, { nouvelleFenetre: Boolean(e?.ctrlKey || e?.shiftKey) }),
      // Réutilisation du fichier source conservé : nouvelle vérification dans une autre fenêtre.
      reimporter: (o) => this.app.naviguer(`${formatImport(o.dor_format).page}?ged=${o.dor_fichier_id}`, { nouvelleFenetre: true }),
      // Restauration d'une version : document modifiable par cet utilisateur et non bloqué par un autre (verrou).
      restaurer: this.#modifiable() && !this.editeur.magasin.lectureSeule ? (h) => this.restaurerVersion(h).catch((x) => this.app.erreur(x)) : null,
      // Lignes écrites par un agent IA (module MCP actif) : « 🤖 via <client> ».
      origines: this.app.moduleActif(MODULE_FACULTATIF.MCP) ? () => this.#originesAgent(d.ent_id) : null,
    }).catch((x) => { zone.innerHTML = `<p class="erreur">${echapper(x.message)}</p>`; });
  }

  /**
   * Onglet Chronologie (facturation électronique) : proposé si le module est actif, si l'utilisateur consulte le nœud et
   * si la pièce enregistrée est liée à au moins un flux (lu une fois par pièce) ; rafraîchi à chaque version.
   */
  async #majOngletChronologie() {
    const bouton = this.$('[data-onglet-vue="chronologie"]');
    const entId = this.editeur?.saisie.document.ent_id;
    const moduleActif = this.app.moduleActif(MODULE_FACULTATIF.FACTURE_ELECTRONIQUE);
    const peutConsulter = this.app.peut(NOEUD_FE, ACTION_DROIT.CONSULTER);
    if (!bouton) return;
    // Onglet masqué alors qu'il était retenu (pièce sans flux, module désactivé) : retour à l'entête.
    const masquer = () => { bouton.hidden = true; if (this.disposition?.p.onglet === 'chronologie') this.disposition.onglet('entete'); };
    if (!moduleActif || !peutConsulter || !(entId > 0)) { masquer(); return; }
    if (this.chronologiePiece !== entId) {
      this.chronologiePiece = entId;
      this.chronologieFlux = [];
      try { this.chronologieFlux = (await apiFe.flux(requeteFluxPiece(entId))) ?? []; } catch { /* sans flux lisible : onglet masqué */ }
    }
    if (this.editeur?.saisie.document.ent_id !== entId) return;
    if (!ongletChronologieVisible({ moduleActif, peutConsulter, entId, flux: this.chronologieFlux })) { masquer(); return; }
    bouton.hidden = false;
    if (this.disposition?.p.onglet === 'chronologie' && this.chronologieCle !== this.cleTracabilite()) this.afficherChronologie();
  }

  /** Onglet Chronologie : étapes des flux de la pièce (composant du module) et historique des versions du document. */
  afficherChronologie() {
    const zone = this.$('#vue-chronologie');
    const d = this.editeur?.saisie.document;
    if (!zone || !d?.ent_id) return;
    this.chronologieCle = this.cleTracabilite();
    afficherChronologieDocument(zone, {
      entId: d.ent_id, apiFe,
      historique: async () => (await api.tracabilite(d.ent_id))?.historique ?? [],
      ouvrirFlux: (id, nouvelleFenetre) => this.app.naviguer(`/facture-electronique?flux=${id}`, { nouvelleFenetre }),
      peutModifier: this.app.peut(NOEUD_FE, ACTION_DROIT.MODIFIER),
      message: (m) => this.app.message(m, 'succes'),
      erreur: (e) => this.app.erreur(e),
    }).catch((x) => { zone.innerHTML = `<p class="erreur">${echapper(x.message)}</p>`; });
  }

  /**
   * Aperçu de l'édition dans une autre fenêtre (modèle du type ou modèle donné : rapport des frais annexes) : l'édition lit
   * le document enregistré, les modifications en cours n'y sont pas.
   */
  async apercu(modele = null) {
    const id = this.editeur?.saisie.document.ent_id;
    if (!id || id < 0) { this.app.message(texte('document_btp.page.enregistrer_avant_edition'), 'avertissement'); return; }
    if (this.modifiee) this.app.message(texte('document_btp.page.apercu_non_enregistre'), 'avertissement');
    if (!await confirmerVersionRemplacee({ document: this.editeur.saisie.document, statut: this.codeStatut(), action: 'edition', confirmer })) return;
    this.app.naviguer(`/edition?source=document&id=${id}${modele ? `&modele=${modele}` : ''}`, { nouvelleFenetre: true });
  }

  /**
   * Version précédente rechargée dans l'éditeur (une étape annulable par Ctrl+Z) : l'utilisateur la vérifie, puis
   * l'enregistre comme toute modification ; tant qu'elle n'est pas enregistrée, rien ne change sur le serveur.
   */
  async restaurerVersion(h) {
    const ed = this.editeur;
    const quand = formatDateHeure(h.his_date);
    if (!await confirmer(texte(this.modifiee ? 'document_btp.page.restauration.confirmer_modifie' : 'document_btp.page.restauration.confirmer', { version: h.his_version, date: quand }))) return;
    const v = await api.versionDocument(h.his_id);
    const s = saisieRestauree(v.his_instantane, ed.saisie);
    ed.magasin.modifier((d) => {
      d.document = s.document;
      for (const t of TABLES_RESTAUREES) d[t] = s[t];
    }, texte('document_btp.page.restauration.etape', { version: h.his_version }));
    this.disposition.onglet('lignes');
    this.app.message(texte('document_btp.page.restauration.faite', { version: h.his_version, date: quand }), 'succes');
  }

  /** Onglet Règlements : échéancier modifiable, règlements et imputations, déductions d'acompte (documents/reglements-document.js). */
  afficherReglements() {
    const zone = this.$('#vue-reglements');
    if (!this.editeur?.saisie.document) return;
    this.reglementsCle = this.cleTracabilite();
    afficherReglements(zone, { app: this.app, page: this, modes: this.panneaux?.modesReglement?.() ?? [] })
      .catch((x) => { zone.innerHTML = `<p class="erreur">${echapper(x.message)}</p>`; });
  }

  /**
   * Onglet Suivi (D7) : hauteur de la partie Suivi (séparateur à glisser, double-clic : moitié) et partie réduite à son
   * titre (bouton de chaque partie, une seule à la fois), gardées dans le navigateur (préférence `suiviDocument`).
   */
  #lierSuivi() {
    const vue = this.$('#vue-suivi');
    const crm = vue.querySelector('.suivi-crm');
    const p = { hauteur: null, reduite: null, ...(lirePreferences().suiviDocument ?? {}) };
    const appliquer = () => {
      crm.style.flexBasis = p.hauteur ? `${p.hauteur}px` : '';
      vue.querySelectorAll('[data-partie]').forEach((x) => x.classList.toggle('reduite', x.dataset.partie === p.reduite));
      vue.querySelectorAll('[data-reduire-partie]').forEach((b) => {
        const reduite = b.dataset.reduirePartie === p.reduite;
        b.innerHTML = iconeHtml(reduite ? 'document_deplier' : 'replier');
        b.title = texte(reduite ? 'document_btp.page.suivi.deplier' : 'document_btp.page.suivi.reduire');
        b.setAttribute('aria-expanded', String(!reduite));
      });
    };
    const memoriser = () => { ecrirePreferences({ suiviDocument: p }); appliquer(); };
    separateurZones(vue.querySelector('[data-sep-suivi]'), {
      cible: crm, axe: 'y', min: 80, max: () => vue.clientHeight - 80,
      appliquer: (_c, h) => { p.hauteur = h; p.reduite = null; appliquer(); },
      surFin: memoriser, surDoubleClic: () => { p.hauteur = null; memoriser(); },
    });
    vue.querySelectorAll('[data-reduire-partie]').forEach((b) => b.addEventListener('click', () => {
      p.reduite = p.reduite === b.dataset.reduirePartie ? null : b.dataset.reduirePartie;
      memoriser();
    }));
    appliquer();
  }

  /** Onglet Suivi (module CRM) : notes, tâches et courriels du document, tous indices confondus (groupe d'indices). */
  afficherSuivi() {
    if (!this.app.moduleActif(MODULE_FACULTATIF.CRM)) return;
    const zone = this.$('#suivi-crm');
    const d = this.editeur?.saisie.document;
    if (!d?.ent_id) { zone.innerHTML = `<p class="aide">${texteHtml('document_btp.page.suivi_indisponible')}</p>`; return; }
    const id = String(d.ent_groupe_id ?? d.ent_id);
    if (this.suivi && this.suiviId === id) return;
    this.suivi?.fermer();
    this.suiviId = id;
    zone.replaceChildren();
    this.suivi = new PanneauSuivi(zone, { app: this.app, type: 'document', id, libelle: d.ent_numero ?? '' });
    this.suivi.ouvrir().catch((x) => { zone.innerHTML = `<p class="erreur">${echapper(x.message)}</p>`; });
  }

  afficherPieces() {
    const zone = this.$('#vue-pieces');
    const d = this.editeur?.saisie.document;
    if (!d) return;
    if (this.importEnCours) { zone.innerHTML = `<p class="aide">${texteHtml('document_btp.page.pieces_import')}</p>`; return; }
    const cle = `${d.ent_tyd_id}-${d.ent_groupe_id ?? d.ent_id}`;
    if (this.ged && this.gedCle === cle) return;
    this.ged?.detruire?.();
    zone.replaceChildren();
    if (!this.servicesGed) { zone.innerHTML = `<p class="aide">${texteHtml('document_btp.page.ged_absente')}</p>`; return; }
    const type = this.editeur.definition.type;
    this.gedCle = cle;
    // Arborescence : le document est la racine, ses documents enfants (transformations, copies) sont des dossiers.
    const contexte = { type_element: type?.tyd_code ?? 'document', id_element: String(d.ent_groupe_id ?? d.ent_id), libelle: `${type?.tyd_libelle ?? texte('document_btp.page.document')} ${d.ent_numero ?? ''}`.trim(), icone: icone('document_btp_piece_document') };
    this.ged = new ExplorateurGed(zone, {
      fournisseur: this.servicesGed, envoi: true, terrain: type?.tyd_famille === FAMILLE_DOCUMENT.EXECUTION, modifiable: true, admin: this.app.estAdmin(), utilisateur: this.app.utilisateur(), contexte,
      arborescence: this.servicesStructure ? new ArborescenceBtp(contexte, { structure: this.servicesStructure, entId: d.ent_id }) : null,
      ouvrirUrl: (url) => this.app.naviguer(url, { nouvelleFenetre: true }),
      message: (t, n) => this.app.message(t, n),
    });
  }

  /**
   * Erreur d'une action du document : les contrôles en cause (refus de validation) sont listés dans la fenêtre des
   * messages (I5), chacun avec « Aller » vers sa ligne.
   */
  /**
   * Erreur d'une action du document : un élément par erreur de l'API ; une ligne en cause → « Aller » à la ligne,
   * un champ hors des lignes (CHAMPS_ERREUR_DOCUMENT, I2) → « Aller » à l'onglet et au champ, encadré avec son onglet
   * jusqu'à la version suivante du document.
   */
  erreurDocument(e) {
    const ligne = (d) => (d.lig_id ? this.editeur?.saisie.lignes.find((l) => l.lig_id === d.lig_id) : null);
    const champ = (d) => (ligne(d) ? null : CHAMPS_ERREUR_DOCUMENT[d.code] ?? null);
    const details = Array.isArray(e?.details) ? e.details : [];
    this.erreursChamps = { version: this.editeur?.saisie.document.ent_version ?? null, codes: details.map((d) => d.code).filter((c) => CHAMPS_ERREUR_DOCUMENT[c]) };
    this.#marquerErreurs();
    this.app.erreur(e, {
      libelle: (d) => {
        const l = ligne(d);
        if (l) return texte('document_btp.page.erreur_ligne', { libelle: String(l.lig_libelle_brut ?? l.lig_code ?? '').slice(0, 60) || l.lig_id });
        const c = champ(d);
        return c ? texte(`document_btp.page.champs_erreur.${c.cle}`) : null;
      },
      aller: (d) => {
        if (ligne(d)) return () => { this.disposition.onglet('lignes'); this.editeur.allerA(d.lig_id); };
        return champ(d) ? () => this.allerChampErreur(d.code) : null;
      },
    });
  }

  /** Champs et onglets des erreurs du dernier refus encadrés (redessinés à chaque rendu ; oubliés à la version suivante). */
  #marquerErreurs() {
    const e = this.erreursChamps;
    if (e && e.version !== (this.editeur?.saisie.document.ent_version ?? null)) this.erreursChamps = null;
    this.$$('.champ-erreur').forEach((x) => x.classList.remove('champ-erreur'));
    this.$$('[data-onglet-vue].onglet-erreur').forEach((x) => x.classList.remove('onglet-erreur'));
    for (const code of this.erreursChamps?.codes ?? []) {
      const c = CHAMPS_ERREUR_DOCUMENT[code];
      this.elementErreur(c)?.classList.add('champ-erreur');
      this.$(`[data-onglet-vue="${c.onglet}"]`)?.classList.add('onglet-erreur');
    }
  }

  /** Élément encadré d'une erreur : le champ avec son libellé, sinon la section. */
  elementErreur(c) {
    const el = this.$(`#vue-${c.onglet}`)?.querySelector(c.selecteur);
    return el?.closest('label, fieldset') ?? el ?? null;
  }

  /** Va au champ d'une erreur : onglet, défilement, saisie active, signalé une fois. */
  allerChampErreur(code) {
    const c = CHAMPS_ERREUR_DOCUMENT[code];
    if (!c) return;
    this.disposition.onglet(c.onglet);
    const el = this.elementErreur(c);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.querySelector('input:not([type=hidden]):not([disabled]), select, textarea, button')?.focus({ preventScroll: true });
    el.classList.remove('signale');
    void el.offsetWidth;
    el.classList.add('signale');
    el.addEventListener('animationend', () => el.classList.remove('signale'), { once: true });
  }

  /**
   * « Valider » (« Approuver » si la règle APPROBATION est active : même route, même droit), ou « Demander la
   * validation » sans le droit VALIDER. Relu à l'ouverture des menus : l'état du serveur change sans rafraîchir la page.
   */
  rendreValidation() {
    if (!this.editeur) return;
    const { definition, saisie } = this.editeur;
    const etat = etatValidation(this.app, { definition, document: saisie.document, modifiable: this.pieceModifiable });
    const valider = this.$('[data-action="valider"]');
    valider.hidden = !etat.valider;
    valider.disabled = !this.pieceModifiable;
    valider.textContent = texte(definition.regles?.APPROBATION && definition.type?.tyd_famille !== FAMILLE_DOCUMENT.SOUS_TRAITANCE ? 'document_btp.page.actions.approuver' : 'document_btp.page.actions.valider');
    const direct = this.$('[data-valider-direct]');
    direct.hidden = valider.hidden || valider.disabled || definition.type?.tyd_famille !== FAMILLE_DOCUMENT.STOCK;
    direct.textContent = valider.textContent;
    const demander = this.$('[data-action="demander-validation"]');
    demander.hidden = !etat.demander;
    demander.disabled = !etat.active;
    demander.title = texte(this.app.apiPerdue ? 'document_btp.page.demande_validation.hors_ligne' : 'document_btp.page.actions.demander_validation_aide');
  }

  /** Tâche du CRM préremplie, à prendre par un service (dans une autre fenêtre) ; pièce enregistrée d'abord. */
  async demanderValidation() {
    const ed = this.editeur;
    if (!etatValidation(this.app, { definition: ed.definition, document: ed.saisie.document, modifiable: this.pieceModifiable }).demander) return;
    const horsLigne = () => this.app.message(texte('document_btp.page.demande_validation.hors_ligne'), 'avertissement');
    if (this.app.apiPerdue) { horsLigne(); return; }
    // Saisie gardée sur ce poste : le serveur n'a pas encore cette version.
    if (this.modifiee || this.attente) {
      if (!await confirmer(texte('document_btp.page.demande_validation.enregistrer'))) return;
      await this.enregistrer();
      if (this.attente) { horsLigne(); return; }
      if (this.modifiee) return;
    }
    this.app.naviguer(urlDemandeValidation(this.pieceDemandee()), { nouvelleFenetre: true });
  }

  /** Pièce ouverte, telle que la décrit une demande (validation, nouvel indice). */
  pieceDemandee() {
    const ed = this.editeur;
    return { document: ed.saisie.document, type: ed.definition.type, totalHt: ed.resultat.document.ent_total_ht };
  }

  async valider() {
    const ed = this.editeur;
    // Bouton masqué, mais raccourci personnalisé possible.
    if (!peutValider(ed.definition)) { this.app.message(texte('document_btp.page.demande_validation.sans_droit'), 'avertissement'); return; }
    if (this.modifiee && !await confirmer(texte('document_btp.page.valider_enregistrer'))) return;
    // Commande client : marché obligatoire (sauf commande intermédiaire d'un devis facturé directement).
    const d = ed.saisie.document;
    // Chantier et marché choisis ne sont créés et rattachés qu'après la dernière confirmation (B1226A-M33, B1226B-N6 :
    // « Annuler » laissait un chantier et un marché).
    let finirMarche = null;
    if (ed.definition.type?.tyd_code === TYPE_DOCUMENT.V_COMMANDE && !d.ent_marche_id && !d.ent_intermediaire && !(finirMarche = await this.choisirMarche())) return;
    // Commande de sous-traitance : marché de sous-traitance du sous-traitant obligatoire (ST2, ST4) ; une commande issue
    // d'une commande client garde son marché de vente, proposé comme marché lié.
    if (ed.definition.type?.tyd_code === TYPE_DOCUMENT.T_COMMANDE && !(await this.marcheSousTraitanceValable(d))) {
      finirMarche = await this.choisirMarcheSousTraitance({ differer: true });
      if (!finirMarche) return;
    }
    // Frais annexes : à la validation, la ventilation est figée en clés de ligne ; les clés orphelines sont supprimées.
    const orphelines = messagesFrais(ed.resultat).filter((m) => m.code === 'FA_CLE_ORPHELINE' || m.code === 'FA_CLE_BLOQUEE');
    if (orphelines.length && !await confirmer(texte('document_btp.page.valider_cles', { nombre: orphelines.length, liste: orphelines.map((m) => `${icone('document_puce')} ${m.message}`).join('\n') }))) return;
    if (this.modifiee) await this.enregistrer();
    // Enregistrement refusé (document modifié entre-temps) : à fusionner d'abord, rien n'est validé.
    if (this.attente?.etat === ETAT_ATTENTE.CONFLIT) return;
    // Contrôles de gestion (lot 6 des règles) : avertissements non bloquants, l'utilisateur choisit ; marge nette
    // rappelée sur une vente directe.
    const precision = ed.saisie.document.ent_precision_montant ?? 2;
    const avancement = await this.resumeAvancement(precision);
    const base = avancement ?? await this.resumeAchat(precision) ?? await this.resumeOrdre() ?? await this.resumeVente(precision);
    // Facture émise en facture électronique : la fenêtre dit si elle part aussitôt vers la plateforme (B1225B, M1).
    const fe = await this.rappelEmissionFe();
    const resume = base || fe.lignes.length ? [...(base ?? []), ...fe.lignes] : null;
    let differer = fe.differee;
    const rappel = {
      marge: avancement ? null : margeAffichee(ed), precision, resume,
      complement: fe.choix ? complementEnvoiDiffere(differer, (v) => { differer = v; }) : null,
    };
    if (!(await confirmerAvertissements(ed.saisie.document.ent_id, ACTION_DROIT.VALIDER, texte('document_btp.page.actions.valider'), rappel))) return;
    if (finirMarche) await finirMarche();
    if (differer !== fe.differee) ed.magasin.modifier((b) => { b.document.ent_fe_differe = differer; }, texte('document_btp.panneaux.fe_differe'));
    if (finirMarche || differer !== fe.differee) {
      if (this.modifiee) await this.enregistrer();
      if (this.attente?.etat === ETAT_ATTENTE.CONFLIT) return;
    }
    // Facture d'achat : son prix devient le dernier PA de la bibliothèque, quel que soit le lieu de livraison ; un prix
    // plus bas (remise ponctuelle ?) est d'abord demandé à l'utilisateur (B1226A-M27, Q8).
    const ecartsPa = ed.definition.type?.tyd_code === TYPE_DOCUMENT.A_FACTURE && ed.mettreAJourPa ? await ed.lignesEcartPa() : null;
    let rep;
    try {
      rep = await api.valider(ed.saisie.document.ent_id, ed.saisie.document.ent_version);
    } catch (e) {
      const piece = { document: ed.saisie.document, type: ed.definition.type, totalHt: ed.resultat.document.ent_total_ht };
      if (await proposerDemandeApresRefus(this.app, e, piece)) return;
      throw e;
    }
    if (ecartsPa) {
      try {
        if (ecartsPa.plusCher.length) await ed.mettreAJourBibliotheque(ecartsPa.plusCher, { demander: false });
        if (ecartsPa.moinsCher.length) await ed.mettreAJourBibliotheque(ecartsPa.moinsCher, { titre: texte('document_btp.editeur.ecart_pa.titre_moins_cher') });
      } catch (x) { this.app.message(x.message, 'erreur'); }
    }
    await this.chargerDocument(rep.document.document.ent_id);
    this.app.publier(SUJET_FENETRE.ENREGISTRE, { ids: [rep.document.document.ent_id] });
    if (this.emissionFe?.types?.[ed.definition.type?.tyd_code]) this.#suivreEnvoiFe(rep.document.document.ent_id);
    const statut = this.editeur.definition.statuts?.find((s) => s.std_id === rep.document.document.ent_std_id)?.std_libelle ?? '';
    this.app.message(texte('document_btp.page.valide', { numero: rep.document.document.ent_numero, statut }), 'succes');
  }

  /**
   * L'émission automatique part après la réponse de la validation (tâche de fond, toutes les 15 secondes) : état relu à
   * intervalles croissants tant qu'elle n'est pas partie, « envoi en cours » affiché et « Émettre » masqué d'ici là
   * (B1226A-M11, B1226B-M11).
   */
  async #suivreEnvoiFe(id) {
    this.envoiFeSuivi = id;
    for (const secondes of [3, 7, 10, 15, 25, 40]) {
      await this.rendreEnvoiFe({ relire: true });
      if (this.envoiFeEtat && this.envoiFeEtat.etat !== ETAT_EMISSION_FE.A_EMETTRE) break;
      await new Promise((r) => { setTimeout(r, secondes * 1000); });
      if (this.envoiFeSuivi !== id || this.editeur?.saisie.document.ent_id !== id || !this.conteneur?.isConnected) return;
    }
    this.envoiFeSuivi = null;
    await this.rendreEnvoiFe({ relire: true });
  }

  /** Lot 24 : pastille de l'émission de la pièce validée et bouton « Émettre » ; `relire` force une nouvelle lecture. */
  rendreEnvoiFe({ relire = false } = {}) {
    if (relire) this.envoiFeCle = null;
    return rendreEnvoiFe(this, {
      zone: this.$('.document-envoi-fe'), moduleActif: this.app.moduleActif(MODULE_FACULTATIF.FACTURE_ELECTRONIQUE),
      peutConsulter: this.app.peut(NOEUD_FE, ACTION_DROIT.CONSULTER), peutModifier: this.app.peut(NOEUD_FE, ACTION_DROIT.MODIFIER),
      types: this.emissionFe?.types, lire: (id) => api.envoiFeDocument(id), emettre: (id) => api.emettreFeDocument(id), confirmer,
      controler: (id) => api.controleFeDocument(id),
      enCours: (id) => this.envoiFeSuivi === id,
      surEtat: () => marquerEmiseFe(this, this.$('.document-completude-fe')),
      // Numéro d'engagement complété après la validation, tant que la facture n'est pas partie (B1226B-N4).
      saisir, engagement: async (id, numero) => { await api.engagementFeDocument(id, numero); await this.chargerDocument(id); this.#suivreEnvoiFe(id); },
      // « Voir le détail » d'un échec pour écarts bloquants : bandeau de complétude déplié (T1223c, lot 18).
      voirControle: () => {
        const d = this.$('.document-completude-fe details');
        if (d) { d.open = true; d.scrollIntoView?.({ block: 'nearest' }); }
      },
      erreur: (x) => this.app.erreur(x),
      // Lot 25 : avoir interne d'une facture rejetée ou refusée (fenêtre du socle), pièces liées ouvertes dans une fenêtre.
      annuler: (id, transmission) => api.annulerFeDocument(id, transmission), dialogue: ouvrirDialogue,
      ouvrir: (id) => this.app.naviguer(urlDocument(id), { nouvelleFenetre: true }),
      apresAnnulation: (r) => this.#apresAvoirInterne(r),
    });
  }

  /** Code et libellé du chantier du document (null : sans chantier, ou référentiel hors d'atteinte). */
  async libelleChantier(d) {
    if (!d.ent_chantier_id || !this.servicesStructure) return null;
    this.structure ??= await this.servicesStructure.referentiels().catch(() => null);
    const c = (this.structure?.chantiers ?? []).find((x) => Number(x.id) === Number(d.ent_chantier_id));
    return c ? [c.code, c.libelle].filter(Boolean).join(' · ') : null;
  }

  /** Rappel de la fenêtre de validation d'une autre pièce de vente : client et montant HT (B1225B, G2 ; null : autre famille). */
  async resumeVente(precision) {
    const { definition, saisie, resultat } = this.editeur;
    if (definition.type?.tyd_famille !== FAMILLE_DOCUMENT.VENTE) return null;
    const d = saisie.document;
    const client = await this.nomTiersPiece(d);
    const chantier = await this.libelleChantier(d);
    const montant = (cle, v) => texte(`document_btp.page.validation_vente.${cle}`, { montant: formatNombre(v ?? 0, precision) });
    return [
      texte('document_btp.page.validation_vente.client', { client: client || texte('document_btp.page.validation_vente.sans_client') }),
      ...(chantier ? [texte('document_btp.page.validation_vente.chantier', { chantier })] : []),
      montant('montant', resultat.document.ent_total_ht), montant('ttc', resultat.document.ent_total_ttc),
      // Reçu d'acompte : il constate la somme, il ne la règle pas (B1226B-M12).
      ...(definition.type?.tyd_code === TYPE_DOCUMENT.V_RECU_ACOMPTE ? [texte('document_btp.page.validation_vente.recu_acompte')] : []),
    ];
  }

  /** Nom du tiers de la pièce : intervenant, sinon annuaire (B1226B-N5 : « aucun client » sur une pièce qui en a un). */
  nomTiersPiece(d) {
    return nomTiersAchat(d, async (id) => (await this.servicesAnnuaire?.personne(id))?.raison_sociale ?? null);
  }

  /**
   * Pièce d'un type émis en facture électronique (module actif, droit de consulter) : ligne qui dit si la validation
   * l'envoie aussitôt à la plateforme (option de la société), et case « Envoyer plus tard » proposée dans la fenêtre même
   * (choix : B1226C-M5, la case de l'onglet Options passait inaperçue). Autre pièce : aucune ligne, aucun choix.
   */
  async rappelEmissionFe() {
    const { definition, saisie } = this.editeur;
    const differee = Boolean(saisie.document.ent_fe_differe);
    if (!this.emissionFe?.types?.[definition.type?.tyd_code]) return { lignes: [], choix: false, differee };
    const option = await api.optionEmissionFe().catch(() => null);
    const manuelle = option?.automatique === false;
    return { lignes: [texte(manuelle ? 'document_btp.page.validation_vente.fe_manuelle' : 'document_btp.page.validation_vente.fe_automatique')], choix: !manuelle, differee };
  }

  /** Rappel de la fenêtre de validation d'un ordre ou d'une demande d'exécution (T1223d, S11-5 ; null : autre famille). */
  async resumeOrdre() {
    const { definition, saisie } = this.editeur;
    if (definition.type?.tyd_famille !== FAMILLE_DOCUMENT.EXECUTION) return null;
    return resumeValidationOrdre({ code: definition.type.tyd_code, chantier: await this.libelleChantier(saisie.document), lignes: saisie.lignes, besoin: saisie.document.ent_date_besoin });
  }

  /** Rappel de la fenêtre de validation d'une pièce d'achat ou de sous-traitance (null : autre famille). */
  async resumeAchat(precision) {
    const { definition, saisie, resultat } = this.editeur;
    const famille = definition.type?.tyd_famille;
    if (!estFamilleAchat(famille)) return null;
    const d = saisie.document;
    return resumeValidationAchat({
      famille, code: definition.type?.tyd_code, precision, chantier: await this.libelleChantier(d), totalHt: resultat.document.ent_total_ht, totalTtc: resultat.document.ent_total_ttc,
      netAPayer: resultat.document.ent_net_a_payer,
      sansPrix: lignesSansPrix(resultat.lignes),
      consommeSurChantier: (this.structure?.chantiers ?? []).find((x) => Number(x.id) === Number(d.ent_chantier_id))?.stock_tenu === false,
      tiers: await this.nomTiersPiece(d),
    });
  }

  /** Rappel de la fenêtre de validation d'une situation ou d'une facture d'avancement (null : autre type). */
  async resumeAvancement(precision) {
    const { definition, saisie, resultat } = this.editeur;
    const code = definition.type?.tyd_code;
    if (code !== TYPE_DOCUMENT.V_SITUATION && code !== TYPE_DOCUMENT.V_FACTURE_AVT) return null;
    const d = saisie.document;
    if (d.ent_marche_id && !this.avancement) await this.chargerAvancement();
    let marche = null;
    if (d.ent_marche_id && this.servicesStructure) {
      // Libellé du marché indisponible (hors ligne) : la fenêtre s'ouvre sans lui.
      try {
        this.structure ??= await this.servicesStructure.referentiels();
        const m = (this.structure.marches ?? []).find((x) => x.id === d.ent_marche_id);
        if (m) marche = [m.code, m.libelle].filter(Boolean).join(' · ');
      } catch { marche = null; }
    }
    return resumeValidationAvancement({
      code, precision, marche, client: await this.nomTiersPiece(d), document: resultat.document, situation: resultat.situation,
      rang: d.ent_rang_avancement, retenuePct: this.avancement?.retenue_pct, retenue: montantRetenue(resultat.lignes), acompte: acompteDeduit(resultat.lignes), acompteHt: acompteDeduit(resultat.lignes, { horsTaxe: true }),
    });
  }

  /** Étape du cycle de vie (envoi, validation du tiers, rejet) puis rechargement du document. */
  /**
   * Nouveau numéro au format du type ; numérotation continue : motif obligatoire. Un numéro déjà pris est remplacé par
   * le prochain libre (avertissement du serveur).
   */
  async changerNumero() {
    if (this.modifiee) { this.app.message(texte('document_btp.page.numero.enregistrer_avant'), 'avertissement'); return; }
    const doc = this.editeur.saisie.document;
    const type = this.editeur.definition.type ?? {};
    const exemple = `${type.tyd_prefixe_numero ?? ''}${String(doc.ent_date ?? '').slice(0, 4) || new Date().getFullYear()}-00001`;
    const numero = await saisir(texte('document_btp.page.numero.nouveau', { exemple }), doc.ent_numero ?? exemple, { obligatoire: true });
    if (!numero?.trim() || numero.trim() === doc.ent_numero) return;
    let motif = null;
    if (type.tyd_numerotation_continue) {
      motif = await saisir(texte('document_btp.page.numero.motif'), '', { obligatoire: true });
      if (!motif?.trim()) return;
    }
    try {
      const rep = await api.changerNumero(doc.ent_id, numero.trim(), motif?.trim() ?? null);
      await this.chargerDocument(doc.ent_id);
      this.app.publier(SUJET_FENETRE.ENREGISTRE, { ids: [doc.ent_id] });
      this.app.message(rep.avertissement ?? texte('document_btp.page.numero.attribue', { numero: rep.numero }), rep.avertissement ? 'avertissement' : 'succes');
    } catch (e) { this.app.erreur(e); }
  }

  /** Libellé de la validation du tiers selon la famille du type (client, fournisseur, sinon générique). */
  libelleTiers(cle, repli) {
    return libelleValidationTiers(this.editeur.definition.type?.tyd_famille, cle, repli);
  }

  async etapeCycle(appel, message) {
    try {
      const rep = await appel(this.editeur.saisie.document.ent_id);
      await this.chargerDocument(rep.document.document.ent_id);
      this.app.publier(SUJET_FENETRE.ENREGISTRE, { ids: [rep.document.document.ent_id] });
      this.app.message(message, 'succes');
    } catch (e) { this.app.erreur(e); }
  }

  /**
   * Commande fournisseur validée (T1223a, lot 11, Q19) : reçu et reste à recevoir par ligne (colonnes de la grille) et
   * nombre de lignes à recevoir sous les totaux de l'entête. Suivi indisponible : rien.
   */
  async chargerReceptions() {
    const ed = this.editeur;
    const d = ed.saisie.document;
    this.resumeRecu = null;
    if (ed.definition.type?.tyd_code !== TYPE_DOCUMENT.A_COMMANDE || !d.ent_verrouille) return;
    try {
      const suivi = await api.suivi(d.ent_id);
      ed.definirReceptions(suivi);
      this.resumeRecu = resumeReceptions(suivi, ed.saisie.lignes);
    } catch { return; }
    this.rendreReceptions(this.$('#totaux-entete'));
    this.rendreCloture();
  }

  /** Lignes de la commande soldables par l'utilisateur (commande fournisseur validée, en vigueur). */
  lignesSoldables() {
    const { definition, saisie } = this.editeur;
    const statut = definition.statuts?.find((s) => s.std_id === saisie.document.ent_std_id)?.std_code;
    return soldable({ definition, document: saisie.document, statut });
  }

  /** « Clore la commande » : tant qu'une ligne reste à recevoir (suivi lu par chargerReceptions). */
  rendreCloture() {
    const reste = [...(this.editeur.receptions?.values() ?? [])].some((q) => Number(q.reliquat ?? q.reste) > 0);
    this.$('[data-action="clore"]').hidden = !reste || !this.lignesSoldables();
  }

  /** Solde une ligne, ou toutes les lignes ouvertes de la commande (ligne nulle), avec un motif. */
  async solder(ligne) {
    const id = this.editeur.saisie.document.ent_id;
    try {
      if (!(await solderCommande(id, ligne))) return;
      await this.#apresSolde(id, texte(ligne === null ? 'document_btp.solde.clore_fait' : 'document_btp.solde.solde_ok'));
    } catch (e) { this.app.erreur(e); }
  }

  async annulerSolde(ligne) {
    const id = this.editeur.saisie.document.ent_id;
    try {
      await api.annulerSolde(id, ligne);
      await this.#apresSolde(id, texte('document_btp.solde.annule_ok'));
    } catch (e) { this.app.erreur(e); }
  }

  /** Statut (Soldée), reçu et reste relus ; les autres fenêtres suivent. */
  async #apresSolde(id, message) {
    await this.chargerDocument(id);
    this.app.publier(SUJET_FENETRE.ENREGISTRE, { ids: [id] });
    this.app.message(message, 'succes');
  }

  /** Résumé du reçu d'une commande fournisseur sous les totaux de l'entête. */
  rendreReceptions(zone) {
    if (!zone) return;
    zone.querySelector('.bloc-receptions')?.remove();
    const r = this.resumeRecu;
    if (!r) return;
    const bloc = document.createElement('div');
    bloc.className = 'bloc-receptions aide';
    bloc.title = r.detail;
    for (const t of [r.titre, ...r.visibles]) {
      const p = document.createElement('p');
      p.textContent = t;
      bloc.append(p);
    }
    zone.append(bloc);
  }

  /**
   * Document issu d'une transformation (BL, facture, avoir…) : restes à solder des lignes liées à leur parent
   * (colonnes Qté parent, Reste, Soldé de la grille).
   */
  async chargerRestes() {
    const ed = this.editeur;
    // Documents d'avancement : l'avancement remplace le reste à solder.
    if (ed.saisie.document.ent_avt_presentation || !ed.saisie.lignes.some((l) => l.lig_origine_id)) return;
    try {
      ed.definirRestes(await api.restes(ed.saisie.document.ent_id));
    } catch (e) {
      this.app.message(texte('document_btp.page.restes_indisponibles', { message: e.message }), 'avertissement');
    }
  }

  /** Page quittée (après l'accord éventuel sur les modifications) : la pièce créée ici sans rien enregistrer est retirée. */
  async quitter() {
    if (!await super.quitter()) return false;
    await this.retirerVide();
    return true;
  }

  /**
   * « Nouveau » crée la pièce aussitôt (numéro, verrou, pièces jointes) : quittée sans enregistrement, elle est retirée
   * (T1223d, Q4). Le serveur refuse si elle a servi (fichier, note…), elle reste alors en brouillon. Onglet fermé par le
   * navigateur : elle reste aussi, rien ne distingue la fermeture d'un rechargement.
   */
  async retirerVide() {
    const id = this.creee;
    this.creee = null;
    const ed = this.editeur;
    if (!id || this.attente || this.app.apiPerdue || ed?.saisie.document.ent_id !== id) return;
    try {
      await this.liberer();
      await api.retirerDocumentVide(id);
    } catch { return; }
    this.app.publier(SUJET_FENETRE.ENREGISTRE, { type: ed.definition.type?.tyd_code, ids: [id] });
    this.app.message(texte('document_btp.page.vide_retiree', { piece: `${ed.definition.type?.tyd_libelle ?? ''} ${ed.saisie.document.ent_numero ?? ''}`.trim() }));
  }

  /**
   * Brouillon enregistré et modifiable, droit SUPPRIMER sur le type ; brouillon de son auteur, premier indice et hors
   * numérotation continue s'il est numéroté : le droit CREER suffit (B1226B-M17, Q5). Le serveur vérifie qu'aucune version
   * n'a été validée (DocumentService.EstBrouillonDeAuteurAsync).
   */
  peutSupprimer() {
    const { definition, saisie } = this.editeur;
    const d = saisie.document;
    const droits = definition.droits ?? [];
    const jamaisValide = !d.ent_numero || (!definition.type?.tyd_numerotation_continue && (d.ent_indice ?? 'A') === 'A');
    const auteur = !d.ent_verrouille && jamaisValide && !!d.ent_cree_par && d.ent_cree_par === this.app.utilisateur();
    return Boolean(this.pieceModifiable) && d.ent_id > 0 && (droits.includes(ACTION_DROIT.SUPPRIMER) || (auteur && droits.includes(ACTION_DROIT.CREER)));
  }

  /**
   * Supprime le brouillon affiché après confirmation (la saisie non enregistrée part avec lui), puis ferme la page. Refus
   * du serveur (pièce transformée, verrouillée…) : l'erreur remonte, la page reste.
   */
  async supprimerPiece() {
    const ed = this.editeur;
    const d = ed.saisie.document;
    // Bouton masqué, mais raccourci ou menu en cache possibles.
    if (!this.peutSupprimer()) return;
    if (this.app.apiPerdue) { this.app.message(texte('document_btp.page.suppression.hors_ligne'), 'avertissement'); return; }
    const piece = `${ed.definition.type?.tyd_libelle ?? ''} ${d.ent_numero ?? ''}`.trim();
    // Tiers et montant : le numéro seul ne dit pas quelle pièce part (B1226B).
    const total = ed.resultat?.document?.ent_total_ht;
    const detail = [piece, await this.nomTiersPiece(d), total === null || total === undefined ? null : texte('document_btp.page.montant_ht', { montant: formatNombre(total, d.ent_precision_montant ?? 2) })].filter(Boolean).join(' · ');
    if (!await confirmer(texte('document_btp.page.suppression.confirmer', { piece: detail }))) return;
    await api.supprimerDocument(d.ent_id);
    // Plus rien à garder : ni saisie sur ce poste, ni avertissement de modifications en quittant.
    await retirerAttente(this.app.utilisateur(), d.ent_id).catch(() => {});
    this.attente = null;
    this.marque = ed.magasin.pile.at(-1);
    this.app.publier(SUJET_FENETRE.ENREGISTRE, { type: ed.definition.type?.tyd_code, ids: [d.ent_id] });
    this.app.message(texte('document_btp.page.suppression.faite', { piece }), 'succes');
    await this.app.fermerPage('/liste/documents');
  }

  /**
   * Annulation par avoir (Q30, 13.12 bis) : la pièce et, dans un marché, toutes les pièces d'avancement suivantes sont
   * annulées par avoir après confirmation ; la dernière situation concernée est remise en cours (nouvel indice).
   */
  async annulerParAvoir() {
    const d = this.editeur.saisie.document;
    const pieces = await api.piecesAnnulation(d.ent_id);
    if (!pieces.length) { this.app.message(texte('document_btp.page.annulation.rien'), 'avertissement'); return; }
    const liste = pieces.map((x) => `${icone('document_puce')} ${x.rang ? `${texte('document_btp.page.rang', { rang: x.rang })} · ` : ''}${x.type} ${x.numero ?? ''} (${texte('document_btp.page.montant_ht', { montant: formatNombre(x.total_ht, 2) })})`).join('\n');
    if (!await confirmer(texte(pieces.length > 1 ? 'document_btp.page.annulation.confirmer_plusieurs' : 'document_btp.page.annulation.confirmer_une', { nombre: pieces.length, liste })
      + (this.emissionFe?.types?.[this.editeur.definition.type?.tyd_code] ? `\n\n${texte('document_btp.page.annulation.emission')}` : ''))) return;
    const r = await api.annulerParAvoir(d.ent_id);
    this.app.publier(SUJET_FENETRE.ENREGISTRE, { ids: [d.ent_id, ...r.avoirs] });
    await this.chargerDocument(d.ent_id);
    this.app.message(texte(r.situation ? 'document_btp.page.annulation.creees_situation' : 'document_btp.page.annulation.creees', { nombre: r.avoirs.length }), 'succes');
    if (r.situation && await confirmer(texte('document_btp.page.annulation.ouvrir_situation'))) await this.app.naviguer(urlDocument(r.situation), { nouvelleFenetre: true });
  }

  /**
   * Situation de travaux ou de production d'un marché (§ 4.12) : colonnes croisées de l'autre situation du même mois
   * (pour information : %, quantité, montant, écart), rien sans autre situation du mois.
   */
  async chargerCroisees() {
    const ed = this.editeur;
    const d = ed.saisie.document;
    if (!d.ent_marche_id || !d.ent_id || d.ent_id < 0 || !TYPES_CROISES.includes(ed.definition.type?.tyd_avancement)) { ed.definirCroisees(null); return; }
    try {
      const c = await api.croiseesDocument(d.ent_id);
      ed.definirCroisees(c.document ? { libelle: texte(`document_btp.page.croisees.${c.document.type}`), lignes: c.lignes } : null);
    } catch { ed.definirCroisees(null); }
  }

  /**
   * Préchargement (R8) : l'avancement saisi de l'autre situation du même mois (sinon la dernière validée) est repris sur
   * les lignes du brouillon, en une étape annulable, après confirmation ; le document reste à vérifier et enregistrer.
   */
  async prechargerSituation() {
    const d = this.editeur.saisie.document;
    if (!d.ent_id || d.ent_id < 0) { this.app.message(texte('document_btp.page.precharger.enregistrer_avant'), 'avertissement'); return; }
    try {
      const c = await api.croiseesDocument(d.ent_id, { repli: true });
      if (!c.document) { this.app.message(texte(`document_btp.page.precharger.aucune_${this.editeur.definition.type?.tyd_avancement}`), 'avertissement'); return; }
      const source = texte(c.document.meme_mois ? 'document_btp.page.precharger.meme_mois' : 'document_btp.page.precharger.derniere', {
        type: c.document.libelle_type, numero: c.document.numero ?? '', date: texteDate(c.document.date),
      });
      if (!await confirmer(texte('document_btp.page.precharger.confirmer', { source }))) return;
      const n = this.editeur.reprendreAvancement(c.lignes);
      this.app.message(pluriel('document_btp.page.precharger.fait', n, { nombre: n }), n ? 'succes' : 'avertissement');
    } catch (e) { this.app.erreur(e); }
  }

  /** Document d'avancement d'un marché : numéro de situation et documents précédents (bloc de déduction, 13.7). */
  async chargerAvancement() {
    const d = this.editeur.saisie.document;
    this.avancement = null;
    if (!d.ent_avt_presentation || !d.ent_marche_id) return;
    try { this.avancement = await api.avancementDocument(d.ent_id); } catch { this.avancement = null; }
    this.rendreAvancement(this.$('#totaux-entete'));
  }

  /**
   * Bloc de déduction sous les totaux : cumul HT = documents précédents + ce document ; facture d'avancement : chaque
   * document précédent (numéro de situation, numéro, HT) est déduit du cumul, le reste est la période facturée.
   */
  rendreAvancement(zone) {
    const a = this.avancement;
    const d = this.editeur?.resultat?.document;
    if (!zone || !a || !d) return;
    zone.querySelector('.bloc-avancement')?.remove();
    const pm = this.editeur.saisie.document.ent_precision_montant ?? 2;
    const precedents = a.precedents ?? [];
    const periode = this.editeur.saisie.document.ent_avt_presentation === 'P';
    const deduit = precedents.reduce((s, x) => s.plus(D(x.total_ht ?? 0)), D(0));
    // Travaux de la période : HT de la facture avant la déduction HT des acomptes, comme les pièces précédentes (B1226B).
    const acompteHt = periode ? D(acompteDeduit(this.editeur.resultat.lignes.filter((l) => l.lig_tyl_id === TL.PIED_HT))) : D(0);
    const travaux = D(d.ent_total_ht ?? 0).plus(acompteHt);
    const cumul = periode ? deduit.plus(travaux) : travaux;
    const f = (v) => formatNombre(v, pm);
    const bloc = document.createElement('section');
    bloc.className = 'bloc-avancement';
    const rang = (x) => (x.rang ? `${texteHtml('document_btp.page.rang', { rang: x.rang })} · ` : '');
    // Situation en brouillon : numéro donné à la validation ; retenue de garantie appliquée à la facture ; autres
    // situations du même type en brouillon (la saisie part de la dernière validée) (T1223a, lot 6).
    const situation = !periode;
    const titre = a.rang ? texteHtml('document_btp.page.avancement.titre_rang', { rang: a.rang })
      : situation && !this.editeur.saisie.document.ent_verrouille ? texteHtml('document_btp.page.avancement.titre_provisoire') : texteHtml('document_btp.page.avancement.titre');
    const retenue = situation && Number(a.retenue_pct) > 0
      ? `<tr><td colspan="2"><small>${texteHtml('document_btp.page.avancement.retenue_situation', { taux: formatNombre(a.retenue_pct, 2) })}</small></td></tr>` : '';
    const brouillons = (a.brouillons ?? []).length
      ? `<p class="avertissement">${texteHtml(`document_btp.page.avancement.${situation ? 'brouillons' : 'brouillons_facture'}`, { pieces: a.brouillons.map((x) => x.numero ?? x.ent_id).join(', ') })}</p>` : '';
    // Avenant du marché en brouillon : hors de l'avancement tant qu'il n'est pas validé (T1225a, N4).
    const avenants = (a.avenants ?? []).length && !this.editeur.saisie.document.ent_verrouille
      ? `<p class="avertissement">${texteHtml('document_btp.page.avancement.avenants', { pieces: a.avenants.map((x) => x.numero ?? x.ent_id).join(', ') })}</p>` : '';
    bloc.innerHTML = `<h4>${titre}</h4>${brouillons}${avenants}
      <table><tbody>
        <tr><th>${texteHtml('document_btp.page.avancement.cumul')}</th><td class="nombre">${f(cumul)}</td></tr>
        ${periode ? `${precedents.map((x) => `<tr><td>${texteHtml('document_btp.page.avancement.a_deduire')} ${rang(x)}${echapper(x.type ?? '')} ${echapper(x.numero ?? '')}</td><td class="nombre">−${f(x.total_ht)}</td></tr>`).join('')}
        <tr><th>${texteHtml('document_btp.page.avancement.periode')}</th><td class="nombre">${f(travaux)}</td></tr>${acompteHt.isZero() ? '' : `
        <tr><td>${texteHtml('document_btp.page.avancement.acompte_deduit')}</td><td class="nombre">−${f(acompteHt)}</td></tr>`}` : `<tr><td colspan="2"><small>${precedents.length ? texteHtml('document_btp.page.avancement.situation_deduit', { montant: f(deduit) }) : texteHtml('document_btp.page.avancement.situation')}</small></td></tr>`}
        ${retenue}${situation && D(a.acompte_reste ?? 0).gt(0)
    ? `<tr><td colspan="2"><small>${texteHtml('document_btp.page.avancement.acompte_reste', { montant: f(a.acompte_reste) })}</small></td></tr>` : ''}
      </tbody></table>
      ${(a.annules ?? []).length ? `<label class="coche"><input type="checkbox" data-annules ${this.voirAnnules ? 'checked' : ''}> ${texteHtml('document_btp.page.avancement.annules', { nombre: a.annules.length })}</label>
        ${this.voirAnnules ? `<table class="annules"><tbody>${a.annules.map((x) => `<tr><td>${rang(x)}${echapper(x.type ?? '')} ${echapper(x.numero ?? '')}${x.nature === 'ANNULATION' ? ` ${texteHtml('document_btp.page.avancement.avoir_annulation')}` : ''}</td><td class="nombre">${f(x.total_ht)}</td></tr>`).join('')}</tbody></table>` : ''}` : ''}`;
    bloc.querySelector('[data-annules]')?.addEventListener('change', (e) => { this.voirAnnules = e.target.checked; this.rendreAvancement(zone); });
    zone.append(bloc);
  }

  /**
   * Commande client à valider sans marché : chantier (existant ou nouveau, pré-rempli) puis création du marché, ou
   * rattachement comme avenant d'un marché en cours. Renvoie vrai si la commande est rattachée (validation à suivre).
   */
  /** Marché du document : marché de sous-traitance de son sous-traitant (sinon à choisir avant la validation). */
  async marcheSousTraitanceValable(doc) {
    if (!doc.ent_marche_id) return false;
    if (!this.servicesStructure) return true;
    this.structure = await this.servicesStructure.referentiels();
    const m = (this.structure.marches ?? []).find((x) => x.id === doc.ent_marche_id);
    return !m || (m.sens === 'ST' && m.tiers_id === doc.ent_tiers_id);
  }

  /**
   * Marché de sous-traitance de la commande, choisi ou créé. Avec `differer`, rien n'est créé ni rattaché : la fonction
   * rendue le fait, appelée après la dernière confirmation de la validation (null : choix abandonné).
   */
  async choisirMarcheSousTraitance({ differer = false } = {}) {
    if (!this.servicesStructure || !this.servicesFiche) { this.app.message(texte('document_btp.page.marche.indisponible'), 'avertissement'); return differer ? null : false; }
    this.structure = await this.servicesStructure.referentiels();
    const doc = this.editeur.saisie.document;
    const creer = async (valeurs) => creerFicheCodeLibre(this.servicesFiche, TYPE_FICHE.MARCHE, {
      // Sous-traitant du marché parmi ses intervenants ; paiement direct selon la garantie (B1226B-M37).
      valeurs: { ...valeurs, intervenants: [{ fonction: 'SOUS_TRAITANT', per_id: Number(valeurs.tiers_id), ind_id: null, principal: true, paiement_direct: valeurs.garantie === 'PAIEMENT_DIRECT' }] }, proprietes: {},
    });
    let aCreer = null;
    const r = await proposerMarcheSousTraitance({
      refs: this.structure, doc, totalHt: this.editeur.resultat.document?.ent_total_ht ?? null,
      nomTiers: (doc.ent_intervenants ?? []).find((i) => i.per_id === doc.ent_tiers_id)?.tiers ?? '',
      retenue: this.retenueProposee(),
      creerMarche: differer ? async (valeurs) => { aCreer = valeurs; return { id: 0 }; } : creer,
      codePrevisionnel: (type, valeurs) => codePrevisionnel(this.servicesFiche, type, valeurs),
    });
    if (!r) return differer ? null : false;
    const finir = async () => {
      const id = aCreer ? Number((await creer(aCreer)).id) : r.ent_marche_id;
      this.structure = await this.servicesStructure.referentiels();
      this.panneaux.structure = this.structure;
      await this.rattacher({ ...this.editeur.saisie.document, ent_marche_id: id });
      this.app.message(r.cree ? texte('document_btp.page.marche.st_cree') : texte('document_btp.page.marche.st_avenant'), 'succes');
    };
    if (differer) return finir;
    await finir();
    return true;
  }

  /**
   * Taux de retenue de garantie proposé au marché de la commande : pied de retenue en pourcentage de la commande (repris
   * du devis à la transformation), sinon 0 (B1225B, M8, Q6).
   */
  retenueProposee() {
    const pied = this.editeur.saisie.lignes.find((l) => l.lig_pied_retenue && l.lig_pied_mode === MODE_PIED.POURCENTAGE);
    return Number(pied?.lig_pied_valeur ?? 0) || 0;
  }

  /**
   * Chantier et marché de la commande client, choisis ou décrits. Rien n'est créé ni rattaché : la fonction rendue le fait,
   * appelée après la dernière confirmation de la validation (null : choix abandonné).
   */
  async choisirMarche() {
    if (!this.servicesStructure || !this.servicesFiche) { this.app.message(texte('document_btp.page.marche.indisponible'), 'avertissement'); return null; }
    this.structure = await this.servicesStructure.referentiels();
    const doc = this.editeur.saisie.document;
    const differe = creationDifferee({
      creerChantier: async (valeurs) => creerFicheCodeLibre(this.servicesFiche, TYPE_FICHE.CHANTIER, { valeurs, proprietes: {} }),
      // Le marché reprend les intervenants du chantier.
      creerMarche: async (valeurs) => creerFicheCodeLibre(this.servicesFiche, TYPE_FICHE.MARCHE, {
        valeurs: { ...valeurs, intervenants: await this.servicesStructure.intervenants(TYPE_FICHE.CHANTIER, valeurs.cha_id).catch(() => []) }, proprietes: {},
      }),
    });
    const r = await proposerMarche({
      refs: this.structure, doc, totalHt: this.editeur.resultat.document?.ent_total_ht ?? null, retenue: this.retenueProposee(),
      creerChantier: differe.creerChantier, creerMarche: differe.creerMarche,
      codePrevisionnel: (type, valeurs) => codePrevisionnel(this.servicesFiche, type, valeurs),
    });
    if (!r) return null;
    return async () => {
      const id = r.cree ? await differe.creer() : r.ent_marche_id;
      this.structure = await this.servicesStructure.referentiels();
      this.panneaux.structure = this.structure;
      await this.rattacher({ ...this.editeur.saisie.document, ent_marche_id: id });
      this.app.message(r.cree ? texte('document_btp.page.marche.cree') : texte('document_btp.page.marche.avenant'), 'succes');
    };
  }

  /**
   * Lot de consultation (ST3) : documents du lot (fournisseur, total HT, statut) et « Autre fournisseur » = copie de la
   * demande sans tiers, ouverte dans une nouvelle fenêtre ; le comparatif des offres vient de la sous-traitance (lot 5).
   */
  async lotConsultation() {
    const d = this.editeur?.saisie.document;
    if (!d?.ent_id) return;
    const lot = await api.consultation(d.ent_id);
    const dlg = document.createElement('dialog');
    dlg.className = 'dialogue-structure';
    dlg.innerHTML = `<form method="dialog"><h3>${iconeHtml('document_btp_consultation')} ${texteHtml('document_btp.page.lot.titre', { code: lot.code ?? '' })}</h3>
      ${lot.documents.length ? `<table class="tableau-compact"><thead><tr><th>${texteHtml('document_btp.page.lot.numero')}</th><th>${texteHtml('document_btp.page.lot.fournisseur')}</th><th class="nombre">${texteHtml('document_btp.page.lot.total')}</th><th>${texteHtml('document_btp.page.lot.statut')}</th></tr></thead><tbody>
        ${lot.documents.map((x) => `<tr><td><a href="${urlDocument(x.id)}">${echapper(x.numero ?? `#${x.id}`)}</a></td><td>${echapper(x.tiers ?? '—')}</td>
          <td class="nombre">${formatNombre(Number(x.total_ht), 2)}</td><td>${echapper(x.statut)}</td></tr>`).join('')}</tbody></table>`
        : `<p class="aide">${texteHtml('document_btp.page.lot.vide')}</p>`}
      <p class="ligne"><button type="button" class="principal" data-fournisseurs title="${texteHtml('document_btp.page.lot.fournisseurs_aide')}">${iconeHtml('ajouter')} ${texteHtml('document_btp.page.lot.fournisseurs')}</button>
        <button type="button" data-copier title="${texteHtml('document_btp.page.lot.autre_aide')}">${texteHtml('document_btp.page.lot.autre')}</button>
        ${lot.documents.length > 1 ? `<button type="button" data-comparer title="${texteHtml('document_btp.page.lot.comparer_aide')}">${iconeHtml('document_btp_ventiler')} ${texteHtml('document_btp.page.lot.comparer')}</button>` : ''}
        ${lot.documents.length ? `<button type="button" data-envoyer title="${texteHtml('document_btp.page.lot.envoyer_aide', { icone: icone('document_btp_envoyer') })}">${iconeHtml('document_btp_envoyer')} ${texteHtml('document_btp.page.lot.envoyer')}</button>` : ''}
        <button value="fermer">${texteHtml('document_btp.page.fermer_bouton')}</button></p></form>`;
    document.body.append(dlg);
    dlg.addEventListener('close', () => dlg.remove());
    dlg.querySelector('[data-comparer]')?.addEventListener('click', () => {
      dlg.close();
      this.app.naviguer(`/consultation/comparatif?id=${d.ent_id}`, { nouvelleFenetre: true });
    });
    dlg.querySelector('[data-envoyer]')?.addEventListener('click', async () => {
      dlg.close();
      await this.envoyerLot(d.ent_id, lot);
    });
    dlg.querySelector('[data-fournisseurs]').addEventListener('click', async () => {
      dlg.close();
      await this.ajouterFournisseursLot(d, lot);
    });
    dlg.querySelector('[data-copier]').addEventListener('click', async () => {
      try {
        const r = await api.copierConsultation(d.ent_id);
        dlg.close();
        this.app.message(texte('document_btp.page.lot.copiee'), 'succes');
        this.app.naviguer(urlDocument(r.id), { nouvelleFenetre: true });
      } catch (e) { this.app.erreur(e); }
    });
    ouvrirModale(dlg, () => dlg.close());
  }

  /**
   * Plusieurs fournisseurs ajoutés au lot en une fois (20/11/2026) : choix multiple dans la liste des tiers (fournisseurs,
   * sous-traitants pour un appel d'offres), une demande par fournisseur, copie de celle-ci avec son tiers posé ; une
   * demande en brouillon sans fournisseur reçoit le premier. Enregistrée avant la copie, rechargée, puis le lot rouvert.
   */
  async ajouterFournisseursLot(d, lot) {
    const ed = this.editeur;
    const sousTraitance = ed.definition.type?.tyd_famille === FAMILLE_DOCUMENT.SOUS_TRAITANCE;
    const exclure = [d.ent_tiers_id, ...lot.documents.map((x) => x.tiers_id)].filter(Boolean);
    const choisis = await choisirTiersMultiples({
      relations: relationsFonction(sousTraitance ? 'SOUS_TRAITANT' : 'FOURNISSEUR'), exclure,
      titre: texte(sousTraitance ? 'document_btp.page.lot.choix_sous_traitants' : 'document_btp.page.lot.choix_fournisseurs'),
    });
    if (!choisis.length) return;
    if (this.modifiee) await this.enregistrer();
    let r;
    try { r = await api.copierConsultation(d.ent_id, choisis.map((c) => c.id)); } catch (e) { this.app.erreur(e); return; }
    this.app.message(pluriel('document_btp.page.lot.copiees', r.ids?.length ?? 0), 'succes');
    await this.chargerDocument(d.ent_id);
    await this.lotConsultation();
  }

  /**
   * Envoi groupé du lot de consultation (lot 9, A24d) : un courriel par fournisseur (offres validées), puis compte rendu
   * (envoyées, ignorées avec leur motif) ; les offres déjà envoyées ne repartent que sur demande.
   */
  async envoyerLot(id, lot) {
    const choix = await ouvrirDialogue({
      titre: `${icone('document_btp_envoyer')} ${texte('document_btp.page.lot.envoi_titre', { code: lot.code ?? '' })}`,
      message: texte('document_btp.page.lot.envoi_message', { nombre: lot.documents.length }),
      boutons: [{ libelle: texte('document_btp.page.lot.annuler'), valeur: null }, { libelle: texte('document_btp.page.lot.renvoyer'), valeur: 'tout' }, { libelle: texte('document_btp.page.lot.envoyer_bouton'), principal: true, valeur: 'nouveaux' }],
    });
    if (!choix) return;
    let r;
    try { r = await api.envoyerConsultation(id, choix === 'tout'); } catch (e) { this.app.erreur(e); return; }
    const libelles = { ENVOYE: `${iconeHtml('document_btp_envoyer')} ${texteHtml('document_btp.page.lot.resultats.ENVOYE')}`, IGNORE: texteHtml('document_btp.page.lot.resultats.IGNORE'), ERREUR: `${iconeHtml('avertissement')} ${texteHtml('document_btp.page.lot.resultats.ERREUR')}` };
    await ouvrirDialogue({
      titre: `${icone('document_btp_envoyer')} ${texte('document_btp.page.lot.compte_rendu', { code: lot.code ?? '', nombre: r.filter((x) => x.resultat === 'ENVOYE').length })}`,
      html: `<table class="tableau-compact"><thead><tr><th>${texteHtml('document_btp.page.lot.offre')}</th><th>${texteHtml('document_btp.page.lot.fournisseur')}</th><th>${texteHtml('document_btp.page.lot.resultat')}</th><th>${texteHtml('document_btp.page.lot.detail')}</th></tr></thead><tbody>
        ${r.map((x) => `<tr class="${x.resultat === 'ERREUR' ? 'erreur' : ''}"><td>${echapper(x.numero ?? `#${x.id}`)}</td><td>${echapper(x.tiers ?? '—')}</td>
          <td>${libelles[x.resultat] ?? echapper(x.resultat)}</td><td>${echapper(x.message ?? '')}</td></tr>`).join('')}</tbody></table>
        <p class="aide">${texteHtml('document_btp.page.lot.suivi')}</p>`,
      boutons: [{ libelle: texte('document_btp.page.fermer_bouton'), principal: true, valeur: true }],
    });
  }

  /** Assistant « Sous-traiter » (Sous-traitance, lot 5) : lignes sélectionnées de la grille ou tout le reliquat. */
  async sousTraiter() {
    const d = this.editeur?.saisie.document;
    if (!d?.ent_id) return;
    const selection = (this.editeur.grille?.selection ?? []).filter((id) => Number(id) > 0);
    const ids = await sousTraiter({ entId: d.ent_id, selection, message: (m, n) => this.app.message(m, n) });
    if (!ids?.length) return;
    this.app.message(texte('document_btp.page.st_crees', { nombre: ids.length }), 'succes');
    this.app.naviguer(urlDocument(ids[0]), { nouvelleFenetre: true });
  }

  /**
   * Ajoute des documents sources au brouillon (CONCEPTION-ACHATS-MARCHES.md Q10, Q18) : document d'un marché, les
   * commandes (avenants) du marché pas encore reprises ; sinon les documents validés en attente du même tiers. Chaque
   * document devient une section avec son pied ; le document est rechargé.
   */
  async ajouterSources() {
    const ed = this.editeur;
    const d = ed.saisie.document;
    if (this.modifiee) await this.enregistrer();
    let sources;
    if (d.ent_marche_id && MARCHE_TYPES.includes(ed.definition.type?.tyd_code)) {
      const ids = await api.commandesMarche(d.ent_id);
      if (!ids.length) { this.app.message(texte('document_btp.page.sources.toutes_reprises'), 'avertissement'); return; }
      if (!await confirmer(texte('document_btp.page.sources.confirmer', { nombre: ids.length }))) return;
      sources = ids;
    } else {
      const attente = await api.documentsEnAttente(d.ent_tyd_id, d.ent_tiers_id ?? null);
      sources = await choisirSources({ documents: attente, titre: texte('document_btp.page.sources.titre', { cible: ed.definition.type?.tyd_libelle ?? texte('document_btp.page.sources.le_document') }) });
      if (!sources?.length) return;
    }
    await api.ajouterSources(d.ent_id, sources);
    await this.chargerDocument(d.ent_id);
    this.app.publier(SUJET_FENETRE.ENREGISTRE, { ids: [d.ent_id] });
    this.app.message(`${sources.length} document(s) repris`, 'succes');
  }

  /** Code du statut de la pièce ouverte. */
  codeStatut() {
    const { definition, saisie } = this.editeur;
    return definition.statuts?.find((s) => s.std_id === saisie.document.ent_std_id)?.std_code ?? null;
  }

  async transformer() {
    const ed = this.editeur;
    const d = ed.saisie.document;
    if (versionRemplacee(d, this.codeStatut())) { this.app.message(texte('document_btp.page.indices.transformer'), 'avertissement'); return; }
    if (this.modifiee) { this.app.message(texte('document_btp.page.enregistrer_avant_transformation'), 'avertissement'); return; }
    if (!d.ent_verrouille) {
      await refuserBrouillon(this.app, { definition: ed.definition, document: d, modifiable: this.pieceModifiable, demander: () => this.demanderValidation() });
      return;
    }
    const cree = await transformerDocument({
      entId: d.ent_id, typeCode: ed.definition.type.tyd_code, numero: d.ent_numero, objet: d.ent_objet, types: this.types,
      definition: ed.definition, message: (t, n) => this.app.message(t, n),
    });
    if (!cree) return;
    this.app.publier(SUJET_FENETRE.ENREGISTRE, { ids: [cree.ent_id], cree: true });
    this.app.message(texte('document_btp.page.cree', { type: cree.libelle, numero: cree.ent_numero ?? '' }), 'succes');
    // Le nouveau document s'ouvre comme une nouvelle page (le document d'origine reste dans l'historique).
    await this.app.naviguer(urlDocument(cree.ent_id));
  }

  /** Aide-mémoire des raccourcis des lignes (touches effectives, personnalisées comprises) et de la page. */
  aideRaccourcis() {
    basculerAideMemoire({
      titre: texte('document_btp.page.raccourcis_titre'),
      groupes: ['grille', 'document', 'application'],
      notes: ['saisir', 'echap', 'entree', 'tab', 'fleches', 'selection', 'glisser', 'colonne', 'clic_droit']
        .map((c) => [texte(`document_btp.page.raccourcis_notes.${c}_touche`), texte(`document_btp.page.raccourcis_notes.${c}`)])
        .concat(notesLignePrix(this.editeur?.lignesLimitees)),
    });
  }

  fermer() {
    this.retirerDepotFacture?.();
    fermerAideMemoire();
    this.desabonnerEnvoi?.();
    this.desabonnerAttente?.();
    this.suivi?.fermer();
    this.liberer();
    document.removeEventListener('keydown', this.clavier);
    for (const e of ['keydown', 'pointerdown']) document.removeEventListener(e, this.activite, true);
    document.removeEventListener('pointerdown', this.fermerMenuActions, true);
    document.removeEventListener('keydown', this.fermerMenuActions, true);
    document.body.classList.remove('avec-document', 'lecture-seule');
  }
}
