-- =============================================================================
-- Cœur – type comptable des écritures nées des encaissements (B1227A, M3 et M7 ; ComptabiliteEncaissements.cs) : journal des
-- opérations diverses, comptes hérités de la vente (avances et acomptes reçus 419100).
-- =============================================================================

INSERT INTO type_comptable (tco_code, tco_libelle, tco_parent, tco_sens, tco_journal, tco_journal_libelle, tco_ordre) VALUES
 ('ENCAISSEMENT', 'Acomptes encaissés et TVA à l''encaissement', 'VENTE', 'VENTE', 'OD', 'Opérations diverses', 15)
ON CONFLICT (tco_code) DO NOTHING;
