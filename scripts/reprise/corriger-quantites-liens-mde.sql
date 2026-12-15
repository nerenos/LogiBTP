-- Correction ponctuelle d'une base reprise de MDE (hors manifeste, à lancer une fois, avec l'accord de l'utilisateur) :
-- la quantité des liens de lignes venait de TRACABILITE.QUANTITE, où MDE garde une conversion d'unité parfois fausse
-- (5 190 000 pour 5,19 t). Même règle que la reprise corrigée (UnitesLignesBtp.QuantiteLien) : quantité de la ligne
-- cible, jamais au-delà de la ligne d'origine. Seuls les liens entre lignes de même unité sont corrigés ici ; ceux
-- d'unités différentes (conversion de l'article) sont listés à la fin pour vérification.
-- Usage : psql -v ON_ERROR_STOP=1 -f scripts/reprise/corriger-quantites-liens-mde.sql   (dans une transaction ; COMMIT final)
BEGIN;

CREATE TEMP TABLE liens_mde_a_corriger ON COMMIT DROP AS
SELECT k.lil_id, k.lil_qte AS ancienne,
       CASE WHEN coalesce(s.lig_qte_totale, s.lig_qte, 0) <> 0
                 AND abs(coalesce(c.lig_qte_totale, c.lig_qte, 0)) > abs(coalesce(s.lig_qte_totale, s.lig_qte, 0))
            THEN sign(coalesce(c.lig_qte_totale, c.lig_qte, 0)) * abs(coalesce(s.lig_qte_totale, s.lig_qte, 0))
            ELSE coalesce(c.lig_qte_totale, c.lig_qte, 0) END AS nouvelle
FROM document_ligne_lien k
JOIN document_ligne c ON c.lig_id = k.lil_cible_lig_id
JOIN document_ligne s ON s.lig_id = k.lil_source_lig_id
JOIN document_origine o ON o.dor_ent_id = c.lig_ent_id AND o.dor_format = 'MDE'
WHERE k.lil_avancement_pct IS NULL
  AND upper(trim(coalesce(c.lig_unt_code, ''))) = upper(trim(coalesce(s.lig_unt_code, '')));

-- Aperçu : liens qui changent (les 50 plus gros écarts) et total.
SELECT lil_id, ancienne, nouvelle FROM liens_mde_a_corriger WHERE ancienne IS DISTINCT FROM nouvelle
ORDER BY abs(ancienne - nouvelle) DESC LIMIT 50;
SELECT count(*) AS liens_corriges FROM liens_mde_a_corriger WHERE ancienne IS DISTINCT FROM nouvelle;

UPDATE document_ligne_lien k SET lil_qte = x.nouvelle
FROM liens_mde_a_corriger x WHERE x.lil_id = k.lil_id AND x.ancienne IS DISTINCT FROM x.nouvelle;

-- Liens d'unités différentes, non corrigés : à vérifier (conversion de l'article).
SELECT k.lil_id, k.lil_qte, s.lig_unt_code AS unite_origine, coalesce(s.lig_qte_totale, s.lig_qte) AS qte_origine,
       c.lig_unt_code AS unite_cible, coalesce(c.lig_qte_totale, c.lig_qte) AS qte_cible
FROM document_ligne_lien k
JOIN document_ligne c ON c.lig_id = k.lil_cible_lig_id
JOIN document_ligne s ON s.lig_id = k.lil_source_lig_id
JOIN document_origine o ON o.dor_ent_id = c.lig_ent_id AND o.dor_format = 'MDE'
WHERE k.lil_avancement_pct IS NULL
  AND upper(trim(coalesce(c.lig_unt_code, ''))) <> upper(trim(coalesce(s.lig_unt_code, '')))
ORDER BY k.lil_id LIMIT 200;

-- Chantiers des pièces touchées remis en file de calcul de la rentabilité.
SELECT f_rentabilite_signaler(array_agg(DISTINCT x.cha_id)::int[], 'Quantités des liens MDE corrigées')
FROM (SELECT coalesce(c.lig_cha_id, d.ent_chantier_id) AS cha_id
      FROM liens_mde_a_corriger l JOIN document_ligne_lien k ON k.lil_id = l.lil_id
      JOIN document_ligne c ON c.lig_id = k.lil_cible_lig_id JOIN document d ON d.ent_id = c.lig_ent_id
      WHERE l.ancienne IS DISTINCT FROM l.nouvelle) x
WHERE x.cha_id IS NOT NULL;

COMMIT;
