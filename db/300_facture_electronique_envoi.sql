-- =============================================================================
-- Cœur – facturation électronique, lot 24 (plans/facturation-electronique.md) : émission à la validation. Rejouable.
--
-- - document.ent_fe_differe : option « Envoyer plus tard » de la pièce (Q23) : validée sans être émise, émise ensuite par
--   le bouton « Émettre » de la pièce ;
-- - facture_electronique_emission_option : émission automatique à la validation (Q23, une ligne, active par défaut) ;
--   désactivée : toute pièce validée attend le bouton « Émettre » ;
-- - document_fe_emission : suivi de l'émission d'une pièce de vente d'un type émis (tyd_fe_type_facture), inscrit dans la
--   transaction de la validation (module actif), traité par la tâche de fond (Btp/EnvoiFactureBtp.cs) : A_EMETTRE,
--   DIFFEREE (envoyer plus tard ou émission manuelle), EMISE (flux en file, dfe_flux_id), ECHEC (production impossible,
--   dfe_erreur), HORS_FLUX (tiers particulier, international ou absent de l'annuaire : envoi habituel, aucun flux 2) ;
--   dfe_statut = statut du cycle de vie affiché du flux (mis à jour à chaque statut reçu) ;
-- - v_liste_documents (reprise de 287, colonnes inchangées) reçoit en fin de liste statut_fe : statut affiché du flux,
--   sinon EN_FILE (flux en file ou déposé sans statut), ERREUR (flux en erreur ou échec), ou l'état de l'émission ;
--   NULL hors facturation électronique ; puis lot (20/11/2026) : code du lot de consultation (ent_consultation) ; puis
--   reste_du (T1223d, 24/12/2026) : reste à régler des échéances d'une pièce valable, retenue de garantie comprise, NULL
--   sans échéancier. Montants signés (T1223d, S10-6, S16-4) : négatifs pour un avoir à montants positifs, dans la liste
--   et dans ses totaux (la pièce, elle, garde des montants positifs : même règle que f_signe_reglement, db/306).
--   Toute nouvelle reprise de v_liste_documents part de ce script.
-- =============================================================================

ALTER TABLE document ADD COLUMN IF NOT EXISTS ent_fe_differe BOOLEAN NOT NULL DEFAULT FALSE;
COMMENT ON COLUMN document.ent_fe_differe IS 'Facture électronique : envoyer plus tard (pièce validée sans être émise, bouton « Émettre »)';

CREATE TABLE IF NOT EXISTS facture_electronique_emission_option (
    feo_id          SMALLINT     PRIMARY KEY DEFAULT 1 CHECK (feo_id = 1),
    feo_automatique BOOLEAN      NOT NULL DEFAULT TRUE
);
COMMENT ON TABLE facture_electronique_emission_option IS 'Émission des factures électroniques à la validation (automatique par défaut)';
INSERT INTO facture_electronique_emission_option (feo_id) VALUES (1) ON CONFLICT (feo_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS document_fe_emission (
    dfe_ent_id      BIGINT       PRIMARY KEY REFERENCES document (ent_id) ON DELETE CASCADE,
    dfe_etat        VARCHAR(20)  NOT NULL DEFAULT 'A_EMETTRE',
    dfe_motif       VARCHAR(30),
    dfe_syntaxe     VARCHAR(20),
    dfe_flux_id     BIGINT       REFERENCES fe_flux (ffl_id) ON DELETE SET NULL,
    dfe_statut      VARCHAR(10),
    dfe_essais      SMALLINT     NOT NULL DEFAULT 0,
    dfe_erreur      TEXT,
    dfe_demande_par VARCHAR(50)  NOT NULL DEFAULT '',
    dfe_cree_le     TIMESTAMPTZ  NOT NULL DEFAULT now(),
    dfe_traite_le   TIMESTAMPTZ
);
ALTER TABLE document_fe_emission DROP CONSTRAINT IF EXISTS document_fe_emission_etat_check;
ALTER TABLE document_fe_emission ADD CONSTRAINT document_fe_emission_etat_check
    CHECK (dfe_etat IN ('A_EMETTRE', 'DIFFEREE', 'EMISE', 'ECHEC', 'HORS_FLUX'));
CREATE INDEX IF NOT EXISTS ix_dfe_a_emettre ON document_fe_emission (dfe_cree_le) WHERE dfe_etat = 'A_EMETTRE';
CREATE INDEX IF NOT EXISTS ix_dfe_flux ON document_fe_emission (dfe_flux_id);
COMMENT ON TABLE document_fe_emission IS 'Émission en facture électronique d''une pièce de vente validée (lot 24)';

-- Échu d'une pièce (B1227A-M6) : plus ancienne échéance encore à régler et montant des échéances dépassées, signés comme
-- la pièce ; la part payée au sous-traitant par le client (paiement direct, délégation acceptés) vient en déduction.
CREATE OR REPLACE FUNCTION f_document_echu(p_ent BIGINT, p_signe INT) RETURNS TABLE (echeance DATE, echu NUMERIC)
LANGUAGE sql STABLE AS $$
    WITH e AS (
        SELECT x.ech_date AS date, x.ech_montant * p_signe
               - coalesce((SELECT sum(p.poi_montant) FROM pointage p WHERE p.poi_echeance_id = x.ech_id AND p.poi_cau_id IS NULL), 0) AS reste
        FROM document_echeance x WHERE x.ech_ent_id = p_ent),
    d AS (
        SELECT coalesce((SELECT z.spd_montant_accepte FROM stt_paiement_direct z
                          WHERE z.spd_facture_id = p_ent AND z.spd_etat IN ('ACCEPTEE', 'PARTIELLE', 'TRANSMISE', 'PAYEE')), 0) AS direct)
    SELECT CASE WHEN abs(sum(e.reste) - d.direct) >= 0.005 THEN min(e.date) FILTER (WHERE abs(e.reste) >= 0.005) END,
           CASE WHEN d.direct > 0 THEN greatest(coalesce(sum(e.reste) FILTER (WHERE e.date < current_date), 0) - d.direct, 0)
                ELSE coalesce(sum(e.reste) FILTER (WHERE e.date < current_date), 0) END
    FROM e CROSS JOIN d GROUP BY d.direct;
$$;

-- Quantités abandonnées d'une commande (lignes soldées à la main), au prix net de la commande : ce qui ne sera ni livré ni
-- facturé (B1226B). Une quantité soldée sur deux étapes n'est comptée qu'une fois ; un solde retiré la rend.
CREATE OR REPLACE FUNCTION f_document_solde_ht(p_ent BIGINT) RETURNS NUMERIC
LANGUAGE sql STABLE AS $$
    WITH l AS (
        SELECT l.lig_id, l.lig_montant_ht AS ht, l.lig_qte_vendue AS qte
        FROM document_ligne l LEFT JOIN document_ligne p ON p.lig_id = l.lig_parent_id
        WHERE l.lig_ent_id = p_ent AND l.lig_tyl_id IN (2, 3) AND coalesce(l.lig_type_prix, 'V') = 'V' AND (p.lig_id IS NULL OR p.lig_tyl_id <> 2)),
    s AS (
        SELECT x.lig_id, max(x.qte) AS qte
        FROM (SELECT lso_lig_id AS lig_id, sum(lso_qte) AS qte FROM document_ligne_solde
              WHERE lso_lig_id IN (SELECT lig_id FROM l) AND lso_etape IN ('RECEPTION', 'FACTURATION') GROUP BY lso_lig_id, lso_etape) x
        GROUP BY x.lig_id)
    SELECT coalesce(round(sum(l.ht * least(s.qte / l.qte, 1)) FILTER (WHERE l.qte <> 0)
                          * (SELECT CASE WHEN coalesce(sum(t.ht), 0) = 0 THEN 1 ELSE d.ent_total_ht / sum(t.ht) END FROM l t, document d WHERE d.ent_id = p_ent GROUP BY d.ent_total_ht), 2), 0)
    FROM l JOIN s ON s.lig_id = l.lig_id;
$$;

CREATE OR REPLACE VIEW v_liste_documents AS
SELECT d.ent_id                                   AS id,
       t.tyd_code                                 AS type_element,
       t.tyd_libelle                              AS type_document,
       t.tyd_famille                              AS famille,
       d.ent_numero                               AS numero,
       d.ent_indice                               AS indice,
       d.ent_date                                 AS date_document,
       d.ent_objet                                AS objet,
       coalesce(ch.cha_code || ' – ' || ch.cha_libelle, d.ent_proprietes ->> 'chantier') AS chantier,
       s.std_libelle                              AS statut,
       d.ent_tiers_id                             AS tiers,
       (d.ent_total_ht * sg.signe)::numeric(18,6)    AS total_ht,
       (d.ent_total_ttc * sg.signe)::numeric(18,6)   AS total_ttc,
       (d.ent_net_a_payer * sg.signe)::numeric(18,6) AS net_a_payer,
       d.ent_is_reference                         AS reference,
       d.ent_verrouille                           AS verrouille,
       coalesce(d.ent_modifie_le, d.ent_cree_le)  AS modifie_le,
       pe.per_raison_sociale                      AS client,
       pr.prj_code                                AS projet,
       af.aff_code                                AS affaire,
       ma.mar_code                                AS marche,
       pr.prj_id                                  AS projet_id,
       af.aff_id                                  AS affaire_id,
       ch.cha_id                                  AS chantier_id,
       ma.mar_id                                  AS marche_id,
       CASE
         WHEN s.std_code IN ('ANNULE', 'REMPLACE') THEN NULL
         WHEN d.ent_rejete_le IS NOT NULL THEN 'Rejeté, à annuler' || coalesce(' : ' || d.ent_rejet_motif, '')
         WHEN d.ent_date_validite < current_date AND s.std_code IN ('APPROUVE', 'ENVOYE')
              AND coalesce(f_regle_document('VALIDITE_ALERTE', t.tyd_id) = 'true'::jsonb, false) THEN 'Validité dépassée'
       END                                        AS alerte,
       d.ent_rang_avancement                      AS numero_situation,
       (SELECT string_agg(x.ent_numero, ', ' ORDER BY x.ent_numero)
          FROM document_lien l
          JOIN document x ON x.ent_id = CASE WHEN t.tyd_avancement = 'S' THEN l.lie_cible_ent_id ELSE l.lie_source_ent_id END
          JOIN type_document tx ON tx.tyd_id = x.ent_tyd_id
          JOIN statut_document sx ON sx.std_id = x.ent_std_id
         WHERE l.lie_type = 'TRANSFORMATION' AND sx.std_code NOT IN ('ANNULE', 'REMPLACE')
           AND ((t.tyd_avancement = 'S' AND l.lie_source_ent_id = d.ent_id AND tx.tyd_avancement = 'F')
             OR (t.tyd_avancement = 'F' AND l.lie_cible_ent_id = d.ent_id AND tx.tyd_avancement = 'S'))) AS facture,
       -- Chantiers du document (filtre par chantier) : celui de l'entête ; sans entête, ceux des lignes (achats) et des
       -- documents sources (facture de plusieurs livraisons…).
       CASE WHEN d.ent_chantier_id IS NOT NULL THEN ARRAY[d.ent_chantier_id]
            ELSE (SELECT array_agg(DISTINCT c.cha_id ORDER BY c.cha_id) FROM (
                    SELECT l.lig_cha_id AS cha_id FROM document_ligne l WHERE l.lig_ent_id = d.ent_id AND l.lig_cha_id IS NOT NULL
                    UNION SELECT x.ent_chantier_id FROM document_lien k JOIN document x ON x.ent_id = k.lie_source_ent_id
                     WHERE k.lie_cible_ent_id = d.ent_id AND k.lie_type = 'TRANSFORMATION' AND x.ent_chantier_id IS NOT NULL) c)
       END                                        AS chantiers,
       s.std_code                                 AS statut_code,
       -- État affiché (pastille) : refusé si rejeté ou non retenu, expiré si la validité est dépassée (comme l'alerte),
       -- sinon le code du statut. Jamais de changement de statut (Q3).
       CASE
         -- Avoir d'annulation : validé, il se compense avec sa facture ; ce n'est pas lui qui est annulé (B1226B-M46).
         WHEN s.std_code = 'ANNULE' AND d.ent_nature_avoir = 'ANNULATION' THEN 'AVOIR_ANNULATION'
         WHEN s.std_code IN ('ANNULE', 'REMPLACE') THEN s.std_code
         -- Offre écartée d'une consultation : « Non retenue », comme sur la pièce ; ce n'est pas un refus de l'offre.
         WHEN s.std_code = 'NON_RETENU' THEN s.std_code
         WHEN d.ent_rejete_le IS NOT NULL THEN 'REFUSE'
         WHEN d.ent_date_validite < current_date AND s.std_code IN ('APPROUVE', 'ENVOYE')
              AND coalesce(f_regle_document('VALIDITE_ALERTE', t.tyd_id) = 'true'::jsonb, false) THEN 'EXPIRE'
         -- Payé hors retenue de garantie, qui reste à régler (B1227A) : dit, car la liste montre alors un reste dû.
         WHEN s.std_code = 'PAYE' AND EXISTS (SELECT 1 FROM document_echeance e WHERE e.ech_ent_id = d.ent_id AND e.ech_nature = 'RETENUE'
              AND abs(e.ech_montant * sg.signe - coalesce((SELECT sum(p.poi_montant) FROM pointage p WHERE p.poi_echeance_id = e.ech_id AND p.poi_cau_id IS NULL), 0)) >= 0.005)
              THEN 'PAYE_RETENUE'
         -- Commande dont une partie est livrée (B1225B-M17) : avant, elle restait « Validé » jusqu'à la dernière livraison.
         WHEN s.std_code IN ('APPROUVE', 'ENVOYE', 'VALIDE') AND t.tyd_code IN ('A_COMMANDE', 'V_COMMANDE', 'T_COMMANDE') AND EXISTS (
              SELECT 1 FROM document_ligne y JOIN document_ligne_lien k ON k.lil_source_lig_id = y.lig_id AND k.lil_etape = 'RECEPTION'
                JOIN document_ligne z ON z.lig_id = k.lil_cible_lig_id
                JOIN document w ON w.ent_id = z.lig_ent_id JOIN type_document tw ON tw.tyd_id = w.ent_tyd_id
               WHERE y.lig_ent_id = d.ent_id AND f_document_valable(z.lig_ent_id, FALSE)
                 -- Une facture directe, sans bon de livraison, ne livre rien (B1227B).
                 AND (tw.tyd_code IN ('A_RECEPTION', 'V_RECEPTION') OR t.tyd_code = 'T_COMMANDE')
              HAVING sum(k.lil_qte) > 0) THEN 'LIVREE_PARTIEL'
         -- Pièces adressées à un tiers (B1227A, Q3) : « Validé » avant l'envoi, « Accepté » par le tiers (libellés de db/1.28).
         WHEN s.std_code = 'APPROUVE' AND t.tyd_famille IN ('V', 'A', 'T')
              AND coalesce(f_regle_document('APPROBATION', t.tyd_id), 'false'::jsonb) <> 'true'::jsonb THEN 'VALIDE'
         WHEN s.std_code = 'VALIDE' AND t.tyd_famille IN ('V', 'A', 'T') AND t.tyd_avancement IS DISTINCT FROM 'D'
              AND coalesce(f_regle_document('VALIDATION_TIERS', t.tyd_id), 'true'::jsonb) <> 'false'::jsonb THEN 'ACCEPTE'
         ELSE s.std_code
       END::text                                  AS etat,
       -- Indicateurs des listes (L4) : âge du document en jours ; jours depuis l'envoi d'un document envoyé sans réponse,
       -- ou depuis sa dernière relance notée au CRM (Q5 : une note de type Relance remet le délai à zéro).
       (current_date - d.ent_date)                AS age_jours,
       CASE WHEN s.std_code = 'ENVOYE' THEN current_date - greatest(coalesce(d.ent_envoye_le::date, d.ent_date),
            (SELECT max(n.not_cree_le)::date FROM crm_note n JOIN crm_type_note tn ON tn.tno_id = n.not_tno_id AND tn.tno_code = 'RELANCE'
               JOIN crm_note_lien l ON l.nli_not_id = n.not_id AND l.nli_type_element = 'document'
              WHERE l.nli_id_element = coalesce(d.ent_groupe_id, d.ent_id)::text AND n.not_etat <> 'ANNULEE')) END AS jours_envoye,
       -- Colonne « Dernière relance » des listes de devis et de factures (module Relances, lot 8) : date de la dernière relance
       -- du journal (ENVOYEE ou ATTENTE_NUMERO) de la pièce ou d'un indice de son groupe ; NULL sans relance.
       (SELECT max(r.rel_date) FROM relance r
         WHERE r.rel_etat IN ('ENVOYEE', 'ATTENTE_NUMERO')
           AND (r.rel_ent_id = d.ent_id OR (d.ent_groupe_id IS NOT NULL AND r.rel_ent_groupe_id = d.ent_groupe_id))) AS derniere_relance,
       -- Colonne « Facture électronique » des listes de factures (lot 24) : statut du cycle de vie affiché, sinon état.
       (SELECT CASE WHEN e.dfe_motif = 'SANS_OBJET' THEN NULL
                    WHEN e.dfe_statut IS NOT NULL THEN e.dfe_statut
                    WHEN e.dfe_etat = 'ECHEC' OR f.ffl_etat = 'ERREUR' THEN 'ERREUR'
                    WHEN e.dfe_etat = 'EMISE' THEN 'EN_FILE'
                    ELSE e.dfe_etat END
          FROM document_fe_emission e LEFT JOIN fe_flux f ON f.ffl_id = e.dfe_flux_id
         WHERE e.dfe_ent_id = d.ent_id)::text      AS statut_fe,
       -- Colonne « Lot » des demandes de prix et appels d'offres (20/11/2026) : code du lot de consultation.
       d.ent_consultation::text                   AS lot,
       -- Colonne « Reste dû » des listes de factures (T1223d, S10-4) : échéances moins pointages (règlements et imputations ;
       -- une caution ne règle rien).
       CASE WHEN f_document_valable(d.ent_id, FALSE) THEN
            (SELECT sum(e.ech_montant * sg.signe
                        - coalesce((SELECT sum(p.poi_montant) FROM pointage p WHERE p.poi_echeance_id = e.ech_id AND p.poi_cau_id IS NULL), 0))
               FROM document_echeance e WHERE e.ech_ent_id = d.ent_id)
            -- Part payée au sous-traitant par le client (paiement direct, délégation acceptés) : plus à notre charge (B1226B-N8).
            - coalesce((SELECT z.spd_montant_accepte FROM stt_paiement_direct z
                         WHERE z.spd_facture_id = d.ent_id AND z.spd_etat IN ('ACCEPTEE', 'PARTIELLE', 'TRANSMISE', 'PAYEE')), 0) END AS reste_du,
       -- Référence de la pièce chez le tiers (n° de la facture reçue) : recherche des listes (B1226B-M40).
       d.ent_reference_externe::text              AS reference_externe,
       -- Échu (B1227A-M6) : pièces valables, non annulées.
       CASE WHEN f_document_valable(d.ent_id, FALSE) THEN (SELECT x.echeance FROM f_document_echu(d.ent_id, sg.signe) x) END AS echeance,
       CASE WHEN f_document_valable(d.ent_id, FALSE) THEN (SELECT greatest(current_date - x.echeance, 0) FROM f_document_echu(d.ent_id, sg.signe) x) END AS retard_jours,
       CASE WHEN f_document_valable(d.ent_id, FALSE) THEN (SELECT x.echu FROM f_document_echu(d.ent_id, sg.signe) x) END AS echu,
       -- Commandes : total sans les quantités soldées, abandonnées (B1226B) ; NULL pour les autres pièces.
       CASE WHEN t.tyd_code IN ('A_COMMANDE', 'V_COMMANDE', 'T_COMMANDE') THEN (d.ent_total_ht - f_document_solde_ht(d.ent_id))::numeric(18,6) END AS total_solde
FROM document d
JOIN type_document t ON t.tyd_id = d.ent_tyd_id
JOIN statut_document s0 ON s0.std_id = d.ent_std_id
-- Version remplacée par un nouvel indice (validée, plus de référence ; règle de v_document_valable) : « Remplacé », comme
-- l'ancienne version d'une pièce dévalidée (B1226B-M45 : l'ancien indice restait « Validé » et comptait dans les totaux).
CROSS JOIN LATERAL (SELECT (CASE WHEN r.remplace THEN 'REMPLACE' ELSE s0.std_code END)::varchar(20) AS std_code,
                           (CASE WHEN r.remplace THEN 'Remplacé' ELSE s0.std_libelle END)::varchar(50) AS std_libelle
                      FROM (SELECT d.ent_verrouille AND NOT d.ent_is_reference AND s0.std_code NOT IN ('ANNULE', 'REMPLACE', 'NON_RETENU') AS remplace) r) s
LEFT JOIN personne pe ON pe.per_id = d.ent_tiers_id
LEFT JOIN projet pr ON pr.prj_id = coalesce(d.ent_projet_id, (SELECT cha_prj_id FROM chantier WHERE cha_id = d.ent_chantier_id))
LEFT JOIN affaire af ON af.aff_id = coalesce(d.ent_affaire_id, (SELECT cha_aff_id FROM chantier WHERE cha_id = d.ent_chantier_id))
LEFT JOIN chantier ch ON ch.cha_id = d.ent_chantier_id
LEFT JOIN marche ma ON ma.mar_id = d.ent_marche_id
-- Types d'avoir (comme f_type_avoir, db/306, créée après) ; avoir d'avancement : déjà négatif. Retours de marchandise :
-- en moins aussi, ils s'ajoutaient aux livraisons (B1227A-M5).
LEFT JOIN (SELECT tyd_avoir_tyd_id AS tyd_id FROM type_document WHERE tyd_avoir_tyd_id IS NOT NULL
           UNION SELECT tra_cible_tyd_id FROM transformation_autorisee WHERE tra_etape IN ('AVOIR', 'RETOUR')) av ON av.tyd_id = d.ent_tyd_id
CROSS JOIN LATERAL (SELECT CASE WHEN av.tyd_id IS NOT NULL AND coalesce(nullif(d.ent_net_a_payer, 0), d.ent_total_ht, 0) > 0 THEN -1 ELSE 1 END AS signe) sg
WHERE f_type_visible(t.tyd_famille, t.tyd_actif);

-- Colonne ajoutée en fin de vue : vues dérivées (zones d'entête) reconstruites sur une base déjà installée (db/1.4, 1.8).
DO $$
BEGIN
    IF to_regprocedure('document_zone_vue_liste(text)') IS NOT NULL THEN PERFORM document_zone_vue_liste(NULL); END IF;
END $$;
