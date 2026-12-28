-- =============================================================================
-- requiert: pointage 1.1
-- Cœur – tâches « Congé demandé » du CRM (campagne B1227B, M5) : créées à la demande, elles n'étaient jamais fermées.
--   - Demande encore en attente : la tâche lui est reliée (poi_conge.pco_not_id), elle se fermera avec elle.
--   - Plus de demande en attente pour ce salarié à ces dates : la tâche est terminée.
-- =============================================================================

UPDATE poi_conge c SET pco_not_id = n.not_id
FROM crm_note n JOIN crm_note_lien l ON l.nli_not_id = n.not_id AND l.nli_type_element = 'salarie'
WHERE n.not_nature = 'TACHE' AND n.not_etat IN ('A_FAIRE', 'EN_COURS') AND n.not_objet LIKE 'Congé demandé : %'
  AND c.pco_etat = 'DEMANDE' AND c.pco_not_id IS NULL AND l.nli_id_element = c.pco_sal_id::text
  AND n.not_objet LIKE '% du ' || to_char(c.pco_du, 'DD/MM/YYYY') || '% au ' || to_char(c.pco_au, 'DD/MM/YYYY') || '%';

UPDATE crm_note n SET not_etat = 'TERMINE', not_maj_par = 'logibtp', not_maj_le = now()
WHERE n.not_nature = 'TACHE' AND n.not_etat IN ('A_FAIRE', 'EN_COURS') AND n.not_objet LIKE 'Congé demandé : %'
  AND EXISTS (SELECT 1 FROM crm_note_lien l WHERE l.nli_not_id = n.not_id AND l.nli_type_element = 'salarie')
  AND NOT EXISTS (SELECT 1 FROM poi_conge c WHERE c.pco_not_id = n.not_id);
