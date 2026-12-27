-- =============================================================================
-- Cœur – Acompte prévu sur un devis ou une commande client (campagne B1226B, Q5) : % du total HT (P) ou montant HT (M),
-- repris du devis vers la commande et proposé à la demande d'acompte du marché. Vide : pas d'acompte prévu.
-- =============================================================================

ALTER TABLE document ADD COLUMN IF NOT EXISTS ent_acompte_saisie VARCHAR(1);
ALTER TABLE document ADD COLUMN IF NOT EXISTS ent_acompte_valeur NUMERIC(18,6);
ALTER TABLE document DROP CONSTRAINT IF EXISTS ck_document_acompte_prevu;
ALTER TABLE document ADD CONSTRAINT ck_document_acompte_prevu CHECK (
    (ent_acompte_saisie IS NULL AND ent_acompte_valeur IS NULL)
    OR (ent_acompte_saisie IN ('P', 'M') AND ent_acompte_valeur > 0 AND (ent_acompte_saisie = 'M' OR ent_acompte_valeur <= 100))) NOT VALID;
ALTER TABLE document VALIDATE CONSTRAINT ck_document_acompte_prevu;
COMMENT ON COLUMN document.ent_acompte_saisie IS 'Acompte prévu (devis, commande client) : P, % du total HT ; M, montant HT ; vide : aucun';
COMMENT ON COLUMN document.ent_acompte_valeur IS 'Acompte prévu : pourcentage ou montant HT, selon ent_acompte_saisie';
