-- =============================================================================
-- Module Bibliothèque – article provisoire (plan des compléments MCP, lot 2).
-- Un article créé en service (libellé, unité de stock du référentiel, sans famille ni prix) est provisoire :
-- proposé par la recherche (marqué) et utilisable dans une pièce, il attend qu'un utilisateur habilité le valide
-- (famille choisie à la validation) ou le fusionne avec un article existant (références reportées, provisoire supprimé).
-- =============================================================================

ALTER TABLE element
    ADD COLUMN IF NOT EXISTS ele_provisoire     BOOLEAN      NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS ele_provisoire_par VARCHAR(50),
    ADD COLUMN IF NOT EXISTS ele_provisoire_le  TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS ix_ele_provisoire ON element (ele_provisoire) WHERE ele_provisoire;
