-- =============================================================================
-- Cœur – salariés sans rattachement à notre structure (campagne d'usage T1222a, lot 5, 23/12/2026).
--   Un salarié enregistré sans agence n'était rattaché à rien : son individu manquait dans les choix de la structure
--   (conducteur de travaux, chargé d'affaires…). La synchronisation (SalariesAnnuaire.cs) le rattache désormais à la
--   société de base ; reprise ici des salariés actifs déjà enregistrés : rattachement à leur agence, à défaut à la société
--   de base, avec la fonction (poste), le service et la date d'entrée.
--   Structure : notre société et tous ses niveaux inférieurs, dépôts compris. Un second passage n'ajoute rien. Un
--   rattachement inactif n'est pas réactivé : le nombre de salariés actifs concernés est affiché, à revoir à la main.
-- =============================================================================

DO $$
DECLARE
    v_crees INT;
    v_inactifs INT;
BEGIN
    WITH RECURSIVE structure AS (
        SELECT per_id FROM personne WHERE per_societe_base
        UNION SELECT p.per_id FROM personne p JOIN structure s ON p.per_parent_id = s.per_id
    )
    INSERT INTO rattachement (rat_ind_id, rat_per_id, rat_fonction, rat_service, rat_debut, rat_actif)
    SELECT s.sal_ind_id, c.per_id, nullif(s.sal_poste, '') || CASE WHEN s.sal_statut = 'INTERIM' THEN ' (intérim)' ELSE '' END,
           s.sal_service, s.sal_date_entree, TRUE
    FROM salarie s
    CROSS JOIN LATERAL (SELECT a.per_id FROM v_agences_societe a
                        WHERE a.per_id = s.sal_agence_per_id OR a.profondeur = 0
                        ORDER BY (a.per_id IS NOT DISTINCT FROM s.sal_agence_per_id) DESC, a.per_id LIMIT 1) c
    WHERE s.sal_actif AND s.sal_ind_id IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM rattachement r WHERE r.rat_ind_id = s.sal_ind_id AND r.rat_per_id IN (SELECT per_id FROM structure))
    ON CONFLICT (rat_ind_id, rat_per_id) DO NOTHING;
    GET DIAGNOSTICS v_crees = ROW_COUNT;

    WITH RECURSIVE structure AS (
        SELECT per_id FROM personne WHERE per_societe_base
        UNION SELECT p.per_id FROM personne p JOIN structure s ON p.per_parent_id = s.per_id
    )
    SELECT count(*) INTO v_inactifs
    FROM salarie s
    WHERE s.sal_actif
      AND EXISTS (SELECT 1 FROM rattachement r WHERE r.rat_ind_id = s.sal_ind_id AND r.rat_per_id IN (SELECT per_id FROM structure))
      AND NOT EXISTS (SELECT 1 FROM rattachement r WHERE r.rat_ind_id = s.sal_ind_id AND r.rat_actif AND r.rat_per_id IN (SELECT per_id FROM structure));

    RAISE NOTICE 'Salariés rattachés à la structure : % ; salariés actifs dont le rattachement est inactif (non réactivé) : %', v_crees, v_inactifs;
END $$;
