-- =============================================================================
-- Cœur – facture fournisseur ou de sous-traitance contestée (campagne T1231a, M8, Q3 = a).
--   - État « en litige » porté par la pièce : date, auteur, motif (obligatoire), montant contesté (facultatif). Posé et levé
--     par PUT /api/structure/documents/{id}/litige (src/LogiBTP.Api/Btp/LitigeFactureBtp.cs), même sur une pièce validée,
--     sans rien changer d'autre ; tracé dans document_historique. Tant qu'il est posé, le paiement de la pièce est refusé.
--     Sans rapport avec le statut 207 de la facturation électronique : rien n'est envoyé à la plateforme.
--   - Liste des documents : colonnes litige_le, litige_motif, litige_montant ajoutées par la vue v_liste_documents_zones
--     (fonction de db/1.8 redéfinie ici), sans reprendre v_liste_documents.
-- Rejouable : colonnes et contrainte reposées sans erreur, vues reconstruites.
-- =============================================================================

ALTER TABLE document ADD COLUMN IF NOT EXISTS ent_litige_le TIMESTAMPTZ;
ALTER TABLE document ADD COLUMN IF NOT EXISTS ent_litige_par VARCHAR(100);
ALTER TABLE document ADD COLUMN IF NOT EXISTS ent_litige_motif VARCHAR(500);
ALTER TABLE document ADD COLUMN IF NOT EXISTS ent_litige_montant NUMERIC(15,2);

ALTER TABLE document DROP CONSTRAINT IF EXISTS document_ent_litige_check;
ALTER TABLE document ADD CONSTRAINT document_ent_litige_check CHECK (ent_litige_le IS NULL OR ent_litige_motif IS NOT NULL);

-- Reprise de db/1.8 : la vue des documents porte en plus le litige (les ordres n'en ont pas).
CREATE OR REPLACE FUNCTION document_zone_vue_liste(p_exclue text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
    v_colonnes text;
    v          record;
BEGIN
    SELECT string_agg(format('d.%I', z.zed_colonne), ', ' ORDER BY z.zed_colonne) INTO v_colonnes
      FROM public.document_zone_entete z
     WHERE z.zed_colonne IS DISTINCT FROM p_exclue AND z.zed_colonne ~ '^x_[a-z][a-z0-9_]{0,40}$';
    FOR v IN VALUES ('v_liste_documents', 'v_liste_documents_zones',
                     'd.ent_litige_le::date AS litige_le, d.ent_litige_motif AS litige_motif, d.ent_litige_montant AS litige_montant'),
                    ('v_liste_ordres', 'v_liste_ordres_zones', NULL) LOOP
        CONTINUE WHEN to_regclass('public.' || v.column1) IS NULL;
        EXECUTE format('DROP VIEW IF EXISTS public.%I', v.column2);
        IF concat_ws(', ', v.column3, v_colonnes) = '' THEN
            EXECUTE format('CREATE VIEW public.%I AS SELECT v.* FROM public.%I v', v.column2, v.column1);
        ELSE
            EXECUTE format('CREATE VIEW public.%I AS SELECT v.*, %s FROM public.%I v JOIN public.document d ON d.ent_id = v.id',
                           v.column2, concat_ws(', ', v.column3, v_colonnes), v.column1);
        END IF;
    END LOOP;
END $$;

SELECT document_zone_vue_liste(NULL);
