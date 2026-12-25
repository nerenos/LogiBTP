-- =============================================================================
-- Cœur – types d'ordre servis par chaque nature de ligne (campagne T1223d, S11-1, Q8 a). La transformation d'un ordre
-- d'exécution précoche les lignes dont la nature mène au type d'ordre visé (Paramètres › Exécution). Une nature qui mène
-- à la fois à la demande d'approvisionnement et à la demande d'achat suit l'article : géré en stock → approvisionnement,
-- sinon → achat. Valeurs de départ sur les natures livrées, modifiables. Aucune donnée modifiée.
-- =============================================================================

CREATE TABLE IF NOT EXISTS nature_type_ordre (
    nto_nat_id    INT           NOT NULL REFERENCES nature_element (nat_id) ON DELETE CASCADE,
    nto_tyd_code  VARCHAR(20)   NOT NULL,
    PRIMARY KEY (nto_nat_id, nto_tyd_code)
);
COMMENT ON TABLE nature_type_ordre IS 'Types d''ordre (famille E) où vont les lignes d''une nature : lignes précochées à la transformation d''un ordre';

INSERT INTO nature_type_ordre (nto_nat_id, nto_tyd_code)
SELECT n.nat_id, x.type_ordre
FROM (VALUES ('FABAT', 'E_OF'), ('MO_ATELIER', 'E_OF'), ('MAT', 'E_DAP'), ('MAT', 'E_DAC'), ('ISO', 'E_DAP'), ('ISO', 'E_DAC'), ('LOC', 'E_DAC'),
             ('ST', 'E_OST'), ('MO', 'E_PO'), ('MO_POSE', 'E_PO'), ('MO_ETUDES', 'E_BE')) AS x(nature, type_ordre)
JOIN nature_element n ON n.nat_code = x.nature
ON CONFLICT DO NOTHING;
