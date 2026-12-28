-- =============================================================================
-- Module Document 1.5 – acompte d'une condition de paiement (campagne B1228A, M8 et M9).
-- cpa_acompte : acompte demandé à la commande, en % du HT, repris sur le devis et modifiable ; vide : le total des
-- échéances à la commande. Bases d'échéance ajoutées dans cpa_lignes : COMMANDE et RECEPTION (echeances.js ↔ Echeances.cs).
-- =============================================================================

ALTER TABLE condition_paiement ADD COLUMN IF NOT EXISTS cpa_acompte NUMERIC(6,3)
    CONSTRAINT ck_condition_paiement_acompte CHECK (cpa_acompte > 0 AND cpa_acompte <= 100);
COMMENT ON COLUMN condition_paiement.cpa_acompte IS 'Acompte demandé à la commande, en % du HT ; vide : le total des échéances à la commande';

INSERT INTO condition_paiement (cpa_code, cpa_libelle, cpa_lignes, cpa_ordre) VALUES
 ('30CDE_30J', '30 % à la commande, solde à 30 jours', '[{"pct":30,"delai":0,"base":"COMMANDE"},{"pct":70,"delai":30,"base":"NET"}]', 8),
 ('40CDE_REC', '40 % à la commande, 50 % à 30 jours, 10 % à la réception',
  '[{"pct":40,"delai":0,"base":"COMMANDE"},{"pct":50,"delai":30,"base":"NET"},{"pct":10,"delai":0,"base":"RECEPTION"}]', 9)
ON CONFLICT (cpa_code) DO NOTHING;
