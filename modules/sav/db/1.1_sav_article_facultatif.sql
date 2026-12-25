-- =============================================================================
-- Module SAV 1.1 – équipement sans article de la bibliothèque (campagne T1223d, S14-2, Q19). Un matériel posé par un
-- tiers ou absent de la bibliothèque se désigne par un texte libre : article ou désignation, l'un des deux obligatoire.
-- Un numéro de série sans article n'est installé qu'une fois. Aucune donnée modifiée.
-- =============================================================================

ALTER TABLE equipement_installe ALTER COLUMN eqi_ele_id DROP NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_eqi_article_libelle') THEN
        ALTER TABLE equipement_installe ADD CONSTRAINT ck_eqi_article_libelle CHECK (eqi_ele_id IS NOT NULL OR btrim(coalesce(eqi_libelle, '')) <> '');
    END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS ux_eqi_numero_sans_article ON equipement_installe (upper(eqi_numero)) WHERE eqi_etat = 'INSTALLE' AND eqi_ele_id IS NULL;
