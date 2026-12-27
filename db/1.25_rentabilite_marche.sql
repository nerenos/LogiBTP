-- =============================================================================
-- Cœur – Rentabilité d'un marché sans commande (campagne B1227A, Q1) : son montant compte dans le reste à facturer. Le
-- chantier est donc recalculé quand un marché de vente est créé, supprimé, changé de chantier, de montant ou de commande.
-- =============================================================================

CREATE OR REPLACE FUNCTION trg_rentabilite_marche() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
    PERFORM f_rentabilite_signaler(ARRAY[CASE WHEN TG_OP <> 'INSERT' THEN OLD.mar_cha_id END, CASE WHEN TG_OP <> 'DELETE' THEN NEW.mar_cha_id END],
        'Marché modifié');
    RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS rentabilite_marche ON marche;
DROP TRIGGER IF EXISTS rentabilite_marche_maj ON marche;
CREATE TRIGGER rentabilite_marche AFTER INSERT OR DELETE ON marche
    FOR EACH ROW EXECUTE FUNCTION trg_rentabilite_marche();
CREATE TRIGGER rentabilite_marche_maj AFTER UPDATE ON marche
    FOR EACH ROW WHEN ((OLD.mar_cha_id, OLD.mar_montant_ht, OLD.mar_ent_id, OLD.mar_sens, OLD.mar_date)
        IS DISTINCT FROM (NEW.mar_cha_id, NEW.mar_montant_ht, NEW.mar_ent_id, NEW.mar_sens, NEW.mar_date))
    EXECUTE FUNCTION trg_rentabilite_marche();
