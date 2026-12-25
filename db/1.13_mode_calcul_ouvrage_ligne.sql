-- =============================================================================
-- Cœur – mode de calcul propre à un ouvrage d'un document (campagne T1223d, S7-2) : D (déboursé × coefficients de
-- l'ouvrage) ou V (somme des PV des composantes), repris de la composition de la bibliothèque à l'insertion. NULL :
-- mode du document (ent_mode_calcul_ouvrage), comme avant : les lignes existantes ne changent pas de prix. Un document en
-- bordereau (B) et un ouvrage à PV fixe suivent toujours le mode du document (MoteurDevisBtp, règle répliquée JS / C#).
-- =============================================================================

ALTER TABLE document_ligne ADD COLUMN IF NOT EXISTS lig_mode_calcul_ouvrage CHAR(1)
    CONSTRAINT ck_lig_mode_calcul_ouvrage CHECK (lig_mode_calcul_ouvrage IN ('D', 'V'));
COMMENT ON COLUMN document_ligne.lig_mode_calcul_ouvrage IS 'Mode de calcul de l''ouvrage : D déboursé, V somme des PV ; vide : mode du document';
