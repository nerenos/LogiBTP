-- =============================================================================
-- Cœur – droit « montants de vente » (campagne B1228A, E-M3) : nœud « montants_vente » (Consulter). Sans lui, prix de
--   vente, coefficients et totaux des ventes sont masqués par le serveur (src/LogiBTP.Api/Btp/MontantsVente.cs).
--   - Accordé à tous les profils existants (les profils totaux l'ont déjà) : rien ne change pour les comptes actuels.
--   - Profil MAGASINIER livré par défaut : droits et limites du profil SAISIE, sans ce nœud. Le profil est à donner aux
--     comptes du magasin ; le rôle de magasinier (service de nature LOGISTIQUE) ne change pas.
--   Un profil MAGASINIER déjà créé par la société est gardé, sans le nœud ; un second passage ne change rien.
-- =============================================================================

INSERT INTO droit_profil (dpr_pro_id, dpr_noeud, dpr_actions)
SELECT pro_id, 'montants_vente', '{"CONSULTER":"TOUT"}'::jsonb FROM profil WHERE NOT pro_total AND pro_code <> 'MAGASINIER'
ON CONFLICT (dpr_pro_id, dpr_noeud) DO NOTHING;

WITH cree AS (
    INSERT INTO profil (pro_code, pro_libelle, pro_description)
    VALUES ('MAGASINIER', 'Magasinier', 'Saisie, sans les montants de vente (prix de vente, coefficients, totaux des ventes)')
    ON CONFLICT (pro_code) DO NOTHING RETURNING pro_id),
droits AS (
    INSERT INTO droit_profil (dpr_pro_id, dpr_noeud, dpr_actions)
    SELECT c.pro_id, d.dpr_noeud, d.dpr_actions FROM cree c CROSS JOIN droit_profil d JOIN profil p ON p.pro_id = d.dpr_pro_id
    WHERE p.pro_code = 'SAISIE' AND d.dpr_noeud NOT IN ('montants_vente', 'relances')
    RETURNING dpr_pro_id)
INSERT INTO limite_validation (lva_pro_id, lva_noeud, lva_piece, lva_cumul, lva_jours)
SELECT c.pro_id, l.lva_noeud, l.lva_piece, l.lva_cumul, l.lva_jours FROM cree c CROSS JOIN limite_validation l JOIN profil p ON p.pro_id = l.lva_pro_id
WHERE p.pro_code = 'SAISIE';
