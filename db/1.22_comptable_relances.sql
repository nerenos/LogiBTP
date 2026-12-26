-- =============================================================================
-- Cœur – profil COMPTABLE livré (db/1.12) : il relance les clients (campagne B1226A, M59, Q5). Droits du nœud
-- « relances » ajoutés (consulter, préparer et envoyer) sans retirer ceux que la société lui a déjà donnés ; profil
-- absent (supprimé par la société) : rien.
-- =============================================================================

INSERT INTO droit_profil (dpr_pro_id, dpr_noeud, dpr_actions)
SELECT p.pro_id, 'relances', '{"CONSULTER":"TOUT","CREER":"TOUT","MODIFIER":"TOUT"}'::jsonb
FROM profil p WHERE p.pro_code = 'COMPTABLE'
ON CONFLICT (dpr_pro_id, dpr_noeud) DO UPDATE SET dpr_actions = EXCLUDED.dpr_actions || droit_profil.dpr_actions;
