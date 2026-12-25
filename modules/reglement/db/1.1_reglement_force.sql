-- =============================================================================
-- Module Règlements 1.1 – paiement forcé (campagne T1223d, plan 3, lot 1).
-- Un règlement émis vers un tiers dont le paiement est bloqué par l'application (SpecialisationReglement.PaiementBloqueAsync)
-- n'est enregistré qu'avec le droit FORCER et un motif : motif, compte et date gardés avec le règlement.
-- =============================================================================

ALTER TABLE reglement ADD COLUMN IF NOT EXISTS reg_force_motif TEXT;
ALTER TABLE reglement ADD COLUMN IF NOT EXISTS reg_force_par   VARCHAR(50);
ALTER TABLE reglement ADD COLUMN IF NOT EXISTS reg_force_le    TIMESTAMPTZ;

COMMENT ON COLUMN reglement.reg_force_motif IS 'Motif du paiement forcé malgré un blocage du tiers ; vide : règlement ordinaire';
