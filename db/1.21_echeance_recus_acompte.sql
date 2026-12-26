-- =============================================================================
-- Cœur – échéance des reçus d'acompte (campagne B1226A, M50) : un reçu validé n'avait pas d'échéancier (pièce non
-- comptable), le virement du client ne se pointait pas et la Rentabilité affichait « Acompte payé 0,00 ». Règle
-- ECHEANCIER du module Document posée ici pour les nouveaux reçus ; reçus déjà validés : une échéance du net à payer,
-- à la date du reçu (pointage des règlements déjà saisis à faire depuis la page Règlements).
-- =============================================================================

-- Nouveaux reçus : échéancier calculé à la validation (une valeur déjà paramétrée est gardée).
INSERT INTO regle_document (rdo_code, rdo_tyd_id, rdo_valeur)
SELECT 'ECHEANCIER', t.tyd_id, 'true'::jsonb FROM type_document t WHERE t.tyd_code = 'V_RECU_ACOMPTE'
ON CONFLICT DO NOTHING;

-- Reçus déjà validés.
INSERT INTO document_echeance (ech_ent_id, ech_rang, ech_date, ech_montant, ech_mode, ech_nature, ech_manuel)
SELECT d.ent_id, 1, d.ent_date, d.ent_net_a_payer, d.ent_mode_reglement, 'NORMALE', FALSE
FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id AND t.tyd_code = 'V_RECU_ACOMPTE'
JOIN statut_document s ON s.std_id = d.ent_std_id
WHERE d.ent_verrouille AND s.std_code <> 'ANNULE' AND coalesce(d.ent_net_a_payer, 0) <> 0
  AND NOT EXISTS (SELECT 1 FROM document_echeance e WHERE e.ech_ent_id = d.ent_id);
