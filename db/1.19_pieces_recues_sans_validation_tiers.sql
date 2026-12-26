-- =============================================================================
-- Cœur – statuts après validation (campagne B1225B, M2). Cycle P17 : sans approbation, valider pose la date d'envoi ;
-- la règle VALIDATION_TIERS (vraie par défaut) fait alors attendre « Envoyé » une validation du tiers. C'est le sens
-- d'un devis, d'une commande ou d'une situation envoyés au client ou au fournisseur, pas d'une pièce que l'on reçoit :
-- réception, retour et facture d'un fournisseur ou d'un sous-traitant, retour d'un client restaient « Envoyé » sans
-- que rien soit parti. Règle VALIDATION_TIERS à faux pour ces types (valeur déjà paramétrée gardée) ; pièces déjà
-- « envoyées » : validées du tiers à la date de l'envoi, statut recalculé (comme db/307 pour le stock).
-- =============================================================================

INSERT INTO regle_document (rdo_code, rdo_tyd_id, rdo_valeur)
SELECT 'VALIDATION_TIERS', t.tyd_id, 'false'::jsonb
FROM type_document t
WHERE t.tyd_code IN ('A_RECEPTION', 'A_RETOUR', 'A_FACTURE', 'A_FACTURE_AVT', 'A_AVOIR', 'T_FACTURE_AVT', 'T_AVOIR', 'V_RETOUR')
ON CONFLICT DO NOTHING;

WITH envoyees AS (
    UPDATE document d SET ent_valide_tiers_le = d.ent_envoye_le
    FROM type_document t
    JOIN regle_document r ON r.rdo_code = 'VALIDATION_TIERS' AND r.rdo_tyd_id = t.tyd_id AND r.rdo_valeur = 'false'::jsonb
    WHERE t.tyd_id = d.ent_tyd_id
      AND t.tyd_code IN ('A_RECEPTION', 'A_RETOUR', 'A_FACTURE', 'A_FACTURE_AVT', 'A_AVOIR', 'T_FACTURE_AVT', 'T_AVOIR', 'V_RETOUR')
      AND d.ent_envoye_le IS NOT NULL AND d.ent_valide_tiers_le IS NULL
    RETURNING d.ent_id)
SELECT count(f_document_statut(ent_id)) FROM envoyees;
