import { CASQUETTES, NIVEAUX, ROLES } from './annuaire/donnees.js';
import { ETAT_LISTE_DOCUMENT, PASTILLES_EMISSION_FE_LISTE, PASTILLES_ETAT_DOCUMENT, PASTILLES_STATUT_STRUCTURE } from './codes.js';

// Thèmes, sources et vues de liste fournis par le cœur. Ces définitions alimentent le
// script db/121_vues_liste.sql (généré par client/scripts/generer-vues-liste.mjs) : une seule source de vérité.

// Sources des fiches : vues « …_champs » de db/1.8 (vue d'origine + une colonne x_ par champ supplémentaire de la fiche).
export const SOURCES_LISTE = {
  documents: {
    // Vue db/1.4 : v_liste_documents + une colonne x_ par zone d'entête du registre (module Document 1.2, plan fiches-lignes-documents lot 12).
    libelle: 'Documents (devis, commandes, factures…)', vue: 'v_liste_documents_zones', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['type_document', 'text'], ['famille', 'text'], ['numero', 'text'], ['indice', 'text'],
      ['date_document', 'date'], ['objet', 'text'], ['chantier', 'text'], ['statut', 'text'], ['tiers', 'bigint'],
      ['total_ht', 'numeric'], ['total_ttc', 'numeric'], ['net_a_payer', 'numeric'], ['reference', 'boolean'],
      ['verrouille', 'boolean'], ['modifie_le', 'timestamp with time zone'],
      ['client', 'text'], ['projet', 'text'], ['affaire', 'text'], ['marche', 'text'],
      ['projet_id', 'integer'], ['affaire_id', 'integer'], ['chantier_id', 'integer'], ['marche_id', 'integer'],
      ['alerte', 'text'], ['numero_situation', 'integer'], ['facture', 'text'], ['chantiers', 'ARRAY'], ['statut_code', 'text'], ['etat', 'text'],
      // db/253 : indicateurs des listes (âge en jours, jours depuis l'envoi).
      ['age_jours', 'integer'], ['jours_envoye', 'integer'],
      // db/287 : dernière relance du journal (module Relances).
      ['derniere_relance', 'date'],
      // db/300 : facture électronique de la pièce (statut du cycle de vie affiché, sinon état de l'émission).
      ['statut_fe', 'text'],
      // db/300 : code du lot de consultation (demandes de prix, appels d'offres) ; reste à régler (T1223d).
      ['lot', 'text'], ['reste_du', 'numeric'], ['reference_externe', 'text'],
      // db/300 : prochaine échéance non réglée, jours de retard, montant échu (B1227A-M6).
      ['echeance', 'date'], ['retard_jours', 'integer'], ['echu', 'numeric'],
      // db/300 : commandes, total sans les quantités soldées (B1226B).
      ['total_solde', 'numeric'],
      // db/1.32 : facture reçue contestée (vue v_liste_documents_zones).
      ['litige_le', 'date'], ['litige_motif', 'text'], ['litige_montant', 'numeric'],
    ],
  },
  // Ordres du module Exécution (db/197 : v_liste_ordres = documents de la famille E + exécution ; db/1.8 : v_liste_ordres_zones
  // ajoute une colonne x_ par zone d'entête du registre).
  ordres: {
    libelle: 'Ordres (exécution)', vue: 'v_liste_ordres_zones', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['type_document', 'text'], ['famille', 'text'], ['numero', 'text'], ['indice', 'text'],
      ['date_document', 'date'], ['objet', 'text'], ['chantier', 'text'], ['statut', 'text'], ['tiers', 'bigint'],
      ['total_ht', 'numeric'], ['total_ttc', 'numeric'], ['net_a_payer', 'numeric'], ['reference', 'boolean'],
      ['verrouille', 'boolean'], ['modifie_le', 'timestamp with time zone'],
      ['client', 'text'], ['projet', 'text'], ['affaire', 'text'], ['marche', 'text'],
      ['projet_id', 'integer'], ['affaire_id', 'integer'], ['chantier_id', 'integer'], ['marche_id', 'integer'],
      ['alerte', 'text'], ['numero_situation', 'integer'], ['facture', 'text'], ['chantiers', 'ARRAY'], ['statut_code', 'text'], ['etat', 'text'],
      // db/253 : indicateurs des listes (âge en jours, jours depuis l'envoi).
      ['age_jours', 'integer'], ['jours_envoye', 'integer'],
      ['etat_execution', 'text'], ['motif', 'text'], ['service', 'text'], ['service_id', 'integer'], ['responsable', 'text'],
      ['debut_prevu', 'date'], ['fin_prevue', 'date'], ['heures_budget', 'numeric'], ['en_retard', 'boolean'],
      ['etape_en_cours', 'text'], ['prochaine_date', 'date'], ['ressource', 'text'],
    ],
  },
  // Pointages du module Pointage (db/199 : v_liste_pointages, couches saisie et validée).
  pointages: {
    libelle: "Pointages (main-d'œuvre)", vue: 'v_liste_pointages', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['date_pointage', 'date'], ['salarie', 'text'], ['matricule', 'text'], ['salarie_id', 'integer'],
      ['interimaire', 'boolean'], ['service', 'text'], ['service_id', 'integer'], ['chantier', 'text'], ['chantier_libelle', 'text'],
      ['chantier_id', 'integer'], ['interne', 'boolean'], ['ordre', 'text'], ['type_mo', 'text'], ['sous_type', 'text'], ['productif', 'boolean'],
      ['heures', 'numeric'], ['couche', 'text'], ['motif', 'text'], ['commentaire', 'text'], ['saisi_par', 'text'],
      ['saisi_le', 'timestamp with time zone'], ['semaine', 'date'], ['taux', 'numeric'], ['cout', 'numeric'], ['valorisation', 'text'],
    ],
  },
  // Pointages du matériel (db/1.3 : v_liste_pointages_materiel, table pointage_materiel : terrain, borne d'atelier, reprise).
  pointages_materiel: {
    libelle: 'Pointages du matériel', vue: 'v_liste_pointages_materiel', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['date_pointage', 'date'], ['materiel_code', 'text'], ['materiel', 'text'], ['materiel_id', 'integer'],
      ['salarie', 'text'], ['salarie_id', 'integer'], ['chantier', 'text'], ['chantier_libelle', 'text'], ['chantier_id', 'integer'],
      ['heures', 'numeric'], ['source', 'text'], ['commentaire', 'text'], ['saisi_par', 'text'], ['saisi_le', 'timestamp with time zone'], ['semaine', 'date'],
    ],
  },
  // Repas des salariés du module Pointage (db/282 : v_liste_repas, un repas par salarié et par jour).
  repas: {
    libelle: 'Repas des salariés', vue: 'v_liste_repas', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['date_repas', 'date'], ['salarie', 'text'], ['matricule', 'text'], ['salarie_id', 'integer'],
      ['service', 'text'], ['service_id', 'integer'], ['restaurant', 'text'], ['restaurant_id', 'bigint'], ['chantier', 'text'],
      ['chantier_libelle', 'text'], ['chantier_id', 'integer'], ['commentaire', 'text'], ['appareil', 'text'], ['saisi_par', 'text'],
      ['saisi_le', 'timestamp with time zone'], ['semaine', 'date'],
    ],
  },
  // Structure des affaires (db/160_structure.sql) : projets, affaires, chantiers, marchés.
  projets: {
    libelle: 'Projets (chiffrage)', vue: 'v_liste_projets_champs', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'integer'], ['type_element', 'text'], ['code', 'text'], ['libelle', 'text'], ['client', 'text'], ['statut', 'text'],
      ['date_remise', 'date'], ['date_decision', 'date'], ['montant_estime', 'numeric'], ['ville', 'text'], ['responsable', 'text'],
      ['chantier', 'text'], ['nb_documents', 'bigint'],
      // db/236 (lot 6 des demandes du 25/10/2026).
      ['priorite', 'text'], ['evaluation', 'text'], ['metreur', 'text'], ['debut_prevu', 'date'], ['fin_prevue', 'date'], ['duree_estimee', 'text'],
      ['zone', 'smallint'], ['prospect', 'boolean'],
    ],
  },
  affaires: {
    libelle: 'Affaires', vue: 'v_liste_affaires_champs', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'integer'], ['type_element', 'text'], ['code', 'text'], ['libelle', 'text'], ['nature', 'text'], ['client', 'text'], ['statut', 'text'],
      ['date_ouverture', 'date'], ['responsable', 'text'], ['nb_chantiers', 'bigint'], ['montant_marches', 'numeric'], ['facture_ht', 'numeric'],
    ],
  },
  chantiers: {
    libelle: 'Chantiers', vue: 'v_liste_chantiers_champs', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'integer'], ['type_element', 'text'], ['code', 'text'], ['libelle', 'text'], ['affaire', 'text'], ['projet', 'text'], ['client', 'text'],
      ['ville', 'text'], ['statut', 'text'], ['date_ouverture', 'date'], ['date_fin_prevue', 'date'], ['conducteur', 'text'],
      ['nb_marches', 'bigint'], ['montant_marches', 'numeric'], ['facture_ht', 'numeric'],
      // db/230 : type déduit (CHANTIER, DEPOT, INTERNE, DOTATION, MATERIEL).
      ['type_chantier', 'text'],
      // db/236 (lot 6 des demandes du 25/10/2026).
      ['code_analytique', 'text'], ['debut_prevu', 'date'], ['debut_reel', 'date'], ['fin_reelle', 'date'], ['charge_affaires', 'text'], ['chef_equipe', 'text'],
    ],
  },
  marches: {
    libelle: 'Marchés', vue: 'v_liste_marches_champs', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'integer'], ['type_element', 'text'], ['code', 'text'], ['libelle', 'text'], ['chantier', 'text'], ['affaire', 'text'], ['client', 'text'],
      ['commande', 'text'], ['nature', 'text'], ['montant_ht', 'numeric'], ['statut', 'text'], ['date_marche', 'date'],
      ['facture_ht', 'numeric'], ['reste_a_facturer', 'numeric'],
    ],
  },
  marches_st: {
    libelle: 'Marchés de sous-traitance', vue: 'v_liste_marches_st_champs', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'integer'], ['type_element', 'text'], ['code', 'text'], ['libelle', 'text'], ['chantier', 'text'], ['affaire', 'text'], ['sous_traitant', 'text'],
      ['marche_vente', 'text'], ['nature', 'text'], ['garantie', 'text'], ['montant_ht', 'numeric'], ['montant_agree', 'numeric'], ['facture_ht', 'numeric'],
      ['reste_a_facturer', 'numeric'], ['statut', 'text'], ['date_marche', 'date'], ['fin_contractuelle', 'date'], ['nb_avenants', 'bigint'],
      ['chantier_id', 'integer'], ['tiers_id', 'bigint'],
    ],
  },
  // Consommation des chantiers (db/1.31, T1231a M12) : réceptions et sorties du magasin, retours en négatif (?chantier=CODE).
  consommation: {
    libelle: 'Consommation des chantiers', vue: 'v_liste_consommation', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['date_piece', 'date'], ['chantier', 'text'], ['chantier_libelle', 'text'], ['operation', 'text'], ['piece', 'text'],
      ['type_piece', 'text'], ['article', 'text'], ['libelle', 'text'], ['quantite', 'numeric'], ['unite', 'text'], ['montant', 'numeric'], ['tiers', 'text'],
      ['chantier_id', 'integer'], ['piece_id', 'bigint'],
    ],
  },
  // Module Stock (db/216) : journal des mouvements, dépôts et chantiers qui tiennent un stock.
  stk_mouvements: {
    libelle: 'Mouvements de stock', vue: 'v_liste_stk_mouvements', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['date_mouvement', 'timestamp with time zone'], ['lieu', 'text'], ['lieu_libelle', 'text'], ['depot', 'boolean'],
      ['article', 'text'], ['article_libelle', 'text'], ['unite', 'text'], ['quantite', 'numeric'], ['sens', 'text'], ['prix', 'numeric'], ['provisoire', 'boolean'],
      ['pmp', 'numeric'], ['valeur', 'numeric'], ['piece', 'text'], ['type_piece', 'text'], ['type_document', 'text'], ['tiers', 'text'], ['emplacement', 'text'],
      ['origine', 'text'], ['element_id', 'bigint'], ['lieu_id', 'bigint'], ['document_id', 'bigint'],
    ],
  },
  // Lots et numéros de série (S24-c, db/272) : stock présent, lieux, chantiers servis (filtre ?chantier=CODE), certificats.
  stk_lots: {
    libelle: 'Lots et numéros de série', vue: 'v_liste_stk_lots', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['numero', 'text'], ['article', 'text'], ['article_libelle', 'text'], ['unite', 'text'], ['suivi', 'text'],
      ['fournisseur', 'text'], ['fabrication', 'date'], ['limite', 'date'], ['coulee', 'text'], ['norme', 'text'], ['quantite', 'numeric'],
      ['lieux', 'ARRAY'], ['chantier', 'ARRAY'], ['certificats', 'bigint'], ['certificat_exige', 'boolean'], ['sans_certificat', 'boolean'], ['perime', 'boolean'],
      ['cree_le', 'timestamp with time zone'], ['element_id', 'bigint'],
    ],
  },
  // Équipements installés chez les clients (module SAV, db/274) : garantie, chantier, état (filtre ?chantier=CODE depuis la fiche du chantier).
  sav_equipements: {
    libelle: 'Équipements installés', vue: 'v_liste_equipements', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['numero', 'text'], ['article', 'text'], ['article_libelle', 'text'], ['libelle', 'text'], ['chantier', 'text'],
      ['chantier_libelle', 'text'], ['tiers', 'text'], ['pose', 'date'], ['fin_garantie', 'date'], ['garantie', 'text'], ['etat', 'text'], ['origine', 'text'],
      ['retire_le', 'date'], ['piece', 'text'], ['cree_le', 'timestamp with time zone'], ['element_id', 'bigint'], ['lieu_id', 'bigint'], ['tiers_id', 'bigint'],
    ],
  },
  depots: {
    libelle: 'Dépôts de stock', vue: 'v_liste_depots_champs', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'integer'], ['type_element', 'text'], ['code', 'text'], ['libelle', 'text'], ['depot', 'boolean'], ['ville', 'text'], ['statut', 'text'],
      ['nb_articles', 'bigint'], ['valeur', 'numeric'], ['nb_emplacements', 'bigint'],
    ],
  },
  salaries: {
    libelle: 'Salariés (démonstration)', vue: 'v_liste_salaries_champs', colonne_id: 'id', colonne_type: 'type_element',
    // Saisie dans les listes : vue simple sur une table ; type_element est calculé (lecture seule dans la base).
    // service : libellé du service principal (lecture seule) ; service_code : son code (db/226).
    modifiable: true, lecture_seule: ['id', 'type_element', 'service'],
    colonnes: [
      ['id', 'integer'], ['type_element', 'text'], ['matricule', 'text'], ['nom', 'text'], ['prenom', 'text'], ['service', 'text'], ['poste', 'text'],
      ['statut', 'text'], ['date_entree', 'date'], ['salaire_brut', 'numeric'], ['heures_mois', 'numeric'], ['actif', 'boolean'],
      ['commentaire', 'text'], ['code', 'text'], ['matricule_paie', 'text'], ['service_code', 'text'], ['usage', 'text'],
    ],
  },
  materiels: {
    libelle: 'Matériels (démonstration)', vue: 'v_liste_materiels_champs', colonne_id: 'id', type_element: 'materiel',
    // famille : libellé du type de matériel (lecture seule) ; famille_code : son code (db/227).
    modifiable: true, lecture_seule: ['id', 'famille'],
    colonnes: [
      ['id', 'integer'], ['code', 'text'], ['designation', 'text'], ['famille', 'text'], ['etat', 'text'], ['chantier', 'text'],
      ['valeur_achat', 'numeric'], ['date_achat', 'date'], ['heures_utilisation', 'integer'], ['heures_revision', 'integer'],
      ['controle_ok', 'boolean'], ['observations', 'text'], ['famille_code', 'text'], ['usage', 'text'],
      // db/230 : identification, garantie, location.
      ['marque', 'text'], ['modele', 'text'], ['numero_serie', 'text'], ['immatriculation', 'text'], ['energie', 'text'],
      ['fin_garantie', 'date'], ['fin_location', 'date'], ['loueur', 'text'],
    ],
  },
  elements: {
    libelle: 'Bibliothèque : articles et ouvrages', vue: 'v_liste_elements_champs', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['bib_code', 'text'], ['code', 'text'], ['type', 'text'], ['libelle', 'text'], ['famille', 'text'],
      ['nature', 'text'], ['regroupement', 'text'], ['gestion', 'text'], ['unite_stock', 'text'], ['scenario_pa', 'text'], ['pa', 'numeric'],
      ['coef_fg', 'numeric'], ['pr', 'numeric'], ['coef_benef', 'numeric'], ['pv', 'numeric'], ['pv_net', 'numeric'], ['actif', 'boolean'],
      ['modifie_le', 'timestamp with time zone'], ['fam_id', 'integer'], ['nat_id', 'integer'],
      // Module Stock (db/217) : marques de l'article.
      ['marques', 'ARRAY'], ['usage', 'text'],
      // db/237 (lot 7 des demandes du 25/10/2026).
      ['mots_cles', 'text'], ['code_barre', 'text'], ['delai_livraison', 'integer'], ['nb_utilisations', 'bigint'],
    ],
  },
  // Annuaire : relations (casquettes) et rôles sont des colonnes multivaluées (tableaux de codes) ; segments et filtres « parmi ».
  personnes: {
    libelle: 'Annuaire : personnes (sociétés, établissements, particuliers…)', vue: 'v_liste_personnes_champs', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['code', 'text'], ['raison_sociale', 'text'], ['nom_commercial', 'text'], ['niveau', 'text'],
      ['casquettes', 'ARRAY'], ['parent', 'text'], ['chemin', 'text'], ['siren', 'text'], ['siret', 'text'], ['tva_intra', 'text'], ['pays', 'text'],
      ['adresse', 'text'], ['code_postal', 'text'], ['ville', 'text'], ['telephone', 'text'], ['email', 'text'], ['contact', 'text'],
      ['societe_base', 'boolean'], ['actif', 'boolean'], ['modifie_le', 'timestamp with time zone'], ['provisoire', 'boolean'], ['usage', 'text'],
      // db/229 : activités (codes de la liste ACTIVITE) et chargé d'affaires du client.
      ['activites', 'ARRAY'], ['charge_affaires', 'text'],
    ],
  },
  individus: {
    libelle: 'Annuaire : individus (contacts, salariés, particuliers…)', vue: 'v_liste_individus_champs', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['civilite', 'text'], ['nom', 'text'], ['prenom', 'text'], ['nom_complet', 'text'], ['personnes', 'text'],
      ['fonction', 'text'], ['roles', 'ARRAY'], ['telephone', 'text'], ['portable', 'text'], ['email', 'text'], ['ville', 'text'], ['utilisateur', 'text'],
      ['actif', 'boolean'], ['modifie_le', 'timestamp with time zone'], ['usage', 'text'],
    ],
  },
  // Factures électroniques reçues (db/296 : v_liste_fe_recues, lot 12 de la facturation électronique) : pièce créée ou flux à traiter.
  fe_recues: {
    libelle: 'Factures électroniques reçues', vue: 'v_liste_fe_recues', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['flux_id', 'bigint'], ['recue_le', 'timestamp with time zone'], ['numero', 'text'],
      ['fournisseur', 'text'], ['siren', 'text'], ['date_facture', 'date'], ['total_ht', 'numeric'], ['total_ttc', 'numeric'], ['etat', 'text'],
      ['syntaxe', 'text'], ['connecteur', 'text'], ['piece_id', 'bigint'], ['type_piece', 'text'], ['numero_piece', 'text'], ['statut_piece', 'text'],
      ['piece_validee', 'boolean'], ['fournisseur_provisoire', 'boolean'], ['erreur', 'text'], ['a_traiter', 'boolean'],
    ],
  },
  // Suivi des flux de facturation électronique (db/1.1_facture_electronique_liste_flux.sql : v_liste_fe_flux) : tous les flux, émis et reçus.
  fe_flux: {
    libelle: 'Flux de facturation électronique', vue: 'v_liste_fe_flux', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['numero_flux', 'bigint'], ['id_plateforme', 'text'], ['sens', 'text'], ['type_flux', 'text'],
      ['numero', 'text'], ['nom', 'text'], ['cree_le', 'timestamp with time zone'], ['depose_le', 'timestamp with time zone'],
      ['modifie_le', 'timestamp with time zone'], ['etat', 'text'], ['accuse', 'text'], ['syntaxe', 'text'], ['profil', 'text'], ['regle', 'text'],
      ['connecteur', 'text'], ['essais', 'integer'], ['tiers', 'text'], ['element', 'text'], ['piece_id', 'bigint'], ['type_piece', 'text'],
      ['numero_piece', 'text'], ['erreur', 'text'], ['en_erreur', 'boolean'],
    ],
  },
  ged: {
    libelle: 'Documents (GED)', vue: 'v_liste_ged', colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'bigint'], ['type_element', 'text'], ['titre', 'text'], ['categorie', 'text'], ['nature', 'text'], ['type_lie', 'text'],
      ['id_lie', 'text'], ['auteur', 'text'], ['date_document', 'date'], ['etat', 'text'], ['coffre', 'boolean'], ['nom_fichier', 'text'],
      ['type_mime', 'text'], ['taille', 'bigint'], ['version', 'integer'], ['objet_mail', 'text'], ['resume', 'text'], ['notes', 'text'],
      ['cree_le', 'timestamp with time zone'], ['cree_par', 'text'],
    ],
  },
  ressources: {
    libelle: 'Ressources : équipes, salariés, intérimaires, matériels, sous-traitants (démonstration)', vue: 'v_liste_ressources',
    colonne_id: 'id', colonne_type: 'type_element',
    colonnes: [
      ['id', 'text'], ['type_element', 'text'], ['code', 'text'], ['libelle', 'text'], ['categorie', 'text'], ['statut', 'text'],
      ['disponible', 'boolean'], ['cout_horaire', 'numeric'], ['chantier', 'text'], ['observations', 'text'],
    ],
  },
};

const col = (code, titre, extra = {}) => ({ code, titre, ...extra });
const nombre = (decimales = 2) => ({ format: 'nombre', decimales });
const fixe = (valeur) => ({ largeur: { mode: 'fixe', valeur } });
const prop = (valeur, min, max) => ({ largeur: { mode: 'proportionnel', valeur, min, max } });

/**
 * Thèmes de vues (liste complétée par les administrateurs). Les types d'élément restreignent les lignes des vues du
 * thème : plusieurs types (Ressources) ou un seul type d'une source plus large (Devis parmi les documents).
 */
export const THEMES_LISTE = [
  { thl_code: 'documents', thl_libelle: 'Documents', thl_icone: '📄', thl_ordre: 10, thl_types: [] },
  { thl_code: 'devis', thl_libelle: 'Devis', thl_icone: '📝', thl_ordre: 20, thl_types: [{ code: 'V_DEVIS', libelle: 'Devis client' }] },
  { thl_code: 'commandes', thl_libelle: 'Commandes clients', thl_icone: '🤝', thl_ordre: 22, thl_types: [{ code: 'V_COMMANDE', libelle: 'Commande client' }] },
  {
    thl_code: 'livraisons', thl_libelle: 'Livraisons et retours', thl_icone: '🚚', thl_ordre: 24,
    thl_types: [{ code: 'V_RECEPTION', libelle: 'Bon de livraison' }, { code: 'V_RETOUR', libelle: 'Bon de retour client' }],
  },
  { thl_code: 'situations', thl_libelle: 'Situations', thl_icone: '📈', thl_ordre: 26, thl_types: [{ code: 'V_SITUATION', libelle: 'Situation de travaux' }, { code: 'V_PRODUCTION', libelle: 'Situation de production' }] },
  {
    thl_code: 'factures', thl_libelle: 'Factures', thl_icone: '💶', thl_ordre: 30,
    thl_types: [{ code: 'V_FACTURE', libelle: 'Facture' }, { code: 'V_FACTURE_AVT', libelle: 'Facture d\'avancement' }, { code: 'V_AVOIR', libelle: 'Avoir' }],
  },
  { thl_code: 'achats_ddp', thl_libelle: 'Demandes de prix', thl_icone: '📨', thl_ordre: 32, thl_types: [{ code: 'A_DEVIS', libelle: 'Demande de prix fournisseur' }] },
  { thl_code: 'achats_commandes', thl_libelle: 'Commandes fournisseurs', thl_icone: '📦', thl_ordre: 34, thl_types: [{ code: 'A_COMMANDE', libelle: 'Commande fournisseur' }] },
  {
    thl_code: 'achats_livraisons', thl_libelle: 'Livraisons et retours fournisseurs', thl_icone: '🚛', thl_ordre: 35,
    thl_types: [{ code: 'A_RECEPTION', libelle: 'Bon de livraison fournisseur' }, { code: 'A_RETOUR', libelle: 'Bon de retour fournisseur' }],
  },
  { thl_code: 'projets', thl_libelle: 'Projets', thl_icone: '🎯', thl_ordre: 11, thl_types: [{ code: 'projet', libelle: 'Projet' }] },
  {
    thl_code: 'ordres', thl_libelle: 'Ordres (exécution)', thl_icone: '🛠', thl_ordre: 38,
    thl_types: [{ code: 'E_OE', libelle: "Ordre d'exécution" }, { code: 'E_PO', libelle: 'Ordre de pose' }, { code: 'E_DAP', libelle: "Demande d'approvisionnement" },
      { code: 'E_BE', libelle: "Ordre du bureau d'études" }, { code: 'E_BM', libelle: 'Ordre du bureau des méthodes' }, { code: 'E_OF', libelle: 'Ordre de fabrication' }, { code: 'E_CO', libelle: 'Ordre de colisage' }, { code: 'E_LI', libelle: 'Ordre de livraison' }, { code: 'E_SAV', libelle: 'Intervention SAV' }, { code: 'E_OST', libelle: 'Ordre de sous-traitance' }, { code: 'E_DAC', libelle: "Demande d'achat" }, { code: 'E_ENT', libelle: "Ordre d'entretien du matériel" }],
  },
  { thl_code: 'pointages', thl_libelle: 'Pointages', thl_icone: '⏱', thl_ordre: 39, thl_types: [{ code: 'pointage', libelle: 'Pointage' }] },
  { thl_code: 'pointages_materiel', thl_libelle: 'Pointages du matériel', thl_icone: '⏱', thl_ordre: 395, thl_types: [{ code: 'pointage_materiel', libelle: 'Pointage du matériel' }] },
  { thl_code: 'repas', thl_libelle: 'Repas des salariés', thl_icone: '🍽', thl_ordre: 40, thl_types: [{ code: 'repas', libelle: 'Repas' }] },
  { thl_code: 'affaires', thl_libelle: 'Affaires', thl_icone: '🗂', thl_ordre: 12, thl_types: [{ code: 'affaire', libelle: 'Affaire' }] },
  { thl_code: 'chantiers', thl_libelle: 'Chantiers', thl_icone: '🏗', thl_ordre: 13, thl_types: [{ code: 'chantier', libelle: 'Chantier' }] },
  { thl_code: 'marches', thl_libelle: 'Marchés', thl_icone: '📜', thl_ordre: 14, thl_types: [{ code: 'marche', libelle: 'Marché' }] },
  { thl_code: 'marches_st', thl_libelle: 'Marchés de sous-traitance', thl_icone: '🤝', thl_ordre: 41, thl_types: [{ code: 'marche', libelle: 'Marché de sous-traitance' }] },
  { thl_code: 'st_ao', thl_libelle: "Appels d'offres de sous-traitance", thl_icone: '📨', thl_ordre: 42, thl_types: [{ code: 'T_AO', libelle: "Appel d'offres de sous-traitance" }] },
  { thl_code: 'st_commandes', thl_libelle: 'Commandes de sous-traitance', thl_icone: '📝', thl_ordre: 43, thl_types: [{ code: 'T_COMMANDE', libelle: 'Commande de sous-traitance' }] },
  {
    thl_code: 'st_factures', thl_libelle: 'Factures de sous-traitance', thl_icone: '🧾', thl_ordre: 44,
    thl_types: [{ code: 'T_FACTURE_AVT', libelle: "Facture d'avancement de sous-traitance" }, { code: 'T_AVOIR', libelle: 'Avoir de sous-traitance' }],
  },
  { thl_code: 'stk_mouvements', thl_libelle: 'Mouvements de stock', thl_icone: '🔁', thl_ordre: 45, thl_types: [{ code: 'mouvement_stock', libelle: 'Mouvement de stock' }] },
  { thl_code: 'consommation', thl_libelle: 'Consommation des chantiers', thl_icone: '📦', thl_ordre: 51,
    thl_types: [{ code: 'A_RECEPTION', libelle: 'Réception' }, { code: 'A_RETOUR', libelle: 'Retour fournisseur' },
      { code: 'S_TRANSFERT', libelle: 'Transfert de stock' }, { code: 'S_SORTIE', libelle: 'Sortie de stock' }] },
  { thl_code: 'depots', thl_libelle: 'Dépôts de stock', thl_icone: '🏬', thl_ordre: 46, thl_types: [{ code: 'chantier', libelle: 'Dépôt' }] },
  { thl_code: 'sav_equipements', thl_libelle: 'Équipements installés', thl_icone: '🔧', thl_ordre: 50, thl_types: [{ code: 'equipement', libelle: 'Équipement' }] },
  { thl_code: 'stk_lots', thl_libelle: 'Lots et numéros de série', thl_icone: '🏷', thl_ordre: 49, thl_types: [{ code: 'stk_lot', libelle: 'Lot' }] },
  { thl_code: 'stock_reservations', thl_libelle: 'Réservations de stock', thl_icone: '📌', thl_ordre: 48, thl_types: [{ code: 'S_RESERVATION', libelle: 'Réservation' }, { code: 'S_DEMANDE', libelle: 'Demande de stock' }] },
  {
    thl_code: 'stock_documents', thl_libelle: 'Entrées, sorties et transferts', thl_icone: '🚚', thl_ordre: 47,
    thl_types: [{ code: 'S_ENTREE', libelle: 'Entrée de stock' }, { code: 'S_SORTIE', libelle: 'Sortie de stock' }, { code: 'S_TRANSFERT', libelle: 'Transfert de stock' }],
  },
  {
    thl_code: 'achats_factures', thl_libelle: 'Factures fournisseurs', thl_icone: '🧾', thl_ordre: 36,
    thl_types: [{ code: 'A_FACTURE', libelle: 'Facture fournisseur' }, { code: 'A_FACTURE_AVT', libelle: 'Situation fournisseur' }, { code: 'A_AVOIR', libelle: 'Avoir fournisseur' }],
  },
  { thl_code: 'salaries', thl_libelle: 'Salariés', thl_icone: '👷', thl_ordre: 40, thl_types: [{ code: 'salarie', libelle: 'Salarié' }, { code: 'interim', libelle: 'Intérimaire' }] },
  { thl_code: 'materiels', thl_libelle: 'Matériels', thl_icone: '🚜', thl_ordre: 50, thl_types: [{ code: 'materiel', libelle: 'Matériel' }] },
  { thl_code: 'bibliotheque', thl_libelle: 'Bibliothèque', thl_icone: '📚', thl_ordre: 65, thl_types: [{ code: 'element', libelle: 'Élément' }] },
  { thl_code: 'tiers', thl_libelle: 'Tiers', thl_icone: '🏢', thl_ordre: 15, thl_vli_defaut: 20, thl_types: [{ code: 'personne', libelle: 'Personne' }] },
  { thl_code: 'contacts', thl_libelle: 'Contacts', thl_icone: '👤', thl_ordre: 16, thl_types: [{ code: 'individu', libelle: 'Individu' }] },
  { thl_code: 'fe_recues', thl_libelle: 'Factures électroniques reçues', thl_icone: '📥', thl_ordre: 37, thl_types: [] },
  { thl_code: 'fe_flux', thl_libelle: 'Flux de facturation électronique', thl_icone: '🔁', thl_ordre: 38, thl_types: [] },
  { thl_code: 'ged', thl_libelle: 'Documents (GED)', thl_icone: '📎', thl_ordre: 70, thl_types: [{ code: 'document_ged', libelle: 'Document' }] },
  {
    thl_code: 'ressources', thl_libelle: 'Ressources', thl_icone: '🧰', thl_ordre: 60,
    thl_types: [{ code: 'equipe', libelle: 'Équipe' }, { code: 'salarie', libelle: 'Salarié' }, { code: 'interim', libelle: 'Intérim' },
      { code: 'materiel', libelle: 'Matériel' }, { code: 'sous_traitant', libelle: 'Sous-traitant' }],
  },
].map((t) => ({ ...t, thl_actif: true }));

export const VUES_LISTE = [
  {
    vli_id: 1, vli_nom: 'Documents', vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
    definition: {
      theme: 'documents',
      source: { mode: 'vue', vue: 'documents', colonne_id: 'id', colonne_type: 'type_element' },
      colonnes: [
        col('type_document', 'Type', { ...prop(1.2, 90, 180) }),
        col('numero', 'N°', { ...fixe(110), style: { gras: true } }),
        col('indice', 'Ind.', { ...fixe(48), alignement: 'centre' }),
        col('date_document', 'Date', { format: 'date', ...fixe(92), recherche: false }),
        col('objet', 'Objet', { ...prop(3, 160) }),
        col('client', 'Tiers', { ...prop(2, 120) }),
        col('chantier', 'Chantier', { ...prop(2, 120) }),
        col('affaire', 'Affaire', { ...fixe(90), masquee: true }),
        col('projet', 'Projet', { ...fixe(90), masquee: true }),
        col('marche', 'Marché', { ...fixe(90), masquee: true }),
        // Statut en pastille (L2) : état affiché calculé (refusé, expiré) sinon code du statut ; libellé de la base masqué.
        col('etat', 'Statut', { format: 'pastille', ...fixe(110), options: PASTILLES_ETAT_DOCUMENT }),
        col('statut', 'Libellé du statut', { ...fixe(110), masquee: true }),
        col('total_ht', 'Total\nHT', { ...nombre(), ...fixe(100), recherche: false }),
        col('net_a_payer', 'Net à\npayer', { ...nombre(), ...fixe(100), recherche: false, style: { gras: true } }),
        col('reference', 'Réf.', { format: 'coche', ...fixe(48), bulle: 'Indice de référence du groupe', recherche: false }),
        col('famille', 'Famille', { masquee: true }),
        // Alertes (CONCEPTION-REGLES-DOCUMENTS.md, R3, P25) : document rejeté à annuler, validité dépassée.
        col('alerte', 'Alerte', { ...prop(1.5, 90, 220), style: { couleur: 'var(--erreur)' } }),
      ],
      segments: [{ colonne: 'type_document', titre: 'Type' }, { colonne: 'etat', titre: 'Statut' }],
      tri: [{ colonne: 'date_document', sens: 'desc' }],
      lignes: 'multi',
      taille_lot: 100,
    },
  },
  {
    vli_id: 2, vli_nom: 'Salariés (démo)', vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
    definition: {
      theme: 'salaries',
      source: { mode: 'vue', vue: 'salaries', colonne_id: 'id', colonne_type: 'type_element' },
      colonnes: [
        col('code', 'Code', { ...fixe(80), bulle: 'Identifiant du salarié (recherche, homonymes)' }),
        col('matricule_paie', 'Matricule\nde paie', { modifiable: true, ...fixe(96) }),
        col('nom', 'Nom', { modifiable: true, ...prop(1.5, 110), style: { gras: true },
          regles: [{ condition: 'NON [actif]', style: { couleur: 'var(--discret)', italique: true, barre: true } }],
        }),
        col('prenom', 'Prénom', { modifiable: true, ...prop(1.2, 100) }),
        col('service', 'Service', { ...prop(1.2, 100) }),
        col('poste', 'Poste', { modifiable: true, ...prop(1.5, 120) }),
        col('statut', 'Contrat', { modifiable: true, format: 'pastille', ...fixe(90),
          options: [{ valeur: 'CDI', libelle: 'CDI', teinte: 'neutre' }, { valeur: 'CDD', libelle: 'CDD', teinte: 'info' }, { valeur: 'INTERIM', libelle: 'Intérim', teinte: 'attention' }],
        }),
        col('date_entree', 'Date\nd\'entrée', { modifiable: true, format: 'date', ...fixe(92), recherche: false }),
        // Salaire et coût absents de la vue livrée (T1231a, M10) : colonne ajoutée volontairement par qui a le droit.
        col('actif', 'Actif', { modifiable: true, format: 'coche', ...fixe(52), recherche: false }),
        col('commentaire', 'Commentaire', { modifiable: true, ...prop(2.5, 140) }),
      ],
      segments: [{ colonne: 'service', titre: 'Service' }, { colonne: 'statut', titre: 'Contrat' }],
      tri: [{ colonne: 'nom', sens: 'asc' }],
      lignes: 'multi',
      taille_lot: 100,
    },
  },
  {
    vli_id: 3, vli_nom: 'Matériels (démo)', vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
    definition: {
      theme: 'materiels',
      source: { mode: 'vue', vue: 'materiels', colonne_id: 'id', type_element: 'materiel' },
      colonnes: [
        col('code', 'Code', { ...fixe(84), style: { gras: true } }),
        col('designation', 'Désignation', { modifiable: true, ...prop(2.5, 160), regles: [{ condition: '[etat] = "PANNE"', style: { couleur: 'var(--erreur)' } }],
        }),
        col('famille', 'Type', { ...prop(1.2, 100) }),
        col('etat', 'État', { modifiable: true, format: 'picto', ...fixe(56),
          options: [
            { valeur: 'DISPO', libelle: 'Disponible', picto: '🟢' }, { valeur: 'CHANTIER', libelle: 'En chantier', picto: '🔵' },
            { valeur: 'PANNE', libelle: 'En panne', picto: '🔴' }, { valeur: 'REBUT', libelle: 'Rebut', picto: '⚫' },
          ],
          regles: [{ condition: '[etat] = "PANNE"', style: { fond: 'var(--erreur-fond)', couleur: 'var(--erreur)' } }],
        }),
        col('chantier', 'Chantier', { modifiable: true, ...prop(1.5, 110) }),
        col('heures_utilisation', 'Heures\nd\'utilisation', { modifiable: true, ...nombre(0), ...fixe(96), recherche: false }),
        col('controle_ok', 'Contrôle\nOK', { modifiable: true, format: 'coche', ...fixe(64), recherche: false }),
        col('valeur_achat', 'Valeur\nd\'achat', { ...nombre(), ...fixe(100), recherche: false }),
        col('observations', 'Observations', { modifiable: true, ...prop(2, 140), masquee: false }),
      ],
      segments: [{ colonne: 'famille', titre: 'Famille' }, { colonne: 'etat', titre: 'État' }],
      tri: [{ colonne: 'code', sens: 'asc' }],
      lignes: 'multi',
      taille_lot: 100,
    },
  },
];

// Vue filtrée par un filtre fixe (appliqué par la base) : les salariés actifs uniquement.
const salaries = VUES_LISTE.find((v) => v.vli_id === 2);
VUES_LISTE.push({
  ...structuredClone(salaries), vli_id: 4, vli_nom: 'Salariés actifs (démo)',
  definition: { ...structuredClone(salaries.definition), filtres: [{ colonne: 'actif', op: 'vrai' }] },
});

// Thèmes filtrants : même source que Documents, restreinte aux types du thème (devis, factures).
const documents = VUES_LISTE.find((v) => v.vli_id === 1);
// Situations et factures : n° de situation du marché et pièce d'avancement liée (db/185), après le numéro.
const COLONNES_AVANCEMENT = [
  col('numero_situation', 'N° sit.', { ...fixe(64), alignement: 'centre', ...nombre(0), recherche: false }),
  col('facture', 'Facture / situation', { ...fixe(130) }),
];
// Devis et factures : dernière relance du journal du module Relances (db/287), après le statut.
// Factures : facture électronique de la pièce (lot 24, db/300), après la dernière relance.
const COLONNE_STATUT_FE = col('statut_fe', 'Facture\nélectronique', { format: 'pastille', ...fixe(120), options: PASTILLES_EMISSION_FE_LISTE, recherche: false,
  bulle: 'Statut du cycle de vie de la facture électronique émise (plateforme), sinon état de l\'émission' });
// Demandes de prix et appels d'offres : code du lot de consultation (db/300), après le numéro, pour filtrer les offres d'un lot.
const COLONNE_LOT = col('lot', 'Lot', { ...fixe(110), bulle: 'Code du lot de consultation : les demandes de la même consultation (menu du document, Lot de consultation)' });
const COLONNE_DERNIERE_RELANCE = col('derniere_relance', 'Dernière\nrelance', { format: 'date', ...fixe(96), recherche: false, bulle: 'Date de la dernière relance faite (module Relances)' });
// Factures (ventes, achats, sous-traitance) : reste à régler, après le net à payer (T1223d, S10-4).
const COLONNE_RESTE_DU = col('reste_du', 'Reste\ndû', { ...nombre(), ...fixe(100), recherche: false, total: 'somme',
  bulle: 'Reste à régler, retenue de garantie comprise (négatif : avoir à imputer) ; vide sans échéancier' });
// Commandes : total sans les quantités soldées, abandonnées (B1226B), après le total HT.
const COLONNE_TOTAL_SOLDE = col('total_solde', 'HT hors\nabandonné', { ...nombre(), ...fixe(100), recherche: false, total: 'somme', total_filtres: [{ colonne: 'etat', op: '<>', valeur: 'REMPLACE' }],
  bulle: 'Total HT sans les quantités soldées, qui ne seront ni livrées ni facturées' });
// Échu (B1227A-M6) : prochaine échéance à régler et jours de retard, après le reste dû.
const COLONNES_ECHEANCE = [
  col('echeance', 'Échéance', { format: 'date', ...fixe(96), recherche: false, bulle: 'Plus ancienne échéance encore à régler' }),
  col('retard_jours', 'Retard\n(jours)', { ...nombre(0), ...fixe(70), recherche: false, regles: [{ condition: '[retard_jours] > 0', style: { couleur: 'var(--erreur)', gras: true } }] }),
];
// Pièces reçues (factures de fournisseurs et de sous-traitants) : numéro du tiers, cherché comme le nôtre (B1226B-M40).
const COLONNE_REFERENCE_EXTERNE = col('reference_externe', 'Réf.\ntiers', { ...fixe(110), bulle: 'Numéro de la pièce chez le fournisseur ou le sous-traitant' });
// Factures reçues contestées (db/1.32) : motif du litige, qui bloque le paiement, après la référence du tiers.
const COLONNE_LITIGE = col('litige_motif', 'En litige', { ...prop(1, 90, 220), style: { couleur: 'var(--erreur)' },
  bulle: 'Facture contestée : son paiement est refusé tant que le litige n\'est pas levé' });
// Totaux sans les versions remplacées par un nouvel indice : la même pièce comptait deux fois (B1226B-M45).
const HORS_REMPLACES = [{ colonne: 'etat', op: '<>', valeur: 'REMPLACE' }];
const vueDocuments = (vli_id, vli_nom, theme, indicateurs = []) => {
  const definition = { ...structuredClone(documents.definition), theme, segments: [{ colonne: 'etat', titre: 'Statut' }], indicateurs };
  // Ligne de total (L3) : montants d'un même type de pièces (pas dans la vue Documents, qui mélange les familles).
  // Situations (de travaux, de production) : montants cumulés depuis le début du marché, les additionner n'a pas de sens (B1227A-M4).
  if (theme !== 'situations') for (const c of definition.colonnes) if (['total_ht', 'net_a_payer'].includes(c.code)) Object.assign(c, { total: 'somme', total_filtres: HORS_REMPLACES });
  if (['situations', 'factures'].includes(theme)) {
    const i = definition.colonnes.findIndex((c) => c.code === 'numero');
    definition.colonnes.splice(i + 1, 0, ...structuredClone(COLONNES_AVANCEMENT));
  }
  if (['achats_ddp', 'st_ao'].includes(theme)) {
    const i = definition.colonnes.findIndex((c) => c.code === 'indice');
    definition.colonnes.splice(i + 1, 0, structuredClone(COLONNE_LOT));
  }
  if (['achats_factures', 'st_factures'].includes(theme)) {
    const i = definition.colonnes.findIndex((c) => c.code === 'indice');
    definition.colonnes.splice(i + 1, 0, structuredClone(COLONNE_REFERENCE_EXTERNE), structuredClone(COLONNE_LITIGE));
  }
  if (['devis', 'factures'].includes(theme)) {
    const i = definition.colonnes.findIndex((c) => c.code === 'etat');
    definition.colonnes.splice(i + 1, 0, structuredClone(COLONNE_DERNIERE_RELANCE));
  }
  if (theme === 'factures') {
    const i = definition.colonnes.findIndex((c) => c.code === 'derniere_relance');
    definition.colonnes.splice(i + 1, 0, structuredClone(COLONNE_STATUT_FE));
  }
  if (['commandes', 'achats_commandes', 'st_commandes'].includes(theme)) {
    const i = definition.colonnes.findIndex((c) => c.code === 'total_ht');
    definition.colonnes.splice(i + 1, 0, structuredClone(COLONNE_TOTAL_SOLDE));
  }
  if (['factures', 'achats_factures', 'st_factures'].includes(theme)) {
    const i = definition.colonnes.findIndex((c) => c.code === 'net_a_payer');
    definition.colonnes.splice(i + 1, 0, structuredClone(COLONNE_RESTE_DU), ...structuredClone(COLONNES_ECHEANCE));
  }
  return { ...structuredClone(documents), vli_id, vli_nom, definition };
};
// Indicateurs des devis (L4, Q5) : relance après 15 jours sans réponse, taux d'acceptation sur 12 mois glissants.
const JOURS_RELANCE = '15';
// État affiché (db/300) : VALIDE = validé, pas encore envoyé ; ACCEPTE = accepté par le client, puis soldé ou facturé.
const DEVIS_ACCEPTES = ['ACCEPTE', 'SOLDE', 'FACTURATION', 'FACTURE'];
const INDICATEURS_DEVIS = [
  { code: 'en_cours', titre: 'Total HT en cours', calcul: 'somme', colonne: 'total_ht', format: 'montant', teinte: 'info',
    bulle: 'Devis validés ou envoyés, non expirés',
    filtres: [{ colonne: 'etat', op: 'dans', valeurs: ['APPROUVE', 'VALIDE', 'ENVOYE'] }] },
  { code: 'a_relancer', titre: 'Devis à relancer', calcul: 'compte', format: 'nombre', teinte: 'attention',
    bulle: `Envoyés depuis plus de ${JOURS_RELANCE} jours, sans réponse`,
    filtres: [{ colonne: 'etat', op: '=', valeur: 'ENVOYE' }, { colonne: 'jours_envoye', op: '>', valeur: JOURS_RELANCE }] },
  { code: 'acceptation', titre: "Taux d'acceptation", calcul: 'ratio', format: 'pourcentage', teinte: 'succes',
    bulle: 'Acceptés (par le client, puis soldés ou facturés) ÷ (acceptés + refusés + expirés), devis des 12 derniers mois',
    filtres: [{ colonne: 'etat', op: 'dans', valeurs: DEVIS_ACCEPTES }, { colonne: 'age_jours', op: '<=', valeur: '365' }],
    denominateur: [{ colonne: 'etat', op: 'dans', valeurs: [...DEVIS_ACCEPTES, ETAT_LISTE_DOCUMENT.REFUSE, ETAT_LISTE_DOCUMENT.EXPIRE] }, { colonne: 'age_jours', op: '<=', valeur: '365' }] },
];
// Indicateurs des factures (B1227A-M6) : montant échu, puis par ancienneté du retard.
const trancheEchue = (code, titre, teinte, ...filtres) => ({ code, titre, calcul: 'somme', colonne: 'echu', format: 'montant', teinte,
  bulle: 'Reste à régler des échéances dépassées des pièces de cette liste, avoirs déduits. Reçus et demandes d\'acompte non compris : voir le solde du tiers', filtres: filtres.map(([op, valeur]) => ({ colonne: 'retard_jours', op, valeur })) });
const INDICATEURS_FACTURES = [
  trancheEchue('echu', 'Échu', 'attention', ['>', '0']),
  trancheEchue('echu_30', 'Échu depuis 1 à 30 jours', 'info', ['>', '0'], ['<=', '30']),
  trancheEchue('echu_60', 'Échu depuis 31 à 60 jours', 'attention', ['>', '30'], ['<=', '60']),
  trancheEchue('echu_plus', 'Échu depuis plus de 60 jours', 'erreur', ['>', '60']),
];
VUES_LISTE.push(vueDocuments(5, 'Devis', 'devis', INDICATEURS_DEVIS), vueDocuments(6, 'Factures et avoirs', 'factures', INDICATEURS_FACTURES));
// Achats (menu Achats du bandeau) : mêmes colonnes, documents filtrés par les types du thème.
VUES_LISTE.push(vueDocuments(9, 'Demandes de prix', 'achats_ddp'), vueDocuments(10, 'Commandes fournisseurs', 'achats_commandes'),
  vueDocuments(11, 'Factures fournisseurs', 'achats_factures', INDICATEURS_FACTURES));
VUES_LISTE.push(vueDocuments(27, 'Commandes clients', 'commandes'), vueDocuments(28, 'Livraisons et retours', 'livraisons'),
  vueDocuments(29, 'Situations de travaux', 'situations'), vueDocuments(30, 'Livraisons et retours fournisseurs', 'achats_livraisons'));

// Sous-traitance (menu Sous-traitance) : documents de la famille T.
VUES_LISTE.push(vueDocuments(1200, "Appels d'offres de sous-traitance", 'st_ao'), vueDocuments(1201, 'Commandes de sous-traitance', 'st_commandes'),
  vueDocuments(1202, 'Factures de sous-traitance', 'st_factures', INDICATEURS_FACTURES));

// Stock (menu Stock) : entrées, sorties et transferts (vue 1300).
VUES_LISTE.push(vueDocuments(1300, 'Entrées, sorties et transferts', 'stock_documents'), vueDocuments(1303, 'Réservations de stock', 'stock_reservations'));

// Structure des affaires : projets, affaires, chantiers, marchés (fiches du même nom).
/** Types de chantier déduits (db/230, f_type_chantier). */
const TYPES_CHANTIER = [
  { valeur: 'CHANTIER', libelle: 'Chantier' }, { valeur: 'DEPOT', libelle: 'Dépôt' }, { valeur: 'INTERNE', libelle: 'Interne' },
  { valeur: 'DOTATION', libelle: 'Dotation (salarié)' }, { valeur: 'MATERIEL', libelle: 'Matériel' },
];
const vueStructure = (vli_id, vli_nom, theme, colonnes, segments, tri = [{ colonne: 'code', sens: 'desc' }]) => ({
  vli_id, vli_nom, vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
  definition: {
    theme, source: { mode: 'vue', vue: theme, colonne_id: 'id', colonne_type: 'type_element' },
    colonnes, segments, tri, lignes: 'multi', taille_lot: 100,
  },
});
const montant = (code, titre, extra = {}) => col(code, titre, { ...nombre(), ...fixe(110), recherche: false, total: 'somme', ...extra });
const statut = (options) => col('statut', 'Statut', { format: 'pastille', ...fixe(100), options });
VUES_LISTE.push(
  vueStructure(31, 'Projets', 'projets', [
    col('code', 'Code', { ...fixe(100), style: { gras: true } }), col('libelle', 'Projet', { ...prop(3, 160) }), col('client', 'Client', { ...prop(2, 120) }),
    statut(PASTILLES_STATUT_STRUCTURE.projet),
    col('date_remise', 'Remise', { format: 'date', ...fixe(92), recherche: false }), montant('montant_estime', 'Montant\nestimé'),
    col('ville', 'Ville', { ...prop(1, 90) }), col('chantier', 'Chantier', { ...fixe(100) }), col('responsable', 'Responsable', { masquee: true }),
    col('nb_documents', 'Docs', { ...nombre(0), ...fixe(56), recherche: false }),
  ], [{ colonne: 'statut', titre: 'Statut' }, { colonne: 'responsable', titre: 'Responsable' }]),
  vueStructure(32, 'Affaires', 'affaires', [
    col('code', 'Code', { ...fixe(100), style: { gras: true } }), col('libelle', 'Affaire', { ...prop(3, 160) }), col('nature', 'Nature', { ...fixe(90) }),
    col('client', 'Client', { ...prop(2, 120) }), statut(PASTILLES_STATUT_STRUCTURE.affaire), col('nb_chantiers', 'Chantiers', { ...nombre(0), ...fixe(70), recherche: false }),
    montant('montant_marches', 'Marchés\nHT'), montant('facture_ht', 'Facturé\nHT'), col('responsable', 'Responsable', { masquee: true }),
  ], [{ colonne: 'nature', titre: 'Nature' }, { colonne: 'statut', titre: 'Statut' }]),
  vueStructure(33, 'Chantiers', 'chantiers', [
    col('code', 'Code', { ...fixe(100), style: { gras: true } }), col('libelle', 'Chantier', { ...prop(3, 160) }), col('affaire', 'Affaire', { ...fixe(90) }),
    col('client', 'Client', { ...prop(2, 120) }), col('ville', 'Ville', { ...prop(1, 90) }), statut(PASTILLES_STATUT_STRUCTURE.chantier),
    col('conducteur', 'Conducteur', { masquee: true }), col('projet', 'Projet', { masquee: true }),
    col('nb_marches', 'Marchés', { ...nombre(0), ...fixe(64), recherche: false }), montant('montant_marches', 'Marchés\nHT'), montant('facture_ht', 'Facturé\nHT'),
    col('type_chantier', 'Type', { format: 'combo', ...fixe(90), options: TYPES_CHANTIER }),
  ], [{ colonne: 'type_chantier', titre: 'Type' }, { colonne: 'statut', titre: 'Statut' }, { colonne: 'affaire', titre: 'Affaire' }]),
  vueStructure(34, 'Marchés', 'marches', [
    col('code', 'Code', { ...fixe(110), style: { gras: true } }), col('libelle', 'Marché', { ...prop(3, 160) }), col('chantier', 'Chantier', { ...fixe(100) }),
    col('client', 'Client', { ...prop(2, 120) }), col('commande', 'Commande', { ...fixe(110) }), col('nature', 'Nature', { ...fixe(70) }),
    montant('montant_ht', 'Montant\nHT'), montant('facture_ht', 'Facturé\nHT'), montant('reste_a_facturer', 'Reste à\nfacturer', { style: { gras: true } }),
    statut(PASTILLES_STATUT_STRUCTURE.marche), col('affaire', 'Affaire', { masquee: true }),
  ], [{ colonne: 'statut', titre: 'Statut' }, { colonne: 'chantier', titre: 'Chantier' }]),
  vueStructure(1203, 'Marchés de sous-traitance', 'marches_st', [
    col('code', 'Code', { ...fixe(120), style: { gras: true } }), col('libelle', 'Marché', { ...prop(3, 160) }), col('sous_traitant', 'Sous-traitant', { ...prop(2, 120) }),
    col('chantier', 'Chantier', { ...fixe(100) }), col('marche_vente', 'Marché de vente', { ...fixe(110) }), col('nature', 'Nature', { ...fixe(70) }),
    col('garantie', 'Garantie', { ...fixe(120) }), montant('montant_ht', 'Commandé\nHT'), montant('montant_agree', 'Agréé'), montant('facture_ht', 'Facturé\nHT'),
    montant('reste_a_facturer', 'Reste à\nfacturer', { style: { gras: true } }), col('fin_contractuelle', 'Fin\ncontractuelle', { format: 'date', ...fixe(92), recherche: false }),
    statut(PASTILLES_STATUT_STRUCTURE.marche), col('affaire', 'Affaire', { masquee: true }),
  ], [{ colonne: 'statut', titre: 'Statut' }, { colonne: 'sous_traitant', titre: 'Sous-traitant' }]),
);

// Stock : mouvements (1301) et dépôts (1302).
VUES_LISTE.push(
  vueStructure(1301, 'Mouvements de stock', 'stk_mouvements', [
    col('date_mouvement', 'Date', { format: 'date', ...fixe(92), recherche: false }), col('lieu', 'Lieu', { ...fixe(100) }),
    col('article', 'Article', { ...fixe(100), style: { gras: true } }), col('article_libelle', 'Libellé', { ...prop(3, 160) }),
    col('quantite', 'Quantité', { ...nombre(3), ...fixe(90), recherche: false }), col('unite', 'U.', { ...fixe(44), alignement: 'centre' }),
    col('sens', 'Sens', { ...fixe(64) }), montant('prix', 'Prix', { ...nombre(4), total: undefined }), col('provisoire', 'Prov.', { format: 'coche', ...fixe(50), masquee: true }),
    montant('pmp', 'PMP', { ...nombre(4), masquee: true, total: undefined }), montant('valeur', 'Valeur'), col('piece', 'Pièce', { ...fixe(110) }),
    col('type_piece', 'Type de pièce', { ...prop(1.5, 110) }), col('tiers', 'Tiers', { ...prop(2, 110) }), col('emplacement', 'Emplacement', { ...fixe(90), masquee: true }),
  ], [{ colonne: 'lieu', titre: 'Lieu' }, { colonne: 'sens', titre: 'Sens' }, { colonne: 'type_piece', titre: 'Type de pièce' }],
  [{ colonne: 'date_mouvement', sens: 'desc' }]),
  vueStructure(1302, 'Dépôts de stock', 'depots', [
    col('code', 'Code', { ...fixe(110), style: { gras: true } }), col('libelle', 'Dépôt', { ...prop(3, 160) }), col('depot', 'Dépôt géré', { format: 'coche', ...fixe(80) }),
    col('ville', 'Ville', { ...prop(1.5, 100) }), col('nb_articles', 'Articles', { ...nombre(0), ...fixe(80), recherche: false }),
    montant('valeur', 'Valeur'), col('nb_emplacements', 'Emplacements', { ...nombre(0), ...fixe(100), recherche: false }), col('statut', 'Statut', { ...fixe(80) }),
  ], [{ colonne: 'statut', titre: 'Statut' }]),
  vueStructure(1305, 'Équipements installés', 'sav_equipements', [
    col('numero', 'N° de série', { ...fixe(130), style: { gras: true } }), col('article', 'Article', { ...fixe(100) }), col('article_libelle', 'Libellé', { ...prop(3, 160) }),
    col('chantier', 'Chantier', { ...fixe(100) }), col('chantier_libelle', 'Désignation du chantier', { ...prop(2, 120), masquee: true }), col('tiers', 'Client', { ...prop(2, 120) }),
    col('pose', 'Pose', { format: 'date', ...fixe(92), recherche: false }), col('fin_garantie', 'Fin de garantie', { format: 'date', ...fixe(100), recherche: false }),
    col('garantie', 'Garantie', { format: 'pastille', ...fixe(90), options: [{ valeur: 'EN_COURS', libelle: 'En cours', teinte: 'succes' }, { valeur: 'ECHUE', libelle: 'Échue', teinte: 'attention' }, { valeur: 'SANS', libelle: 'Sans', teinte: 'neutre' }] }),
    col('etat', 'État', { format: 'pastille', ...fixe(90), options: [{ valeur: 'INSTALLE', libelle: 'Installé', teinte: 'succes' }, { valeur: 'RETIRE', libelle: 'Retiré', teinte: 'neutre' }, { valeur: 'REMPLACE', libelle: 'Remplacé', teinte: 'info' }] }),
    col('piece', 'Pièce', { ...fixe(110), masquee: true }), col('retire_le', 'Retiré le', { format: 'date', ...fixe(92), recherche: false, masquee: true }),
  ], [{ colonne: 'etat', titre: 'État' }, { colonne: 'garantie', titre: 'Garantie' }], [{ colonne: 'numero', sens: 'asc' }]),
  vueStructure(1304, 'Lots et numéros de série', 'stk_lots', [
    col('numero', 'N° de lot', { ...fixe(120), style: { gras: true } }), col('article', 'Article', { ...fixe(100) }), col('article_libelle', 'Libellé', { ...prop(3, 160) }),
    col('quantite', 'En stock', { ...nombre(3), ...fixe(90), recherche: false }), col('unite', 'U.', { ...fixe(44), alignement: 'centre' }),
    col('lieux', 'Lieux', { ...prop(1.5, 110) }), col('chantier', 'Chantiers servis', { ...prop(2, 120) }), col('fournisseur', 'Fournisseur', { ...prop(2, 120) }),
    col('fabrication', 'Fabrication', { format: 'date', ...fixe(92), recherche: false, masquee: true }), col('limite', 'Date limite', { format: 'date', ...fixe(92), recherche: false }),
    col('coulee', 'Coulée', { ...fixe(90) }), col('norme', 'Norme', { ...fixe(90), masquee: true }),
    col('certificats', 'Certificats', { ...nombre(0), ...fixe(80), recherche: false }), col('sans_certificat', 'Sans certificat', { format: 'coche', ...fixe(80) }),
    col('perime', 'Périmé', { format: 'coche', ...fixe(64) }), col('suivi', 'Suivi', { ...fixe(64), masquee: true }),
  ], [{ colonne: 'perime', titre: 'Périmé' }, { colonne: 'sans_certificat', titre: 'Sans certificat' }], [{ colonne: 'numero', sens: 'asc' }]),
);

// Consommé d'un chantier (1306) : montants additionnables, retours en négatif.
VUES_LISTE.push(
  vueStructure(1306, 'Consommé', 'consommation', [
    col('date_piece', 'Date', { format: 'date', ...fixe(92), recherche: false }), col('chantier', 'Chantier', { ...fixe(100) }),
    col('chantier_libelle', 'Désignation du chantier', { ...prop(2, 120), masquee: true }), col('operation', 'Opération', { ...fixe(140) }), col('piece', 'Pièce', { ...fixe(110) }),
    col('article', 'Article', { ...fixe(100), style: { gras: true } }), col('libelle', 'Libellé', { ...prop(3, 160) }),
    col('quantite', 'Quantité', { ...nombre(3), ...fixe(90), recherche: false }), col('unite', 'U.', { ...fixe(44), alignement: 'centre' }), montant('montant', 'Montant\nHT'),
    col('tiers', 'Fournisseur', { ...prop(2, 110) }), col('type_piece', 'Type de pièce', { ...prop(1.5, 110), masquee: true }),
    col('piece_id', 'Identifiant de la pièce', { ...fixe(80), masquee: true, recherche: false }),
  ], [{ colonne: 'operation', titre: 'Opération' }, { colonne: 'article', titre: 'Article' }], [{ colonne: 'date_piece', sens: 'desc' }]),
);

// Thème à plusieurs types d'élément : toutes les ressources dans une seule vue.
VUES_LISTE.push({
  vli_id: 7, vli_nom: 'Ressources (démo)', vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
  definition: {
    theme: 'ressources',
    source: { mode: 'vue', vue: 'ressources', colonne_id: 'id', colonne_type: 'type_element' },
    colonnes: [
      col('type_element', 'Type', {
        format: 'picto', ...fixe(52),
        options: [
          { valeur: 'equipe', libelle: 'Équipe', picto: '👥' }, { valeur: 'salarie', libelle: 'Salarié', picto: '👷' },
          { valeur: 'interim', libelle: 'Intérimaire', picto: '🧑‍🔧' }, { valeur: 'materiel', libelle: 'Matériel', picto: '🚜' },
          { valeur: 'sous_traitant', libelle: 'Sous-traitant', picto: '🏢' },
        ],
      }),
      col('code', 'Code', { ...fixe(90), style: { gras: true } }),
      col('libelle', 'Ressource', { ...prop(2.5, 160) }),
      col('categorie', 'Catégorie', { ...prop(1.5, 110) }),
      col('statut', 'Statut /\nfonction', { ...prop(1.5, 110) }),
      col('disponible', 'Dispo.', { format: 'coche', ...fixe(56), recherche: false,
        regles: [{ condition: 'NON [disponible]', style: { fond: 'var(--erreur-fond)', couleur: 'var(--erreur)' } }] }),
      col('cout_horaire', 'Coût\nhoraire', { ...nombre(), ...fixe(90), recherche: false }),
      col('chantier', 'Chantier', { ...prop(1.5, 110) }),
      col('observations', 'Observations', { ...prop(2, 140) }),
    ],
    segments: [{ colonne: 'type_element', titre: 'Type' }, { colonne: 'categorie', titre: 'Catégorie' }],
    tri: [{ colonne: 'libelle', sens: 'asc' }],
    lignes: 'multi',
    taille_lot: 100,
  },
});

// Éléments auxquels un document de la GED est rattaché : types de pièces des thèmes, fiches et notes, en toutes lettres (B1227B).
const TYPES_ELEMENT_GED = [...new Map([...THEMES_LISTE.flatMap((t) => t.thl_types ?? []).map((t) => [t.code, t.libelle]),
  ['document', 'Document'], ['crm_note', 'Note'], ['marche', 'Marché'], ['affaire', 'Affaire'], ['projet', 'Projet'], ['chantier', 'Chantier']])]
  .map(([valeur, libelle]) => ({ valeur, libelle }));

// Recherche de documents dans la GED (la vue simplifiée est dans l'onglet Pièces jointes des fiches).
VUES_LISTE.push({
  vli_id: 8, vli_nom: 'Documents GED', vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
  definition: {
    theme: 'ged',
    source: { mode: 'vue', vue: 'ged', colonne_id: 'id', colonne_type: 'type_element' },
    colonnes: [
      col('nature', '', { format: 'picto', ...fixe(36), options: [{ valeur: 'mail', libelle: 'Mail', picto: '✉️' }, { valeur: 'fichier', libelle: 'Fichier', picto: '📄' }] }),
      col('titre', 'Titre', { ...prop(3, 180), style: { gras: true } }),
      col('categorie', 'Catégorie', {
        format: 'combo', ...prop(1.2, 110),
        options: [['devis_signe', 'Devis signé'], ['facture_recue', 'Facture reçue'], ['facture_emise', 'Facture émise'], ['contrat', 'Contrat'],
          ['courrier', 'Courrier'], ['mail', 'Mail'], ['photo', 'Photo'], ['plan', 'Plan'], ['certificat', 'Certificat / habilitation'], ['autre', 'Autre']]
          .map(([valeur, libelle]) => ({ valeur, libelle })),
      }),
      col('date_document', 'Date', { format: 'date', ...fixe(92), recherche: false }),
      col('auteur', 'Auteur', { ...prop(1.5, 110) }),
      col('type_lie', 'Élément', { ...prop(1.2, 110), format: 'combo', options: TYPES_ELEMENT_GED }),
      col('id_lie', 'N°', { ...fixe(56) }),
      col('etat', 'État', { ...fixe(90) }),
      col('coffre', 'Coffre', { format: 'coche', ...fixe(60), bulle: 'Archivé au coffre-fort', recherche: false,
        regles: [{ condition: '[coffre]', style: { fond: 'var(--alerte-fond)' } }] }),
      col('version', 'Ver.', { ...nombre(0), ...fixe(48), recherche: false }),
      col('taille', 'Taille\n(octets)', { ...nombre(0), ...fixe(90), recherche: false }),
      col('resume', 'Résumé', { ...prop(2.5, 140) }),
      col('objet_mail', 'Objet du mail', { masquee: true }),
      col('notes', 'Notes', { masquee: true }),
      col('nom_fichier', 'Fichier', { masquee: true }),
    ],
    segments: [{ colonne: 'categorie', titre: 'Catégorie' }, { colonne: 'type_lie', titre: 'Élément' }],
    tri: [{ colonne: 'date_document', sens: 'desc' }],
    lignes: 'multi',
    taille_lot: 100,
  },
});

// Bibliothèque : articles, ouvrages, tous les éléments (segments bibliothèque, famille, regroupement, gestion).
const OPTIONS_TYPE_ELEMENT = [
  { valeur: 'ARTICLE', libelle: 'Article', picto: '🧱' }, { valeur: 'OUVRAGE', libelle: 'Ouvrage', picto: '🏗️' },
  { valeur: 'ENSEMBLE', libelle: 'Ensemble', picto: '🧩' }, { valeur: 'POSTE_PIED', libelle: 'Poste de pied', picto: '🧾' },
  { valeur: 'TEXTE', libelle: 'Texte', picto: '📝' },
];
const OPTIONS_GESTION = [
  { valeur: 'STOCK', libelle: 'Stock', picto: '📦' }, { valeur: 'ACHAT', libelle: 'Achat', picto: '🛒' },
  { valeur: 'SOUS_TRAITANCE', libelle: 'Sous-traitance', picto: '🤝' }, { valeur: 'NON_GERE', libelle: 'Non géré', picto: '➖' },
];
const vueElements = (vli_id, vli_nom, filtres) => ({
  vli_id, vli_nom, vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
  definition: {
    theme: 'bibliotheque',
    source: { mode: 'vue', vue: 'elements', colonne_id: 'id', colonne_type: 'type_element' },
    filtres,
    colonnes: [
      col('type', '', { format: 'picto', ...fixe(36), options: OPTIONS_TYPE_ELEMENT }),
      col('bib_code', 'Bib.', { ...fixe(52) }),
      col('code', 'Code', { ...fixe(90), style: { gras: true } }),
      col('libelle', 'Libellé', { ...prop(3, 200) }),
      col('famille', 'Famille', { ...prop(1.6, 120) }),
      col('regroupement', 'Regroupement', { ...prop(1, 90) }),
      col('gestion', 'Gestion', { format: 'picto', ...fixe(64), options: OPTIONS_GESTION }),
      col('unite_stock', 'U.', { ...fixe(44), alignement: 'centre' }),
      col('marques', 'Marques', { ...prop(1, 90), masquee: true }),
      // Lot 7 : mots-clés et code-barres cherchés par la recherche de la liste (colonnes masquées).
      col('mots_cles', 'Mots-clés', { ...prop(1, 120), masquee: true }),
      col('code_barre', 'Code-barres', { ...fixe(120), masquee: true }),
      col('delai_livraison', 'Délai (j)', { ...nombre(0), ...fixe(60), recherche: false, masquee: true }),
      col('nb_utilisations', 'Utilisé dans', { ...nombre(0), ...fixe(70), recherche: false, masquee: true }),
      col('pa', 'PA', { ...nombre(4), ...fixe(84), recherche: false }),
      col('pr', 'PR', { ...nombre(4), ...fixe(84), recherche: false }),
      col('pv_net', 'PV net', { ...nombre(2), ...fixe(84), recherche: false, style: { gras: true } }),
      col('coef_benef', 'Coef.\nbénéf.', { ...nombre(4), ...fixe(70), recherche: false, masquee: true }),
      col('nature', 'Nature', { masquee: true }),
      col('scenario_pa', 'Scénario PA', { masquee: true }),
      col('actif', 'Actif', { format: 'coche', ...fixe(52), recherche: false, regles: [{ condition: 'NON [actif]', style: { couleur: 'var(--discret)', italique: true } }] }),
    ],
    // Familles et natures : arbres du panneau de la liste (filtres fam_id, nat_id) plutôt que des segments.
    segments: [{ colonne: 'bib_code', titre: 'Bibliothèque' }, { colonne: 'type', titre: 'Type' }, { colonne: 'gestion', titre: 'Gestion' }],
    tri: [{ colonne: 'code', sens: 'asc' }],
    lignes: 'multi',
    taille_lot: 100,
  },
});
VUES_LISTE.push(vueElements(12, 'Articles', [{ colonne: 'type', op: '=', valeur: 'ARTICLE' }]), vueElements(13, 'Ouvrages', [{ colonne: 'type', op: '=', valeur: 'OUVRAGE' }]),
  vueElements(14, 'Tous les éléments', []), vueElements(15, 'Ensembles', [{ colonne: 'type', op: '=', valeur: 'ENSEMBLE' }]),
  vueElements(1400, 'Textes', [{ colonne: 'type', op: '=', valeur: 'TEXTE' }]));

// Annuaire : tiers (personnes) par relation, contacts (individus).
const OPTIONS_CASQUETTES = CASQUETTES.map((c) => ({ valeur: c.code, libelle: c.libelle, picto: c.icone }));
const OPTIONS_NIVEAUX = NIVEAUX.map((n) => ({ valeur: n.code, libelle: n.libelle, picto: n.icone }));
const OPTIONS_ROLES = ROLES.map((r) => ({ valeur: r.code, libelle: r.libelle, picto: r.icone }));
/** Vues ouvertes d'abord par les fenêtres de choix (I1, `annuaire/choix.js`) : toutes les lignes, filtre de l'appel retirable. */
export const VUES_CHOIX = Object.freeze({ tiers: 20, contacts: 25, societe: 26 });
const vuePersonnes = (vli_id, vli_nom, casquettes = null, filtres = []) => ({
  vli_id, vli_nom, vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
  definition: {
    theme: 'tiers',
    source: { mode: 'vue', vue: 'personnes', colonne_id: 'id', colonne_type: 'type_element' },
    filtres: [...(casquettes ? [{ colonne: 'casquettes', op: 'dans', valeurs: casquettes }] : []), ...filtres],
    colonnes: [
      col('niveau', '', { format: 'picto', ...fixe(36), options: OPTIONS_NIVEAUX }),
      col('code', 'Code', { ...fixe(84) }),
      col('raison_sociale', 'Raison sociale', { ...prop(2.6, 180), style: { gras: true },
        regles: [{ condition: 'NON [actif]', style: { couleur: 'var(--discret)', italique: true, barre: true } }] }),
      col('provisoire', 'Provisoire', { format: 'coche', ...fixe(70), recherche: false }),
      col('casquettes', 'Relations', { format: 'combo', ...prop(1.6, 120), options: OPTIONS_CASQUETTES }),
      col('parent', 'Niveau supérieur', { ...prop(1.4, 110) }),
      col('ville', 'Ville', { ...prop(1, 90) }),
      col('telephone', 'Téléphone', { ...fixe(118) }),
      col('email', 'E-mail', { ...prop(1.4, 120) }),
      col('contact', 'Contact', { ...prop(1.2, 100) }),
      col('siret', 'SIRET', { ...fixe(120), masquee: true }),
      col('nom_commercial', 'Nom commercial', { masquee: true }),
      col('chemin', 'Hiérarchie', { masquee: true }),
      col('tva_intra', 'TVA intracom.', { masquee: true }),
      col('code_postal', 'CP', { masquee: true }),
      col('pays', 'Pays', { ...fixe(48), masquee: true }),
      col('actif', 'Actif', { format: 'coche', ...fixe(52), recherche: false }),
      col('activites', 'Activités', { ...prop(1.4, 110), masquee: true }),
      col('charge_affaires', "Chargé d'affaires", { ...prop(1.2, 100), masquee: true }),
    ],
    segments: [{ colonne: 'niveau', titre: 'Niveau' }, { colonne: 'casquettes', titre: 'Relation' }, { colonne: 'activites', titre: 'Activité' }, { colonne: 'ville', titre: 'Ville' }],
    tri: [{ colonne: 'raison_sociale', sens: 'asc' }],
    lignes: 'multi',
    taille_lot: 100,
  },
});
VUES_LISTE.push(
  vuePersonnes(VUES_CHOIX.tiers, 'Tous les tiers'),
  vuePersonnes(21, 'Clients et prospects', ['CLIENT', 'PROSPECT']),
  vuePersonnes(22, 'Fournisseurs et loueurs', ['FOURNISSEUR', 'LOUEUR']),
  vuePersonnes(23, 'Sous-traitants, cotraitants, intérim', ['SOUS_TRAITANT', 'COTRAITANT', 'INTERIM']),
  vuePersonnes(24, 'Prescripteurs et maîtres d\'ouvrage', ['ARCHITECTE', 'MOE', 'BE', 'BC', 'MOA']),
  vuePersonnes(19, 'Tiers provisoires à valider', null, [{ colonne: 'provisoire', op: 'vrai' }]),
);
const vueIndividus = (vli_id, vli_nom, filtres = []) => ({
  vli_id, vli_nom, vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
  definition: {
    theme: 'contacts',
    source: { mode: 'vue', vue: 'individus', colonne_id: 'id', colonne_type: 'type_element' },
    filtres,
    colonnes: [
      col('nom_complet', 'Nom', { ...prop(1.6, 140), style: { gras: true },
        regles: [{ condition: 'NON [actif]', style: { couleur: 'var(--discret)', italique: true, barre: true } }] }),
      col('personnes', 'Rattaché à', { ...prop(2.2, 160) }),
      col('fonction', 'Fonction', { ...prop(1.4, 110) }),
      col('roles', 'Rôles', { format: 'combo', ...prop(1.4, 110), options: OPTIONS_ROLES }),
      col('portable', 'Portable', { ...fixe(118) }),
      col('telephone', 'Téléphone', { ...fixe(118) }),
      col('email', 'E-mail', { ...prop(1.6, 140) }),
      col('ville', 'Ville', { ...prop(0.8, 80), masquee: true }),
      col('utilisateur', 'Identifiant', { masquee: true }),
      col('actif', 'Actif', { format: 'coche', ...fixe(52), recherche: false }),
    ],
    segments: [{ colonne: 'roles', titre: 'Rôle' }],
    tri: [{ colonne: 'nom_complet', sens: 'asc' }],
    lignes: 'multi',
    taille_lot: 100,
  },
});
VUES_LISTE.push(
  vueIndividus(VUES_CHOIX.contacts, 'Tous les contacts'),
  vueIndividus(VUES_CHOIX.societe, 'Notre société (rôles internes)', [{ colonne: 'roles', op: 'nonvide' }]),
);

// Ordres du module Exécution (identifiants 1000 et suivants : jamais en conflit avec les vues créées par les utilisateurs).
const ETATS_EXECUTION_LISTE = [
  { valeur: 'A_FAIRE', libelle: 'À faire', picto: '⚪' }, { valeur: 'EN_ATTENTE', libelle: 'En attente', picto: '⏸' },
  { valeur: 'EN_COURS', libelle: 'En cours', picto: '🔵' }, { valeur: 'BLOQUE', libelle: 'Bloqué', picto: '⛔' }, { valeur: 'TERMINE', libelle: 'Terminé', picto: '✅' },
];
/** Ordres : « Validé » s'affiche « Pris en charge » (libellé du statut des types de la famille E). */
const PASTILLES_ORDRE = PASTILLES_ETAT_DOCUMENT.map((o) => (o.valeur === 'VALIDE' ? { ...o, libelle: 'Pris en charge' } : o));
const vueOrdres = (vli_id, vli_nom, filtres = []) => ({
  vli_id, vli_nom, vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
  definition: {
    theme: 'ordres',
    source: { mode: 'vue', vue: 'ordres', colonne_id: 'id', colonne_type: 'type_element' },
    filtres,
    colonnes: [
      col('type_document', 'Type', { ...prop(1.2, 90, 170) }),
      col('numero', 'N°', { ...fixe(110), style: { gras: true } }),
      col('date_document', 'Date', { format: 'date', ...fixe(92), recherche: false }),
      col('objet', 'Objet', { ...prop(3, 160) }),
      col('chantier', 'Chantier', { ...prop(2, 120) }),
      col('service', 'Service', { ...prop(1.2, 90) }),
      col('responsable', 'Responsable', { ...prop(1.4, 100) }),
      col('etat_execution', 'Exécution', { format: 'picto', ...fixe(80), options: ETATS_EXECUTION_LISTE }),
      col('motif', 'Motif', { ...prop(1.5, 100), style: { couleur: 'var(--erreur)' } }),
      col('etape_en_cours', 'Étape', { ...prop(1.4, 100) }),
      col('prochaine_date', 'Prochaine date', { format: 'date', ...fixe(92), recherche: false,
        regles: [{ condition: '[en_retard]', style: { couleur: 'var(--erreur)', gras: true } }] }),
      col('ressource', 'Ressource', { ...prop(1.4, 100), masquee: true }),
      col('etat', 'Statut', { format: 'pastille', ...fixe(110), options: PASTILLES_ORDRE }),
      col('statut', 'Libellé du statut', { ...fixe(110), masquee: true }),
      col('debut_prevu', 'Début prévu', { format: 'date', ...fixe(92), recherche: false }),
      col('fin_prevue', 'Fin prévue', { format: 'date', ...fixe(92), recherche: false,
        regles: [{ condition: '[en_retard]', style: { couleur: 'var(--erreur)', gras: true } }] }),
      col('heures_budget', 'Heures', { ...nombre(1), ...fixe(80), recherche: false }),
      col('client', 'Client', { ...prop(1.5, 100), masquee: true }),
      col('marche', 'Marché', { ...fixe(90), masquee: true }),
      col('affaire', 'Affaire', { ...fixe(90), masquee: true }),
      col('total_ht', 'Total HT', { ...nombre(), ...fixe(100), recherche: false, masquee: true }),
      col('en_retard', 'En retard', { format: 'coche', ...fixe(60), masquee: true }),
    ],
    segments: [{ colonne: 'etat_execution', titre: 'Exécution' }, { colonne: 'service', titre: 'Service' }],
    tri: [{ colonne: 'date_document', sens: 'desc' }],
    lignes: 'multi',
    taille_lot: 100,
  },
});
VUES_LISTE.push(
  vueOrdres(1000, 'Tous les ordres'),
  vueOrdres(1001, "Ordres d'exécution", [{ colonne: 'type_element', op: '=', valeur: 'E_OE' }]),
  vueOrdres(1002, 'Ordres de pose', [{ colonne: 'type_element', op: '=', valeur: 'E_PO' }]),
  vueOrdres(1003, "Demandes d'approvisionnement", [{ colonne: 'type_element', op: '=', valeur: 'E_DAP' }]),
  vueOrdres(1004, 'Ordres bloqués', [{ colonne: 'etat_execution', op: '=', valeur: 'BLOQUE' }]),
  vueOrdres(1005, 'Ordres en retard', [{ colonne: 'en_retard', op: 'vrai' }]),
  vueOrdres(1100, "Ordres du bureau d'études", [{ colonne: 'type_element', op: '=', valeur: 'E_BE' }]),
  vueOrdres(1101, 'Ordres des méthodes', [{ colonne: 'type_element', op: '=', valeur: 'E_BM' }]),
  vueOrdres(1102, 'Ordres de fabrication', [{ colonne: 'type_element', op: '=', valeur: 'E_OF' }]),
  vueOrdres(1103, 'Ordres de colisage', [{ colonne: 'type_element', op: '=', valeur: 'E_CO' }]),
  vueOrdres(1104, 'Ordres de livraison', [{ colonne: 'type_element', op: '=', valeur: 'E_LI' }]),
  vueOrdres(1105, 'Interventions SAV', [{ colonne: 'type_element', op: '=', valeur: 'E_SAV' }]),
  vueOrdres(1106, 'Ordres de sous-traitance', [{ colonne: 'type_element', op: '=', valeur: 'E_OST' }]),
  vueOrdres(1107, "Demandes d'achat", [{ colonne: 'type_element', op: '=', valeur: 'E_DAC' }]),
  vueOrdres(1108, "Ordres d'entretien du matériel", [{ colonne: 'type_element', op: '=', valeur: 'E_ENT' }]),
);

// Pointages (module Pointage, identifiants 1010 et suivants).
const vuePointages = (vli_id, vli_nom, filtres = []) => ({
  vli_id, vli_nom, vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
  definition: {
    theme: 'pointages',
    source: { mode: 'vue', vue: 'pointages', colonne_id: 'id', colonne_type: 'type_element' },
    filtres,
    colonnes: [
      col('date_pointage', 'Date', { format: 'date', ...fixe(92), recherche: false }),
      col('salarie', 'Salarié', { ...prop(2, 130), style: { gras: true } }),
      col('matricule', 'Matricule', { ...fixe(80), masquee: true }),
      col('service', 'Service', { ...prop(1.2, 90) }),
      col('chantier', 'Chantier', { ...fixe(110) }),
      col('chantier_libelle', 'Libellé du chantier', { ...prop(2, 120) }),
      col('ordre', 'Ordre', { ...fixe(110) }),
      col('type_mo', 'Type de MO', { ...prop(1.3, 100) }),
      col('sous_type', 'Sous-type', { ...prop(1, 90) }),
      col('heures', 'Heures', { ...nombre(2), ...fixe(70), recherche: false, total: 'somme' }),
      col('motif', 'Motif', { ...prop(1.5, 100), style: { couleur: 'var(--erreur)' } }),
      col('commentaire', 'Commentaire', { ...prop(2, 100), masquee: true }),
      col('couche', 'Couche', { ...fixe(70), masquee: true }),
      col('saisi_par', 'Saisi par', { ...fixe(90), masquee: true }),
      col('interimaire', 'Intérim', { format: 'coche', ...fixe(60), masquee: true }),
      col('productif', 'Productif', { format: 'coche', ...fixe(60), masquee: true }),
      col('cout', 'Coût', { ...nombre(2), ...fixe(90), recherche: false, masquee: true, total: 'somme' }),
      col('valorisation', 'Valorisation', { ...fixe(90), masquee: true }),
    ],
    segments: [{ colonne: 'service', titre: 'Service' }, { colonne: 'type_mo', titre: 'Type de MO' }, { colonne: 'sous_type', titre: 'Sous-type' }],
    tri: [{ colonne: 'date_pointage', sens: 'desc' }, { colonne: 'salarie', sens: 'asc' }],
    lignes: 'multi',
    taille_lot: 100,
  },
});
VUES_LISTE.push(
  vuePointages(1010, 'Pointages saisis', [{ colonne: 'couche', op: '=', valeur: 'SAISIE' }]),
  vuePointages(1011, 'Non-conformités', [{ colonne: 'motif', op: 'nonvide' }]),
  vuePointages(1012, 'Temps improductif', [{ colonne: 'productif', op: 'faux' }]),
);

// Repas des salariés (module Pointage, db/282, vue 1013) : mois en cours par défaut, la période se change par le filtre de la colonne de date.
VUES_LISTE.push({
  vli_id: 1013, vli_nom: 'Repas du mois', vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
  definition: {
    theme: 'repas',
    source: { mode: 'vue', vue: 'repas', colonne_id: 'id', colonne_type: 'type_element' },
    filtres: [{ colonne: 'date_repas', op: 'periode', valeur: 'mois_en_cours' }],
    colonnes: [
      col('date_repas', 'Date', { format: 'date', ...fixe(92), recherche: false }),
      col('salarie', 'Salarié', { ...prop(2, 130), style: { gras: true } }),
      col('matricule', 'Matricule', { ...fixe(80), masquee: true }),
      col('service', 'Service', { ...prop(1.2, 90) }),
      col('restaurant', 'Restaurant', { ...prop(2, 120) }),
      col('chantier', 'Chantier', { ...fixe(110) }),
      col('chantier_libelle', 'Libellé du chantier', { ...prop(2, 120), masquee: true }),
      col('commentaire', 'Commentaire', { ...prop(2, 100), masquee: true }),
      col('saisi_par', 'Saisi par', { ...fixe(90), masquee: true }),
    ],
    segments: [{ colonne: 'service', titre: 'Service' }, { colonne: 'restaurant', titre: 'Restaurant' }],
    tri: [{ colonne: 'date_repas', sens: 'desc' }, { colonne: 'salarie', sens: 'asc' }],
    lignes: 'multi',
    taille_lot: 100,
  },
});

// Factures électroniques reçues à traiter (lot 12 de la facturation électronique, db/296, vue 1014) : sans pièce (à
// rattacher ou à saisir, doublon refusé) ou pièce en brouillon (jamais validée automatiquement).
const ETATS_FLUX_RECU = [
  { valeur: 'RECU', libelle: 'Reçue', teinte: 'info' }, { valeur: 'TRAITE', libelle: 'Pièce créée', teinte: 'succes' },
  { valeur: 'ERREUR', libelle: 'En erreur', teinte: 'erreur' }, { valeur: 'ABANDONNE', libelle: 'Abandonnée', teinte: 'neutre' },
];
VUES_LISTE.push({
  vli_id: 1014, vli_nom: 'Factures reçues à traiter', vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
  definition: {
    theme: 'fe_recues',
    source: { mode: 'vue', vue: 'fe_recues', colonne_id: 'id', colonne_type: 'type_element' },
    filtres: [{ colonne: 'a_traiter', op: 'vrai' }],
    colonnes: [
      col('recue_le', 'Reçue le', { format: 'date', ...fixe(92), recherche: false }),
      col('fournisseur', 'Fournisseur', { ...prop(2.5, 140), style: { gras: true } }),
      col('fournisseur_provisoire', 'Tiers\nprov.', { format: 'coche', ...fixe(56), recherche: false, bulle: 'Fiche provisoire créée à la réception, à valider ou à fusionner' }),
      col('numero', 'N° du\nfournisseur', { ...fixe(120) }),
      col('date_facture', 'Date de\nla facture', { format: 'date', ...fixe(92), recherche: false }),
      col('total_ht', 'Total\nHT', { ...nombre(), ...fixe(100), recherche: false }),
      col('total_ttc', 'Total\nTTC', { ...nombre(), ...fixe(100), recherche: false }),
      col('etat', 'État', { format: 'pastille', ...fixe(100), options: ETATS_FLUX_RECU }),
      col('type_piece', 'Pièce', { ...fixe(110) }),
      col('numero_piece', 'N° de\nla pièce', { ...fixe(110) }),
      col('statut_piece', 'Statut', { format: 'pastille', ...fixe(100), options: PASTILLES_ETAT_DOCUMENT }),
      col('erreur', 'Erreur', { ...prop(2, 120) }),
      col('siren', 'SIREN', { ...fixe(90), masquee: true }),
      col('syntaxe', 'Format', { ...fixe(80), masquee: true }),
      col('connecteur', 'Plateforme', { ...fixe(90), masquee: true }),
    ],
    segments: [{ colonne: 'etat', titre: 'État' }, { colonne: 'type_piece', titre: 'Pièce' }],
    tri: [{ colonne: 'recue_le', sens: 'desc' }],
    lignes: 'multi',
    taille_lot: 100,
  },
});

// Suivi des flux de facturation électronique (vues 1015 à 1017, db/1.1_facture_electronique_liste_flux.sql) : tous les
// flux, émis, reçus ; numéro interne du flux et identifiant de la plateforme affichés ; une ligne ouvre la fiche du flux.
const ETATS_FLUX = [
  { valeur: 'A_ENVOYER', libelle: 'À envoyer', teinte: 'neutre' }, { valeur: 'ENVOYE', libelle: 'Envoyé', teinte: 'info' },
  { valeur: 'ACQUITTE', libelle: 'Acquitté', teinte: 'succes' }, { valeur: 'RECU', libelle: 'Reçu', teinte: 'info' },
  { valeur: 'TRAITE', libelle: 'Traité', teinte: 'succes' }, { valeur: 'ERREUR', libelle: 'En erreur', teinte: 'erreur' },
  { valeur: 'ABANDONNE', libelle: 'Abandonné', teinte: 'neutre' },
];
const SENS_FLUX_LISTE = [{ valeur: 'Out', libelle: 'Émis', teinte: 'envoye' }, { valeur: 'In', libelle: 'Reçu', teinte: 'info' }];
const ACCUSES_FLUX = [
  { valeur: 'Pending', libelle: 'En attente', teinte: 'neutre' }, { valeur: 'Ok', libelle: 'Accepté', teinte: 'succes' },
  { valeur: 'Error', libelle: 'Refusé', teinte: 'erreur' },
];
const TYPES_FLUX_LISTE = [
  { valeur: 'CustomerInvoice', libelle: 'Facture émise', teinte: 'envoye' }, { valeur: 'SupplierInvoice', libelle: 'Facture reçue', teinte: 'info' },
  { valeur: 'CustomerInvoiceLC', libelle: "Statut d'une facture émise", teinte: 'neutre' }, { valeur: 'SupplierInvoiceLC', libelle: "Statut d'une facture reçue", teinte: 'neutre' },
  { valeur: 'MultiFlowReport', libelle: 'E-reporting', teinte: 'neutre' },
];
const vueFlux = (vli_id, vli_nom, filtres) => ({
  vli_id, vli_nom, vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
  definition: {
    theme: 'fe_flux',
    source: { mode: 'vue', vue: 'fe_flux', colonne_id: 'id', colonne_type: 'type_element' },
    filtres,
    colonnes: [
      col('numero_flux', 'N° du\nflux', { ...fixe(80), style: { gras: true } }),
      col('id_plateforme', 'N° de la\nplateforme', { ...fixe(150) }),
      col('cree_le', 'Créé le', { format: 'date', ...fixe(92), recherche: false }),
      col('sens', 'Sens', { format: 'pastille', ...fixe(70), options: SENS_FLUX_LISTE }),
      col('type_flux', 'Type', { format: 'pastille', ...fixe(180), options: TYPES_FLUX_LISTE }),
      col('numero', 'N° de\nla facture', { ...fixe(120) }),
      col('tiers', 'Tiers', { ...prop(2, 140) }),
      col('etat', 'État', { format: 'pastille', ...fixe(100), options: ETATS_FLUX }),
      col('accuse', 'Accusé', { format: 'pastille', ...fixe(90), options: ACCUSES_FLUX }),
      col('type_piece', 'Pièce', { ...fixe(110) }),
      col('numero_piece', 'N° de\nla pièce', { ...fixe(110) }),
      col('erreur', 'Erreur', { ...prop(2, 120) }),
      col('syntaxe', 'Format', { ...fixe(80), masquee: true }),
      col('profil', 'Profil', { ...fixe(90), masquee: true }),
      col('regle', 'Règle', { ...fixe(80), masquee: true }),
      col('connecteur', 'Plateforme', { ...fixe(90), masquee: true }),
      col('essais', 'Essais', { ...fixe(60), recherche: false, masquee: true }),
      col('depose_le', 'Déposé le', { format: 'date', ...fixe(92), recherche: false, masquee: true }),
      col('nom', 'Fichier', { ...prop(1.5, 120), masquee: true }),
    ],
    segments: [{ colonne: 'etat', titre: 'État' }, { colonne: 'type_flux', titre: 'Type' }],
    tri: [{ colonne: 'numero_flux', sens: 'desc' }],
    lignes: 'multi',
    taille_lot: 100,
  },
});
VUES_LISTE.push(
  vueFlux(1015, 'Flux : total', []),
  vueFlux(1016, 'Flux émis', [{ colonne: 'sens', op: '=', valeur: 'Out' }]),
  vueFlux(1017, 'Flux reçus', [{ colonne: 'sens', op: '=', valeur: 'In' }]),
);

// Derniers pointages d'une ressource (lot 4 de fiches-lignes-documents) : lien des fiches salarié, intérimaire et matériel ;
// la ressource est filtrée par l'adresse (salarie_id, materiel_id), les 30 derniers jours (période modifiable dans la liste),
// couches saisie et validée affichées, date décroissante.
const derniers30Jours = { colonne: 'date_pointage', op: 'periode', valeur: 'derniers_jours', nombre: 30 };
const vueDerniers = vuePointages(1018, 'Derniers pointages', [derniers30Jours]);
for (const c of vueDerniers.definition.colonnes) if (c.code === 'couche') delete c.masquee;
VUES_LISTE.push(vueDerniers, {
  vli_id: 1019, vli_nom: 'Derniers pointages du matériel', vli_contexte: null, vli_partage: 'T', vli_proprietaire: 'admin', vli_groupe: null,
  definition: {
    theme: 'pointages_materiel',
    source: { mode: 'vue', vue: 'pointages_materiel', colonne_id: 'id', colonne_type: 'type_element' },
    filtres: [derniers30Jours],
    colonnes: [
      col('date_pointage', 'Date', { format: 'date', ...fixe(92), recherche: false }),
      col('materiel_code', 'Code', { ...fixe(90), style: { gras: true } }),
      col('materiel', 'Matériel', { ...prop(2, 130) }),
      col('salarie', 'Conducteur', { ...prop(1.5, 110) }),
      col('chantier', 'Chantier', { ...fixe(110) }),
      col('chantier_libelle', 'Libellé du chantier', { ...prop(2, 120) }),
      col('heures', 'Heures', { ...nombre(2), ...fixe(70), recherche: false, total: 'somme' }),
      col('source', 'Source', { ...fixe(80) }),
      col('commentaire', 'Commentaire', { ...prop(2, 100), masquee: true }),
      col('saisi_par', 'Saisi par', { ...fixe(90), masquee: true }),
    ],
    segments: [{ colonne: 'chantier', titre: 'Chantier' }, { colonne: 'source', titre: 'Source' }],
    tri: [{ colonne: 'date_pointage', sens: 'desc' }, { colonne: 'materiel_code', sens: 'asc' }],
    lignes: 'multi',
    taille_lot: 100,
  },
});
