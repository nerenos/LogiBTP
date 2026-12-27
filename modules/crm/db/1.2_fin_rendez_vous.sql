-- =============================================================================
-- Module CRM 1.2 – heure de fin d'une note (rendez-vous, réunion) : l'échéance en est le début (campagne B1227A, M10),
-- et index de l'agenda. Les notes existantes n'ont pas de fin.
-- =============================================================================

ALTER TABLE crm_note ADD COLUMN IF NOT EXISTS not_fin TIMESTAMPTZ;
ALTER TABLE crm_note DROP CONSTRAINT IF EXISTS ck_crm_note_fin;
ALTER TABLE crm_note ADD CONSTRAINT ck_crm_note_fin CHECK (not_fin IS NULL OR (not_echeance IS NOT NULL AND not_fin > not_echeance));
CREATE INDEX IF NOT EXISTS ix_not_echeance ON crm_note (not_echeance) WHERE not_echeance IS NOT NULL AND not_archivee_le IS NULL;
COMMENT ON COLUMN crm_note.not_fin IS 'Fin du rendez-vous (nul : simple échéance) ; not_echeance en est le début';
