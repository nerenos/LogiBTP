-- =============================================================================
-- Cœur – profil RH livré (db/1.12) : lecture et saisie des données confidentielles des fiches salariés (salaire,
-- données privées, RGPD), consultations tracées par le journal des fiches (journal_confidentiel). Campagne B1225B, B2 :
-- le RH voyait « non autorisé » sur le salaire. Ajouté au profil RH s'il existe ; les autres droits du profil, peut-être
-- modifiés par la société, sont gardés. Un second passage ne change rien.
-- =============================================================================

INSERT INTO droit_profil (dpr_pro_id, dpr_noeud, dpr_actions)
SELECT p.pro_id, 'fiches/salarie', '{"CONSULTER":"TOUT","MODIFIER":"TOUT","CREER":"TOUT","RGPD":"TOUT"}'::jsonb
FROM profil p WHERE p.pro_code = 'RH'
ON CONFLICT (dpr_pro_id, dpr_noeud) DO UPDATE SET dpr_actions = droit_profil.dpr_actions || '{"RGPD":"TOUT"}'::jsonb;
