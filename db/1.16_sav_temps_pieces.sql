-- =============================================================================
-- Cœur – bon d'intervention SAV : temps passé, pièces prises au stock et équipement de la demande (campagne T1223d,
-- S14-1 et S14-3, Q19). Le compte rendu garde les heures et les articles sortis d'un dépôt (pièce de stock créée par le
-- serveur) ; la facture brouillon les reprend. L'équipement de l'ordre E_SAV est choisi à la demande. Aucune donnée
-- modifiée.
-- =============================================================================

ALTER TABLE intervention_sav ADD COLUMN IF NOT EXISTS isv_heures NUMERIC(8,2) CHECK (isv_heures > 0);
COMMENT ON COLUMN intervention_sav.isv_heures IS 'Temps passé saisi au bon (heures), facturé au prix de l''article « Main-d''œuvre SAV »';

CREATE TABLE IF NOT EXISTS intervention_sav_piece (
    isp_id        BIGSERIAL      PRIMARY KEY,
    isp_isv_id    BIGINT         NOT NULL REFERENCES intervention_sav (isv_id) ON DELETE CASCADE,
    isp_ordre     INT            NOT NULL,
    isp_ele_id    BIGINT         NOT NULL REFERENCES element (ele_id),
    isp_quantite  NUMERIC(18,6)  NOT NULL CHECK (isp_quantite > 0),
    isp_lieu_id   INT            NOT NULL REFERENCES chantier (cha_id),
    isp_lig_id    BIGINT         REFERENCES document_ligne (lig_id) ON DELETE SET NULL
);
COMMENT ON TABLE intervention_sav_piece IS 'Pièces d''un compte rendu SAV : article (unité de stock) pris dans un dépôt, ligne de la pièce de stock qui l''a sorti (null : sortie à faire)';
CREATE INDEX IF NOT EXISTS ix_isp_isv ON intervention_sav_piece (isp_isv_id, isp_ordre);
CREATE INDEX IF NOT EXISTS ix_isp_lig ON intervention_sav_piece (isp_lig_id) WHERE isp_lig_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS ordre_sav_equipement (
    ose_ent_id  BIGINT  PRIMARY KEY REFERENCES document (ent_id) ON DELETE CASCADE,
    ose_eqi_id  BIGINT  NOT NULL REFERENCES equipement_installe (eqi_id) ON DELETE CASCADE
);
COMMENT ON TABLE ordre_sav_equipement IS 'Équipement installé (module SAV) sur lequel porte une demande d''intervention E_SAV';
CREATE INDEX IF NOT EXISTS ix_ose_equipement ON ordre_sav_equipement (ose_eqi_id);
