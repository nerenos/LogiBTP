-- =============================================================================
-- Module Comptabilité – écritures nées des encaissements (B1227A, M3 et M7) : acompte encaissé (avance reçue et sa TVA) et
-- TVA due à l'encaissement (opérations diverses ; la banque reste tenue par le logiciel comptable).
-- Une écriture = un règlement sur une pièce : genre ENCAISSEMENT, cep_piece_id = pièce réglée, cep_detail = règlement.
-- Reprise à partir d'une date : les encaissements antérieurs, déjà passés par le comptable, ne sont pas proposés.
-- =============================================================================

ALTER TABLE comptabilite_export_piece
    ADD COLUMN IF NOT EXISTS cep_genre  VARCHAR(20) NOT NULL DEFAULT 'PIECE',
    ADD COLUMN IF NOT EXISTS cep_detail BIGINT      NOT NULL DEFAULT 0;

ALTER TABLE comptabilite_export_piece DROP CONSTRAINT IF EXISTS comptabilite_export_piece_pkey;
ALTER TABLE comptabilite_export_piece ADD CONSTRAINT comptabilite_export_piece_pkey PRIMARY KEY (cep_cex_id, cep_genre, cep_piece_id, cep_detail);

COMMENT ON COLUMN comptabilite_export_piece.cep_genre IS 'PIECE : document ; ENCAISSEMENT : règlement (cep_detail) sur une pièce (cep_piece_id)';

INSERT INTO parametre_comptabilite (pcp_cle, pcp_valeur) VALUES ('encaissements_depuis', to_jsonb(CURRENT_DATE::text))
ON CONFLICT (pcp_cle) DO NOTHING;
