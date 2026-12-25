-- =============================================================================
-- Démonstration : retire du chantier CH-2026-002 les pièces laissées par les scénarios de bout en bout (audit T1223d,
-- S16-5 : 18 commandes de sous-traitance « e2e » gonflaient le déboursé de la rentabilité). Hors manifeste, à appliquer à
-- la main aux bases de démonstration seulement, JAMAIS à une base de production (suppressions définitives).
-- Pièce visée : objet qui contient le mot « e2e » ET suivi d'un numéro de passage (« … e2e 197921 »), sur ce chantier.
-- Une pièce part avec toutes celles de sa chaîne (transformations, copies, déductions, indices, marché) ; la chaîne entière est
-- gardée si l'une de ses pièces n'est pas une pièce e2e du chantier, est exportée en comptabilité, a servi à la
-- facturation électronique ou est réglée par un règlement qui solde aussi une autre pièce. Les règlements qui ne
-- soldent que des pièces retirées et les marchés nés de leurs commandes partent avec elles. Les mouvements de stock et la rentabilité suivent par les
-- déclencheurs (pièce déverrouillée, puis supprimée). Rejouable.
-- =============================================================================

DO $$
DECLARE
    retirees INT; gardees INT; reglements INT; marches INT; n INT;
BEGIN
    CREATE TEMP TABLE a_retirer ON COMMIT DROP AS
    SELECT DISTINCT d.ent_id FROM document d
    WHERE d.ent_objet ~* '\me2e [0-9]+'
      AND (d.ent_chantier_id = (SELECT cha_id FROM chantier WHERE cha_code = 'CH-2026-002')
           OR EXISTS (SELECT 1 FROM document_chantier dc JOIN chantier c ON c.cha_id = dc.dch_cha_id
                      WHERE dc.dch_ent_id = d.ent_id AND c.cha_code = 'CH-2026-002'));
    SELECT count(*) INTO gardees FROM a_retirer;

    -- Relations entre pièces, dans les deux sens : une pièce qui reste retient toutes celles qui lui sont liées.
    CREATE TEMP TABLE relation ON COMMIT DROP AS
    WITH liens (a, b) AS (
        SELECT lie_source_ent_id, lie_cible_ent_id FROM document_lien
        UNION SELECT ded_ent_id, ded_deduit_ent_id FROM document_deduction
        UNION SELECT ent_id, ent_copie_de_id FROM document WHERE ent_copie_de_id IS NOT NULL
        UNION SELECT x.ent_id, y.ent_id FROM document x JOIN document y ON y.ent_groupe_id = x.ent_groupe_id AND y.ent_id <> x.ent_id
        UNION SELECT c.lig_ent_id, s.lig_ent_id FROM document_ligne_lien l
              JOIN document_ligne c ON c.lig_id = l.lil_cible_lig_id JOIN document_ligne s ON s.lig_id = l.lil_source_lig_id
        UNION SELECT d.ent_id, m.mar_ent_id FROM document d JOIN marche m ON m.mar_id = d.ent_marche_id WHERE m.mar_ent_id IS NOT NULL
        UNION SELECT spd_facture_id, spd_facture_client_id FROM stt_paiement_direct WHERE spd_facture_client_id IS NOT NULL)
    SELECT a, b FROM liens WHERE a <> b UNION SELECT b, a FROM liens WHERE a <> b;

    DELETE FROM a_retirer r
    WHERE EXISTS (SELECT 1 FROM comptabilite_export_piece WHERE cep_piece_id = r.ent_id)
       OR EXISTS (SELECT 1 FROM document_fe_emission WHERE dfe_ent_id = r.ent_id)
       OR EXISTS (SELECT 1 FROM stt_paiement_direct WHERE spd_facture_id = r.ent_id)
       OR EXISTS (SELECT 1 FROM document_echeance e JOIN pointage p ON p.poi_echeance_id = e.ech_id
                  WHERE e.ech_ent_id = r.ent_id AND (p.poi_reg_id IS NULL OR EXISTS (
                      SELECT 1 FROM pointage p2 JOIN document_echeance e2 ON e2.ech_id = p2.poi_echeance_id
                      WHERE p2.poi_reg_id = p.poi_reg_id AND e2.ech_ent_id NOT IN (SELECT ent_id FROM a_retirer))));
    LOOP
        DELETE FROM a_retirer r WHERE EXISTS (SELECT 1 FROM relation x WHERE x.a = r.ent_id AND x.b NOT IN (SELECT ent_id FROM a_retirer))
            OR EXISTS (SELECT 1 FROM document_echeance e JOIN pointage p ON p.poi_echeance_id = e.ech_id
                       JOIN pointage p2 ON p2.poi_reg_id = p.poi_reg_id JOIN document_echeance e2 ON e2.ech_id = p2.poi_echeance_id
                       WHERE e.ech_ent_id = r.ent_id AND e2.ech_ent_id NOT IN (SELECT ent_id FROM a_retirer));
        GET DIAGNOSTICS n = ROW_COUNT;
        EXIT WHEN n = 0;
    END LOOP;
    SELECT count(*) INTO retirees FROM a_retirer;

    DELETE FROM reglement WHERE reg_id IN (
        SELECT p.poi_reg_id FROM pointage p JOIN document_echeance e ON e.ech_id = p.poi_echeance_id
        WHERE e.ech_ent_id IN (SELECT ent_id FROM a_retirer));
    GET DIAGNOSTICS reglements = ROW_COUNT;

    -- Pièces déverrouillées d'abord : les déclencheurs du stock et du SAV retirent leurs effets.
    UPDATE document SET ent_verrouille = FALSE, ent_copie_de_id = NULL WHERE ent_id IN (SELECT ent_id FROM a_retirer);
    DELETE FROM document_ligne_lien WHERE lil_cible_lig_id IN (SELECT lig_id FROM document_ligne WHERE lig_ent_id IN (SELECT ent_id FROM a_retirer));
    DELETE FROM document_lien WHERE lie_source_ent_id IN (SELECT ent_id FROM a_retirer) OR lie_cible_ent_id IN (SELECT ent_id FROM a_retirer);
    DELETE FROM document_deduction WHERE ded_ent_id IN (SELECT ent_id FROM a_retirer);
    -- Marchés de sous-traitance nés d'une commande retirée.
    DELETE FROM marche WHERE mar_ent_id IN (SELECT ent_id FROM a_retirer);
    GET DIAGNOSTICS marches = ROW_COUNT;
    DELETE FROM relance WHERE rel_ent_id IN (SELECT ent_id FROM a_retirer);
    DELETE FROM relance_suspension WHERE rsu_ent_id IN (SELECT ent_id FROM a_retirer);
    DELETE FROM crm_note_lien WHERE nli_type_element = 'document' AND nli_id_element IN (SELECT ent_id::text FROM a_retirer);
    DELETE FROM document WHERE ent_id IN (SELECT ent_id FROM a_retirer);

    RAISE NOTICE 'Pièces e2e du chantier CH-2026-002 : % retirées, % gardées (liées à d''autres données) ; % marchés et % règlements retirés',
        retirees, gardees - retirees, marches, reglements;
END $$;
