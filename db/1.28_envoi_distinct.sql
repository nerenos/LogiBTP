-- =============================================================================
-- Cœur – « Validé » et « Envoyé » distincts (campagnes B1226A-M10, B1227A-Q3) : une pièce adressée à un tiers (vente, achat,
-- sous-traitance) est « Validé » à la validation, « Envoyé » quand elle part vraiment (courriel, plateforme de facturation
-- électronique, ou marquée à la main), « Accepté » quand le tiers l'accepte. Règle ENVOI_DISTINCT par famille (valeur déjà
-- paramétrée gardée) ; sans effet pour un type sans validation du tiers (pièces reçues) ou avec approbation interne.
-- Libellés seulement (un libellé personnalisé est gardé) : les codes du cycle et les pièces existantes ne changent pas.
-- =============================================================================

INSERT INTO regle_document (rdo_code, rdo_famille, rdo_valeur)
SELECT 'ENVOI_DISTINCT', f, 'true'::jsonb FROM unnest(ARRAY['V', 'A', 'T']) f
ON CONFLICT DO NOTHING;

UPDATE statut_document s SET std_libelle = 'Validé'
FROM type_document t
WHERE t.tyd_id = s.std_tyd_id AND t.tyd_famille IN ('V', 'A', 'T') AND s.std_code = 'APPROUVE' AND s.std_libelle = 'Approuvé'
  AND coalesce(f_regle_document('APPROBATION', t.tyd_id), 'false'::jsonb) <> 'true'::jsonb
  AND coalesce(f_regle_document('VALIDATION_TIERS', t.tyd_id), 'true'::jsonb) <> 'false'::jsonb;

UPDATE statut_document s SET std_libelle = 'Accepté'
FROM type_document t
WHERE t.tyd_id = s.std_tyd_id AND t.tyd_famille IN ('V', 'A', 'T') AND s.std_code = 'VALIDE' AND s.std_libelle = 'Validé'
  AND coalesce(f_regle_document('VALIDATION_TIERS', t.tyd_id), 'true'::jsonb) <> 'false'::jsonb
  AND EXISTS (SELECT 1 FROM statut_document e WHERE e.std_tyd_id = t.tyd_id AND e.std_code = 'ENVOYE');
