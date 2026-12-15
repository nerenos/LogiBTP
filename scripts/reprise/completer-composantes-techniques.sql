-- Hors manifeste, à lancer une fois, avec l'accord écrit de l'utilisateur, sur une base déjà reprise de MDE ou d'OPTIM
-- (avant la correction de BibliothequeReprise.TechniquesComposantsAsync du 15/12/2026).
--
-- Les composantes des ouvrages repris n'avaient ni lien vers l'article (lig_art_id) ni données techniques : {{lig_poids}},
-- {{lig_longueur}}… valaient 0 dans leurs métrés. Pour chaque ligne d'élément d'une composition liée à un élément de la
-- bibliothèque (lig_proprietes.element.id), on ajoute lig_art_id et les données techniques de l'élément (poids en kg,
-- surface, volume ; dimensions en mm ramenées en m, comme à l'appel de la bibliothèque). Une valeur déjà présente sur la
-- ligne est gardée. Prix inchangés (aucune donnée de prix modifiée). Rejouable : sans effet la seconde fois.
BEGIN;

WITH lignes AS (
    SELECT e.ele_id,
           jsonb_agg(
               CASE WHEN (l->>'lig_tyl_id') = '3' AND c.ele_id IS NOT NULL
                    THEN jsonb_strip_nulls(jsonb_build_object(
                             'lig_art_id', c.ele_id,
                             'lig_poids', c.ele_poids, 'lig_surface', c.ele_surface, 'lig_volume', c.ele_volume,
                             'lig_hauteur', round(c.ele_hauteur / 1000, 6), 'lig_largeur', round(c.ele_largeur / 1000, 6),
                             'lig_epaisseur', round(c.ele_epaisseur / 1000, 6), 'lig_longueur', round(c.ele_longueur / 1000, 6)))
                         || l
                    ELSE l END
               ORDER BY t.o) AS lignes
    FROM element e
    CROSS JOIN LATERAL jsonb_array_elements(e.ele_composition->'lignes') WITH ORDINALITY AS t(l, o)
    LEFT JOIN element c
           ON (t.l->'lig_proprietes'->'element'->>'id') ~ '^[0-9]+$'
          AND c.ele_id = (t.l->'lig_proprietes'->'element'->>'id')::bigint
    WHERE jsonb_typeof(e.ele_composition->'lignes') = 'array'
    GROUP BY e.ele_id
)
UPDATE element e
SET ele_composition = jsonb_set(e.ele_composition, '{lignes}', lignes.lignes)
FROM lignes
WHERE lignes.ele_id = e.ele_id AND lignes.lignes IS DISTINCT FROM e.ele_composition->'lignes';

COMMIT;
