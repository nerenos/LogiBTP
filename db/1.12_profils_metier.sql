-- =============================================================================
-- Cœur – profils métier livrés par défaut (campagne d'usage T1223d, plan 1, lot 1, 24/12/2026).
--   COMPTABLE, RH et CONDUCTEUR : une base que les utilisateurs modifient ensuite (Paramètres > Profils et droits),
--   ni système ni totaux, donc supprimables. Chacun reprend les droits et les limites de validation du profil SAISIE tels
--   qu'ils sont au moment du passage, puis reçoit les siens :
--   - COMPTABLE : comptabilité, facturation électronique, rentabilité (consultation) ; valide les pièces d'acompte et les
--     factures et avoirs d'achat et de sous-traitance ;
--   - RH : pointages de tous les salariés (saisie et validation), liste des repas ;
--   - CONDUCTEUR : équipes (nœud « equipes »), rentabilité de ses chantiers (consultation) ; valide les ordres d'exécution,
--     de fabrication, de pose et de sous-traitance, et les demandes d'achat et d'approvisionnement.
--   Un profil de même code déjà créé par la société n'est pas touché ; un second passage ne change rien.
-- =============================================================================

DO $$
DECLARE
    v_profil RECORD;
    v_id     UUID;
BEGIN
    FOR v_profil IN
        SELECT * FROM (VALUES
            ('COMPTABLE', 'Comptable', 'Saisie, plus la comptabilité, la facturation électronique et la validation des acomptes et des factures d''achat',
             '{"comptabilite": {"CONSULTER":"TOUT","MODIFIER":"TOUT","CREER":"TOUT"},
               "facture_electronique": {"CONSULTER":"TOUT","MODIFIER":"TOUT"},
               "rentabilite": {"CONSULTER":"TOUT"}}'::jsonb,
             ARRAY['V_DEMANDE_ACOMPTE', 'V_FACTURE_ACOMPTE', 'V_RECU_ACOMPTE', 'A_FACTURE', 'A_FACTURE_AVT', 'A_AVOIR', 'T_FACTURE_AVT', 'T_AVOIR']),
            ('RH', 'Ressources humaines', 'Saisie, plus les pointages, les congés et la paie de tous les salariés',
             '{"pointage": {"CONSULTER":"TOUT","MODIFIER":"TOUT","VALIDER":"TOUT","CREER":"TOUT","SUPPRIMER":"TOUT"},
               "pointage/repas": {"CONSULTER":"TOUT"}}'::jsonb,
             ARRAY[]::TEXT[]),
            ('CONDUCTEUR', 'Conducteur de travaux', 'Saisie, plus les équipes, la validation des ordres d''exécution et la rentabilité de ses chantiers',
             '{"equipes": {"CONSULTER":"TOUT","MODIFIER":"TOUT","CREER":"TOUT"},
               "rentabilite": {"CONSULTER":"SOI"}}'::jsonb,
             ARRAY['E_OE', 'E_OF', 'E_PO', 'E_OST', 'E_DAP', 'E_DAC'])) x(code, libelle, description, noeuds, valides)
    LOOP
        v_id := NULL;
        INSERT INTO profil (pro_code, pro_libelle, pro_description) VALUES (v_profil.code, v_profil.libelle, v_profil.description)
        ON CONFLICT (pro_code) DO NOTHING RETURNING pro_id INTO v_id;
        CONTINUE WHEN v_id IS NULL;

        INSERT INTO droit_profil (dpr_pro_id, dpr_noeud, dpr_actions)
        SELECT v_id, d.dpr_noeud, d.dpr_actions FROM droit_profil d JOIN profil p ON p.pro_id = d.dpr_pro_id WHERE p.pro_code = 'SAISIE';
        INSERT INTO limite_validation (lva_pro_id, lva_noeud, lva_piece, lva_cumul, lva_jours)
        SELECT v_id, l.lva_noeud, l.lva_piece, l.lva_cumul, l.lva_jours FROM limite_validation l JOIN profil p ON p.pro_id = l.lva_pro_id WHERE p.pro_code = 'SAISIE';

        INSERT INTO droit_profil (dpr_pro_id, dpr_noeud, dpr_actions)
        SELECT v_id, n.key, n.value FROM jsonb_each(v_profil.noeuds) n
        ON CONFLICT (dpr_pro_id, dpr_noeud) DO UPDATE SET dpr_actions = EXCLUDED.dpr_actions;

        INSERT INTO droit_profil (dpr_pro_id, dpr_noeud, dpr_actions)
        SELECT v_id, 'documents/' || t.tyd_famille || '/' || t.tyd_code, '{"CONSULTER":"TOUT","MODIFIER":"TOUT","CREER":"TOUT","VALIDER":"TOUT"}'::jsonb
        FROM type_document t WHERE t.tyd_code = ANY(v_profil.valides)
        ON CONFLICT (dpr_pro_id, dpr_noeud) DO UPDATE SET dpr_actions = droit_profil.dpr_actions || EXCLUDED.dpr_actions;
    END LOOP;
END $$;
