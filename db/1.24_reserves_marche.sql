-- =============================================================================
-- Cœur – réserves de réception saisies au bureau (campagne B1226B, M55 et M56) : une réserve appartient à une réception de
-- pose signée sur le terrain (db/290), ou directement à un marché. Libellé, délai, responsable, levée ; tâche du CRM
-- créée par le serveur (ReservesMarcheBtp.cs), close à la levée. États : ETAT_RESERVE ↔ EtatsReserve.
-- =============================================================================

ALTER TABLE reception_reserve ALTER COLUMN rre_rec_id DROP NOT NULL;
ALTER TABLE reception_reserve ALTER COLUMN rre_ent_id DROP NOT NULL;
ALTER TABLE reception_reserve
    ADD COLUMN IF NOT EXISTS rre_mar_id             INTEGER REFERENCES marche (mar_id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS rre_echeance           DATE,
    ADD COLUMN IF NOT EXISTS rre_responsable_ind_id BIGINT  REFERENCES individu (ind_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS rre_note_id            BIGINT,
    ADD COLUMN IF NOT EXISTS rre_cree_par           VARCHAR(50),
    ADD COLUMN IF NOT EXISTS rre_cree_le            TIMESTAMPTZ NOT NULL DEFAULT now();

ALTER TABLE reception_reserve DROP CONSTRAINT IF EXISTS ck_rre_origine;
ALTER TABLE reception_reserve ADD CONSTRAINT ck_rre_origine CHECK (rre_mar_id IS NOT NULL OR (rre_rec_id IS NOT NULL AND rre_ent_id IS NOT NULL));
CREATE INDEX IF NOT EXISTS ix_rre_marche ON reception_reserve (rre_mar_id, rre_etat) WHERE rre_mar_id IS NOT NULL;

COMMENT ON TABLE reception_reserve IS 'Réserve suivie jusqu''à sa levée : d''une réception de pose (terrain, TS14) ou d''un marché (bureau, B1226B-M56)';
COMMENT ON COLUMN reception_reserve.rre_mar_id IS 'Marché de la réserve saisie au bureau ; vide pour une réserve du terrain';
COMMENT ON COLUMN reception_reserve.rre_echeance IS 'Délai de levée';
COMMENT ON COLUMN reception_reserve.rre_responsable_ind_id IS 'Personne chargée de la levée';
COMMENT ON COLUMN reception_reserve.rre_note_id IS 'Tâche du CRM créée pour la levée (module facultatif : sans clé étrangère)';
