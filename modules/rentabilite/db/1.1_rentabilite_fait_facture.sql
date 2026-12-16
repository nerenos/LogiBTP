-- =============================================================================
-- Module Rentabilité – pièce qui a repris un fait (affichage seulement).
-- Une réception facturée garde son coût à sa date ; ses faits sont découpés selon les factures qui l'ont reprise
-- (au prorata des quantités des liens), chaque part portant la facture ; la part encore non facturée n'en porte pas.
-- Les montants, les dates et les cumuls ne changent pas : la colonne sert au parcours des faits (niveau Facture).
-- =============================================================================

ALTER TABLE rentabilite_fait ADD COLUMN IF NOT EXISTS afa_facture_ent_id BIGINT;

COMMENT ON COLUMN rentabilite_fait.afa_facture_ent_id IS 'Pièce qui a repris ce fait (facture d''une réception) : affichage seulement, vide si non reprise';
