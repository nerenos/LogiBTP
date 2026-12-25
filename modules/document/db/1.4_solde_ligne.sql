-- =============================================================================
-- Module Document 1.4 – statut d'une pièce dont des lignes sont soldées à la main (campagne T1223d, S8-2).
-- Solder une ligne ferme aussi sa facturation (document_ligne_solde, étapes du cycle). f_document_statut comptait ces
-- soldes comme une facturation entamée : une commande close sans facture devenait « Facturation » ou « Facturée ». Les
-- statuts de facturation demandent désormais une quantité vraiment facturée ; sinon la commande est « Soldée ».
-- Reprise de 019m : seul le décompte de l'étape FACTURATION change. Aucune donnée modifiée.
-- =============================================================================

CREATE OR REPLACE FUNCTION f_document_statut(p_ent_id BIGINT) RETURNS VARCHAR LANGUAGE plpgsql AS $$
DECLARE
    d document%ROWTYPE;
    actuel VARCHAR;
    auto BOOLEAN;
    nb INT := 0;
    facturees INT := 0;
    entamees INT := 0;
    soldees INT := 0;
    commande BOOLEAN;
    candidats VARCHAR[] := '{}';
    choisi INT;
    code VARCHAR;
BEGIN
    SELECT * INTO d FROM document WHERE ent_id = p_ent_id;
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT std_code INTO actuel FROM statut_document WHERE std_id = d.ent_std_id;
    IF actuel IN ('ANNULE', 'REMPLACE', 'NON_RETENU') OR NOT d.ent_verrouille THEN RETURN actuel; END IF;

    auto := coalesce(f_regle_document('STATUTS_AUTO', d.ent_tyd_id) = 'true'::jsonb, false);
    IF auto THEN
        -- Lignes de prix vendues (hors composantes, options, variantes, pour mémoire, frais annexes) et ce qui en est
        -- repris par les documents validés non annulés, par étape (somme signée : avoirs et retours en moins), plus les
        -- quantités soldées ; facturé : étape FACTURATION ; livré (SOLDE) : étape RECEPTION. Entamée : part vraiment
        -- facturée (un solde n'est pas une facture : commande close sans rien facturer = Soldée, pas Facturation).
        WITH lignes AS (
            SELECT l.lig_id, abs(coalesce(l.lig_qte_vendue, 0)) AS qte
            FROM document_ligne l
            LEFT JOIN document_ligne p ON p.lig_id = l.lig_parent_id
            WHERE l.lig_ent_id = p_ent_id AND l.lig_tyl_id IN (2, 3) AND coalesce(l.lig_type_prix, 'V') = 'V'
              AND (p.lig_id IS NULL OR p.lig_tyl_id <> 2) AND abs(coalesce(l.lig_qte_vendue, 0)) > 0),
        repris AS (
            SELECT x.lil_source_lig_id AS lig_id, x.lil_etape AS etape, sum(x.lil_qte) AS qte, sum(x.lil_qte) AS pieces
            FROM document_ligne_lien x
            JOIN document_ligne c ON c.lig_id = x.lil_cible_lig_id
            JOIN document dc ON dc.ent_id = c.lig_ent_id
            JOIN statut_document sc ON sc.std_id = dc.ent_std_id
            WHERE x.lil_source_lig_id IN (SELECT lig_id FROM lignes) AND dc.ent_verrouille AND sc.std_code NOT IN ('ANNULE', 'REMPLACE')
            GROUP BY 1, 2
            UNION ALL
            SELECT s.lso_lig_id, s.lso_etape, sum(s.lso_qte), 0 FROM document_ligne_solde s
            WHERE s.lso_lig_id IN (SELECT lig_id FROM lignes) GROUP BY 1, 2),
        etapes AS (SELECT lig_id, etape, sum(qte) AS qte, sum(pieces) AS pieces FROM repris GROUP BY 1, 2)
        SELECT count(*),
               count(*) FILTER (WHERE coalesce((SELECT e.qte FROM etapes e WHERE e.lig_id = l.lig_id AND e.etape = 'FACTURATION'), 0) >= l.qte),
               count(*) FILTER (WHERE coalesce((SELECT e.pieces FROM etapes e WHERE e.lig_id = l.lig_id AND e.etape = 'FACTURATION'), 0) > 0),
               count(*) FILTER (WHERE coalesce((SELECT e.qte FROM etapes e WHERE e.lig_id = l.lig_id AND e.etape = 'RECEPTION'), 0) >= l.qte)
        INTO nb, facturees, entamees, soldees
        FROM lignes l;
    END IF;
    -- SOLDE : documents livrés (étape RECEPTION) ; les devis restent VALIDE hors facturation directe (P4).
    commande := EXISTS (SELECT 1 FROM transformation_autorisee WHERE tra_source_tyd_id = d.ent_tyd_id AND tra_etape = 'RECEPTION');

    IF d.ent_etat_paiement = 'T' THEN candidats := candidats || 'PAYE'::VARCHAR; END IF;
    IF d.ent_etat_paiement IS NOT NULL THEN candidats := candidats || 'PAYE_PARTIEL'::VARCHAR; END IF;
    IF auto AND nb > 0 AND entamees > 0 AND facturees = nb THEN candidats := candidats || 'FACTURE'::VARCHAR; END IF;
    IF auto AND entamees > 0 THEN candidats := candidats || 'FACTURATION'::VARCHAR; END IF;
    IF auto AND commande AND nb > 0 AND soldees = nb THEN candidats := candidats || 'SOLDE'::VARCHAR; END IF;
    IF d.ent_valide_tiers_le IS NOT NULL THEN candidats := candidats || 'VALIDE'::VARCHAR; END IF;
    IF d.ent_envoye_le IS NOT NULL THEN candidats := candidats || 'ENVOYE'::VARCHAR; END IF;
    IF d.ent_approuve_le IS NOT NULL THEN candidats := candidats || 'APPROUVE'::VARCHAR; END IF;
    candidats := candidats || 'VALIDE'::VARCHAR;  -- document verrouillé sans étape datée (données antérieures)

    FOREACH code IN ARRAY candidats LOOP
        SELECT std_id INTO choisi FROM statut_document WHERE std_tyd_id = d.ent_tyd_id AND std_code = code;
        IF FOUND THEN
            IF choisi <> d.ent_std_id THEN UPDATE document SET ent_std_id = choisi WHERE ent_id = p_ent_id; END IF;
            RETURN code;
        END IF;
    END LOOP;
    RETURN actuel;
END $$;
