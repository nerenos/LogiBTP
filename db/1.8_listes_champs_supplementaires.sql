-- requiert: fiche 1.2, document 1.3
-- =============================================================================
-- Cœur – colonnes « x_ » dans les listes des fiches et des ordres (TODO : versionnement du schéma, zones d'entête).
--
-- Fiches : les champs supplémentaires (module Fiche 1.1, registre fiche_champ_supplementaire) sont exposés aux sources de
-- liste des fiches par une vue « …_champs » : la vue de liste d'origine (colonnes inchangées) suivie d'une colonne par
-- champ du registre de la table, lue par sous-requête sur la clé (la vue reste modifiable quand la vue d'origine l'est :
-- salariés, matériels ; les colonnes « x_ » y sont en lecture seule). Sans champ, la vue est la vue d'origine seule.
-- Vues reconstruites par fiche_champ_vue_liste(table, exclue), appelée par les fonctions de création et de retrait des
-- champs (module Fiche 1.2) : après une création (exclue nulle), avant un retrait (exclue : la colonne retirée).
--
-- Ordres : v_liste_ordres_zones = v_liste_ordres suivie d'une colonne par zone d'entête des documents (module Document 1.2),
-- jointe à document, reconstruite avec v_liste_documents_zones par document_zone_vue_liste (db/1.4, reprise ici).
--
-- Les sources de liste (db/121, généré depuis client/src/app/vues-liste.js) pointent sur ces vues : rejouer 121 ensuite.
-- Fonctions SECURITY DEFINER (l'API n'est pas propriétaire du schéma), les droits de lecture viennent des privilèges par
-- défaut du propriétaire.
-- À RAPPELER après toute reprise d'une vue d'origine qui ajoute des colonnes : SELECT fiche_champ_vue_liste(NULL, NULL);
-- (ou SELECT document_zone_vue_liste(NULL); pour v_liste_documents et v_liste_ordres).
-- =============================================================================

-- Vues de liste des fiches : vue d'origine, vue exposée, table de la fiche et sa clé (= colonne id de la vue d'origine).
CREATE OR REPLACE FUNCTION fiche_champ_vues_liste()
RETURNS TABLE (vue text, vue_champs text, table_fiche text, cle text) LANGUAGE sql IMMUTABLE AS $$
    VALUES ('v_liste_salaries',   'v_liste_salaries_champs',   'salarie',  'sal_id'),
           ('v_liste_materiels',  'v_liste_materiels_champs',  'materiel', 'mat_id'),
           ('v_liste_elements',   'v_liste_elements_champs',   'element',  'ele_id'),
           ('v_liste_personnes',  'v_liste_personnes_champs',  'personne', 'per_id'),
           ('v_liste_individus',  'v_liste_individus_champs',  'individu', 'ind_id'),
           ('v_liste_projets',    'v_liste_projets_champs',    'projet',   'prj_id'),
           ('v_liste_affaires',   'v_liste_affaires_champs',   'affaire',  'aff_id'),
           ('v_liste_chantiers',  'v_liste_chantiers_champs',  'chantier', 'cha_id'),
           ('v_liste_depots',     'v_liste_depots_champs',     'chantier', 'cha_id'),
           ('v_liste_marches',    'v_liste_marches_champs',    'marche',   'mar_id'),
           ('v_liste_marches_st', 'v_liste_marches_st_champs', 'marche',   'mar_id')
$$;

-- Reconstruit les vues « …_champs » de la table (toutes si p_table est nulle), sans la colonne p_exclue.
CREATE OR REPLACE FUNCTION fiche_champ_vue_liste(p_table text, p_exclue text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v        record;
    v_select text;
BEGIN
    FOR v IN SELECT * FROM public.fiche_champ_vues_liste() WHERE p_table IS NULL OR table_fiche = p_table LOOP
        CONTINUE WHEN to_regclass('public.' || v.vue) IS NULL;
        SELECT string_agg(format('(SELECT t.%1$I FROM public.%2$I t WHERE t.%3$I = v.id) AS %1$I', c.fcs_colonne, v.table_fiche, v.cle),
                          ', ' ORDER BY c.fcs_ordre, c.fcs_colonne) INTO v_select
          FROM public.fiche_champ_supplementaire c
         WHERE c.fcs_table = v.table_fiche AND c.fcs_colonne IS DISTINCT FROM p_exclue
           AND c.fcs_colonne ~ '^x_[a-z][a-z0-9_]{0,40}$'
           AND EXISTS (SELECT 1 FROM information_schema.columns k
                        WHERE k.table_schema = 'public' AND k.table_name = v.table_fiche AND k.column_name = c.fcs_colonne);
        EXECUTE format('DROP VIEW IF EXISTS public.%I', v.vue_champs);
        EXECUTE format('CREATE VIEW public.%I AS SELECT v.*%s FROM public.%I v', v.vue_champs,
                       CASE WHEN v_select IS NULL THEN '' ELSE ', ' || v_select END, v.vue);
    END LOOP;
END $$;

-- Documents (db/1.4) et ordres : une colonne par zone d'entête, jointe à document.
CREATE OR REPLACE FUNCTION document_zone_vue_liste(p_exclue text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_colonnes text;
    v          record;
BEGIN
    SELECT string_agg(format('d.%I', z.zed_colonne), ', ' ORDER BY z.zed_colonne) INTO v_colonnes
      FROM public.document_zone_entete z
     WHERE z.zed_colonne IS DISTINCT FROM p_exclue AND z.zed_colonne ~ '^x_[a-z][a-z0-9_]{0,40}$';
    FOR v IN VALUES ('v_liste_documents', 'v_liste_documents_zones'), ('v_liste_ordres', 'v_liste_ordres_zones') LOOP
        CONTINUE WHEN to_regclass('public.' || v.column1) IS NULL;
        EXECUTE format('DROP VIEW IF EXISTS public.%I', v.column2);
        IF v_colonnes IS NULL THEN
            EXECUTE format('CREATE VIEW public.%I AS SELECT v.* FROM public.%I v', v.column2, v.column1);
        ELSE
            EXECUTE format('CREATE VIEW public.%I AS SELECT v.*, %s FROM public.%I v JOIN public.document d ON d.ent_id = v.id',
                           v.column2, v_colonnes, v.column1);
        END IF;
    END LOOP;
END $$;

REVOKE ALL ON FUNCTION fiche_champ_vue_liste(text, text) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'logibtp_app') THEN
        GRANT EXECUTE ON FUNCTION fiche_champ_vue_liste(text, text) TO logibtp_app;
    END IF;
END $$;

SELECT fiche_champ_vue_liste(NULL, NULL);
SELECT document_zone_vue_liste(NULL);
