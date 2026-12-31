-- =============================================================================
-- Cœur – liste « Consommé » d'un chantier (campagne T1231a, M12) : réceptions livrées au chantier, retours fournisseurs,
-- sorties et retours du magasin, en quantités et montants signés (retours en négatif), donc additionnables. Pièces valables non annulées (v_document_valable) ; lignes chiffrées de premier niveau (v_lignes_vendues) ;
-- ce qui est livré ou rendu à un dépôt n'est pas une consommation ; les factures et avoirs fournisseurs ne sont pas lus
-- (la réception porte la livraison) ; un rebut depuis le chantier reste consommé.
-- Source de liste « consommation » (db/121, filtre /liste/consommation?chantier=CODE).
-- =============================================================================

CREATE OR REPLACE VIEW v_liste_consommation AS
SELECT l.lig_id * 2 + s.rang                                     AS id,
       t.tyd_code                                                AS type_element,
       coalesce(d.ent_date_mouvement::date, d.ent_date)          AS date_piece,
       c.cha_code                                                AS chantier,
       c.cha_libelle                                             AS chantier_libelle,
       CASE WHEN t.tyd_code = 'A_RECEPTION' THEN 'Réception'
            WHEN t.tyd_code = 'A_RETOUR' THEN 'Retour fournisseur'
            WHEN t.tyd_code = 'S_SORTIE' THEN 'Sortie de stock'
            WHEN s.signe < 0 THEN 'Retour de stock'
            ELSE 'Sortie de stock' END                           AS operation,
       d.ent_numero                                              AS piece,
       t.tyd_libelle                                             AS type_piece,
       l.lig_code                                                AS article,
       coalesce(l.lig_libelle_brut, e.ele_libelle)               AS libelle,
       s.signe * coalesce(l.lig_qte_totale, l.lig_qte, 0)        AS quantite,
       l.lig_unt_code                                            AS unite,
       s.signe * coalesce(CASE WHEN t.tyd_famille = 'S' THEN l.lig_montant_pa ELSE l.lig_montant_ht END, 0) AS montant,
       p.per_raison_sociale                                      AS tiers,
       c.cha_id                                                  AS chantier_id,
       d.ent_id                                                  AS piece_id
FROM v_lignes_vendues x
JOIN document_ligne l ON l.lig_id = x.lig_id
JOIN document d ON d.ent_id = x.ent_id
JOIN v_document_valable v ON v.ent_id = d.ent_id AND NOT v.annule
JOIN type_document t ON t.tyd_id = d.ent_tyd_id
-- Une ligne par côté : un transfert entre chantiers compte en plus à l'arrivée et en moins au départ.
CROSS JOIN LATERAL (VALUES
    (CASE WHEN t.tyd_code IN ('A_RECEPTION', 'A_RETOUR') THEN coalesce(d.ent_stk_destination_id, l.lig_cha_id, d.ent_chantier_id)
          WHEN t.tyd_code = 'S_TRANSFERT' THEN d.ent_stk_destination_id
          WHEN t.tyd_code = 'S_SORTIE' AND EXISTS (SELECT 1 FROM chantier o WHERE o.cha_id = d.ent_stk_origine_id AND o.cha_depot)
              THEN coalesce(l.lig_cha_id, d.ent_chantier_id) END,
     CASE WHEN t.tyd_code = 'A_RETOUR' THEN -1 ELSE 1 END, 0),
    (CASE WHEN t.tyd_code = 'S_TRANSFERT' THEN d.ent_stk_origine_id END, -1, 1)
) AS s(lieu, signe, rang)
JOIN chantier c ON c.cha_id = s.lieu AND NOT c.cha_depot
LEFT JOIN element e ON e.ele_id = l.lig_art_id
LEFT JOIN personne p ON p.per_id = d.ent_tiers_id
WHERE t.tyd_code IN ('A_RECEPTION', 'A_RETOUR', 'S_TRANSFERT', 'S_SORTIE');

COMMENT ON VIEW v_liste_consommation IS 'Consommation des chantiers : réceptions, sorties et retours (retours en négatif)';
