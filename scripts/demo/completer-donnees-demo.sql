-- =============================================================================
-- Démonstration : données qui manquaient aux campagnes d'usage (audit T1223d, Q21). Hors manifeste, à appliquer à la
-- main aux bases de démonstration seulement, JAMAIS à une base de production.
--   1. Articles de dotation (EPI, outillage) tenus en stock : le magasin peut doter un salarié (S12-3). Leur stock de
--      départ et les comptes d'envoi passent par l'API : scripts/demo/completer-demo.mjs, à lancer ensuite.
--   2. Article « Main-d'œuvre SAV », désigné dans Paramètres › Exécution s'il n'y en a pas encore (S14-1).
--   3. Condition de paiement 50 % comptant, 50 % à 30 jours (S10-11).
--   4. Responsables des services Vente, Achat, Chantier et Administration, seulement s'il n'y en a aucun (Q2) : le
--      salarié du compte des testeurs s'il existe, sinon une personne de la société de démonstration.
--   5. Verrou de TS2026-00063, laissé par une session de testeur.
-- Rejouable : ne modifie aucune donnée déjà présente. Une ligne absente de la base (personne, pièce) est passée.
-- =============================================================================

-- 1. Famille et articles de dotation
INSERT INTO famille_element (fam_bib_id, fam_parent_id, fam_code, fam_libelle, fam_ordre)
SELECT b.bib_id, NULL, 'EPI', 'EPI et outillage', 8 FROM bibliotheque b
WHERE b.bib_code = 'GEN' AND NOT EXISTS (SELECT 1 FROM famille_element f WHERE f.fam_bib_id = b.bib_id AND f.fam_code = 'EPI');

WITH articles (code, libelle, precision_libelle, unite, pa) AS (VALUES
    ('EPICASQ', 'Casque de chantier', 'EN 397, réglage par molette', 'u', 14.50),
    ('EPIGANT', 'Gants de manutention', 'EN 388, la paire, taille 10', 'u', 3.20),
    ('EPICHAU', 'Chaussures de sécurité', 'S3, montantes, la paire', 'u', 58.00),
    ('EPILUN', 'Lunettes de protection', 'EN 166, incolores', 'u', 4.90),
    ('EPIGIL', 'Gilet haute visibilité', 'classe 2, jaune', 'u', 6.40),
    ('OUTMART', 'Marteau de coffreur', '700 g, manche fibre', 'u', 27.00),
    ('OUTMET', 'Mètre ruban', '5 m, magnétique', 'u', 9.80),
    ('OUTNIV', 'Niveau à bulle', '60 cm, aluminium', 'u', 24.00)
)
INSERT INTO element (ele_bib_id, ele_code, ele_type, ele_libelle_html, ele_libelle, ele_fam_id, ele_nat_id, ele_gestion, ele_unt_stock,
                     ele_scenario_pa, ele_pa_fixe, ele_pa, ele_coef_fg, ele_pr, ele_coef_benef, ele_pv, ele_pv_net, ele_maj_par, ele_commentaire_prix)
SELECT b.bib_id, a.code, 'ARTICLE', '<p><b>' || a.libelle || '</b></p><p>' || a.precision_libelle || '</p>', a.libelle || ' ' || a.precision_libelle,
       f.fam_id, n.nat_id, 'STOCK', a.unite, 'FIXE', a.pa, a.pa, 1.12, a.pa * 1.12, 1.18, a.pa * 1.12 * 1.18, a.pa * 1.12 * 1.18,
       'demo', 'Données de démonstration'
FROM articles a
JOIN bibliotheque b ON b.bib_code = 'GEN'
LEFT JOIN famille_element f ON f.fam_bib_id = b.bib_id AND f.fam_code = 'EPI'
LEFT JOIN nature_element n ON n.nat_code = 'MAT'
ON CONFLICT (ele_bib_id, ele_code) DO NOTHING;

INSERT INTO stk_article_dotation (sad_ele_id, sad_type, sad_duree_mois)
SELECT e.ele_id, d.type_dotation, d.duree
FROM (VALUES ('EPICASQ', 'EPI', 48), ('EPIGANT', 'EPI', 3), ('EPICHAU', 'EPI', 12), ('EPILUN', 'EPI', 12), ('EPIGIL', 'EPI', 24),
             ('OUTMART', 'OUTILLAGE', NULL), ('OUTMET', 'OUTILLAGE', 24), ('OUTNIV', 'OUTILLAGE', NULL)) d (code, type_dotation, duree)
JOIN element e ON e.ele_code = d.code
JOIN bibliotheque b ON b.bib_id = e.ele_bib_id AND b.bib_code = 'GEN'
ON CONFLICT (sad_ele_id) DO NOTHING;

-- 2. Main-d'œuvre SAV : prix horaire du temps facturé depuis le bon d'intervention
INSERT INTO element (ele_bib_id, ele_code, ele_type, ele_libelle_html, ele_libelle, ele_fam_id, ele_nat_id, ele_gestion, ele_unt_stock,
                     ele_scenario_pa, ele_pa_fixe, ele_pa, ele_coef_fg, ele_pr, ele_coef_benef, ele_pv, ele_pv_net, ele_maj_par, ele_commentaire_prix)
SELECT b.bib_id, 'MOSAV', 'ARTICLE', '<p><b>Main-d''œuvre SAV</b></p><p>Heure de technicien, intervention chez le client</p>',
       'Main-d''œuvre SAV Heure de technicien, intervention chez le client', f.fam_id, n.nat_id, 'NON_GERE', 'h',
       'FIXE', 42, 42, 1.35, 56.7, 1.15, 65.205, 65.205, 'demo', 'Données de démonstration'
FROM bibliotheque b
LEFT JOIN famille_element f ON f.fam_bib_id = b.bib_id AND f.fam_code = 'MO'
LEFT JOIN nature_element n ON n.nat_code = 'MO'
WHERE b.bib_code = 'GEN'
ON CONFLICT (ele_bib_id, ele_code) DO NOTHING;

INSERT INTO parametre_sav (psa_id) VALUES (1) ON CONFLICT (psa_id) DO NOTHING;
UPDATE parametre_sav SET psa_maj_par = 'demo', psa_maj_le = now(),
       psa_ele_mo_id = (SELECT e.ele_id FROM element e JOIN bibliotheque b ON b.bib_id = e.ele_bib_id WHERE b.bib_code = 'GEN' AND e.ele_code = 'MOSAV')
WHERE psa_ele_mo_id IS NULL;

-- 3. Condition de paiement 50/50
INSERT INTO condition_paiement (cpa_code, cpa_libelle, cpa_lignes, cpa_ordre)
VALUES ('50_50', '50 % comptant, 50 % à 30 jours', '[{"pct": 50, "base": "NET", "delai": 0}, {"pct": 50, "base": "NET", "delai": 30}]', 7)
ON CONFLICT (cpa_code) DO NOTHING;

-- 4. Responsables des services : le premier candidat trouvé (compte de testeur actif, puis personne de la démonstration)
UPDATE service s SET srv_maj_le = now(), srv_responsable_id = (
    SELECT i.ind_id
    FROM (VALUES ('VENTE', 1, 'test_gerant', NULL, NULL), ('VENTE', 2, NULL, 'Bernard', 'Sophie'),
                 ('ACHAT', 1, 'test_gerant', NULL, NULL), ('ACHAT', 2, NULL, 'Martin', 'Jean-Pierre'),
                 ('CHANTIER', 1, 'test_conducteur', NULL, NULL), ('CHANTIER', 2, NULL, 'Petit', 'Lucas'),
                 ('ADMIN', 1, 'test_gerant', NULL, NULL), ('ADMIN', 2, NULL, 'Martin', 'Jean-Pierre')) c (service, rang, compte, nom, prenom)
    JOIN individu i ON (c.compte IS NOT NULL AND lower(i.ind_utilisateur) = c.compte
                        AND EXISTS (SELECT 1 FROM compte x WHERE lower(x.cpt_code) = c.compte AND x.cpt_actif))
                    OR (c.compte IS NULL AND i.ind_nom = c.nom AND i.ind_prenom = c.prenom)
    WHERE c.service = s.srv_code
    ORDER BY c.rang, i.ind_id
    LIMIT 1)
WHERE s.srv_code IN ('VENTE', 'ACHAT', 'CHANTIER', 'ADMIN') AND s.srv_responsable_id IS NULL;

-- 5. Verrou abandonné par une session de testeur
DELETE FROM verrou_document
WHERE vdo_utilisateur LIKE 'test\_%' AND vdo_ent_id IN (SELECT ent_id FROM document WHERE ent_numero = 'TS2026-00063');
