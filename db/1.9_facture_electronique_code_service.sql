-- =============================================================================
-- Cœur – facturation électronique : drapeau « code service obligatoire » de la fiche d'un tiers (TODO § RFE, écrans de
-- paramétrage manquants ; plan facturation-electronique, écart du lot 27).
-- personne.per_fe_code_service_obligatoire : la structure publique (B2G) exige le code service (BT-10, per_fe_code_service) ;
-- à vrai, l'écart CODE_SERVICE_ABSENT de l'émission devient bloquant (sinon avertissement, comme avant). Champ de la fiche
-- personne (groupe Facturation électronique, db/131 régénéré : rejouer 131).
-- =============================================================================

ALTER TABLE personne ADD COLUMN IF NOT EXISTS per_fe_code_service_obligatoire BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN personne.per_fe_code_service_obligatoire IS 'Facture électronique B2G : code service (BT-10) exigé par la structure publique';
