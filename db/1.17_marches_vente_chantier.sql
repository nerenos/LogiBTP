-- =============================================================================
-- Cœur – fiche et liste des chantiers : le nombre et le montant des marchés ne comptent que les marchés de vente
-- (campagne T1225a, B2). Un marché de sous-traitance (mar_sens = 'ST', db/211) est un achat : il était compté dans les
-- marchés du chantier et dans le reste à facturer au client. Vue v_liste_chantiers de db/236 reprise, colonnes
-- inchangées (la vue v_liste_chantiers_champs, db/1.8, la lit telle quelle). Aucune donnée modifiée.
-- =============================================================================

CREATE OR REPLACE VIEW v_liste_chantiers AS
SELECT c.cha_id AS id, 'chantier'::text AS type_element, c.cha_code AS code, c.cha_libelle AS libelle,
       a.aff_code AS affaire, p.prj_code AS projet, t.per_raison_sociale AS client, c.cha_ville AS ville, c.cha_statut AS statut,
       c.cha_date_ouverture AS date_ouverture, c.cha_date_fin_prevue AS date_fin_prevue,
       (SELECT nullif(concat_ws(' ', i.ind_prenom, i.ind_nom), '')::varchar(100) FROM individu i WHERE i.ind_id = c.cha_conducteur_ind_id) AS conducteur,
       (SELECT count(*) FROM marche m WHERE m.mar_cha_id = c.cha_id AND m.mar_sens = 'V') AS nb_marches,
       (SELECT coalesce(sum(m.mar_montant_ht), 0) FROM marche m WHERE m.mar_cha_id = c.cha_id AND m.mar_sens = 'V') AS montant_marches,
       (SELECT coalesce(sum(f.facture_ht), 0) FROM v_facturation_document f WHERE f.ent_chantier_id = c.cha_id) AS facture_ht,
       f_type_chantier(c.cha_id) AS type_chantier,
       c.cha_code_analytique AS code_analytique, c.cha_debut_prevu AS debut_prevu, c.cha_debut_reel AS debut_reel, c.cha_fin_reelle AS fin_reelle,
       (SELECT nullif(concat_ws(' ', i.ind_prenom, i.ind_nom), '')::text FROM individu i WHERE i.ind_id = c.cha_charge_ind_id) AS charge_affaires,
       (SELECT nullif(concat_ws(' ', i.ind_prenom, i.ind_nom), '')::text FROM individu i WHERE i.ind_id = c.cha_chef_ind_id) AS chef_equipe
FROM chantier c
LEFT JOIN affaire a ON a.aff_id = c.cha_aff_id
LEFT JOIN projet p ON p.prj_id = c.cha_prj_id
LEFT JOIN personne t ON t.per_id = c.cha_tiers_id;
