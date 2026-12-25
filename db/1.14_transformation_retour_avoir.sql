-- =============================================================================
-- Cœur – bon de retour fournisseur transformé en avoir fournisseur (campagne T1223d, S8-6). Les lignes suivent la
-- chaîne commande → réception → retour : l'avoir garde donc le prix de la commande, pas celui de la bibliothèque.
-- Étape AVOIR, comme facture → avoir. Aucune donnée modifiée.
-- =============================================================================

INSERT INTO transformation_autorisee (tra_source_tyd_id, tra_cible_tyd_id, tra_etape, tra_vaut_etapes)
SELECT s.tyd_id, c.tyd_id, 'AVOIR', NULL
FROM type_document s, type_document c
WHERE s.tyd_code = 'A_RETOUR' AND c.tyd_code = 'A_AVOIR'
ON CONFLICT DO NOTHING;
