-- =============================================================================
-- Module Pointage 1.1 – jours travaillés d'un congé figés à sa validation (campagne B1228A, M10) : une fermeture
-- d'entreprise ou un changement de calendrier ne change plus le nombre de jours d'un congé validé, ni l'export de paie.
-- Les congés validés avant ce script (colonne vide) restent comptés d'après le calendrier jusqu'à leur modification.
-- =============================================================================

ALTER TABLE poi_conge ADD COLUMN IF NOT EXISTS pco_jours DATE[];
COMMENT ON COLUMN poi_conge.pco_jours IS 'Jours travaillés de la période à la validation (vide : comptés d''après le calendrier, demande en attente)';

-- Note du CRM qui prévient le service administratif de la demande : fermée quand la demande est traitée (B1227B, M5).
ALTER TABLE poi_conge ADD COLUMN IF NOT EXISTS pco_not_id BIGINT;
COMMENT ON COLUMN poi_conge.pco_not_id IS 'Tâche « Congé demandé » tenue par l''application (module CRM), fermée au traitement de la demande';
