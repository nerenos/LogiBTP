-- =============================================================================
-- Module Fiche 1.2 – crochet des champs supplémentaires pour les listes (TODO : colonnes « x_ » dans les listes des fiches).
-- Un hôte peut exposer les colonnes « x_ » des tables des fiches dans ses vues de liste : une vue qui cite une colonne
-- empêche de la retirer. Les fonctions de création et de retrait appellent donc, si l'hôte l'a définie, la fonction
-- public.fiche_champ_vue_liste(table, exclue) : après l'inscription d'un champ (exclue nulle) et avant le retrait de la
-- colonne (exclue : la colonne retirée). Sans cette fonction, rien ne change : le module ne connaît aucune vue du cœur.
-- Les droits d'exécution des deux fonctions sont conservés (CREATE OR REPLACE). Même principe que document 1.3.
-- =============================================================================

CREATE OR REPLACE FUNCTION fiche_champ_creer(p_table text, p_colonne text, p_type text, p_libelle text, p_ordre integer, p_valeurs jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_sql text;
BEGIN
    IF p_colonne IS NULL OR p_colonne !~ '^x_[a-z][a-z0-9_]{0,40}$' THEN
        RAISE EXCEPTION 'CHAMP_NOM_INVALIDE : nom de colonne invalide (%)', p_colonne USING ERRCODE = '22023';
    END IF;
    v_sql := CASE p_type
        WHEN 'texte' THEN 'text' WHEN 'nombre' THEN 'numeric' WHEN 'montant' THEN 'numeric(18,2)'
        WHEN 'date' THEN 'date' WHEN 'booleen' THEN 'boolean' WHEN 'liste' THEN 'text' END;
    IF v_sql IS NULL THEN
        RAISE EXCEPTION 'CHAMP_TYPE_INVALIDE : type de champ invalide (%)', p_type USING ERRCODE = '22023';
    END IF;
    IF p_libelle IS NULL OR btrim(p_libelle) = '' THEN
        RAISE EXCEPTION 'CHAMP_LIBELLE_OBLIGATOIRE : libellé obligatoire' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.type_fiche WHERE tyf_table = p_table AND tyf_actif)
       OR to_regclass(format('public.%I', p_table)) IS NULL THEN
        RAISE EXCEPTION 'CHAMP_TABLE_FERMEE : table non ouverte aux champs supplémentaires (%)', p_table USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = p_table AND column_name = p_colonne) THEN
        RAISE EXCEPTION 'CHAMP_EXISTE : la colonne % existe déjà dans %', p_colonne, p_table USING ERRCODE = '42701';
    END IF;
    EXECUTE format('ALTER TABLE public.%I ADD COLUMN %I %s', p_table, p_colonne, v_sql);
    INSERT INTO public.fiche_champ_supplementaire (fcs_table, fcs_colonne, fcs_type, fcs_libelle, fcs_ordre, fcs_valeurs)
    VALUES (p_table, p_colonne, p_type, btrim(p_libelle), coalesce(p_ordre, 0), CASE WHEN p_type = 'liste' THEN p_valeurs END);
    PERFORM public.fiche_champ_journaliser(p_table, p_colonne);
    IF to_regprocedure('public.fiche_champ_vue_liste(text,text)') IS NOT NULL THEN
        EXECUTE format('SELECT public.fiche_champ_vue_liste(%L, NULL)', p_table);
    END IF;
END $$;

CREATE OR REPLACE FUNCTION fiche_champ_retirer(p_table text, p_colonne text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
    IF p_colonne IS NULL OR p_colonne !~ '^x_[a-z][a-z0-9_]{0,40}$' THEN
        RAISE EXCEPTION 'CHAMP_NOM_INVALIDE : nom de colonne invalide (%)', p_colonne USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.fiche_champ_supplementaire WHERE fcs_table = p_table AND fcs_colonne = p_colonne) THEN
        RAISE EXCEPTION 'CHAMP_INCONNU : champ supplémentaire inconnu (%.%)', p_table, p_colonne USING ERRCODE = '22023';
    END IF;
    IF to_regprocedure('public.fiche_champ_vue_liste(text,text)') IS NOT NULL THEN
        EXECUTE format('SELECT public.fiche_champ_vue_liste(%L, %L)', p_table, p_colonne);
    END IF;
    EXECUTE format('ALTER TABLE public.%I DROP COLUMN IF EXISTS %I', p_table, p_colonne);
    DELETE FROM public.fiche_champ_supplementaire WHERE fcs_table = p_table AND fcs_colonne = p_colonne;
END $$;
