-- =============================================================================
-- Cœur – demandes de validation et tâches confiées (campagne d'usage T1223a, lot 7, 23/12/2026).
--   Type de note VALIDATION : la demande de validation d'une pièce (montant dépassé, bouton « Demander la validation »)
--   porte ce type ; ses notes ouvertes liées à la pièce sont terminées quand la pièce est validée.
--   Date d'ajout d'un destinataire de note : un destinataire ajouté est notifié (« tâche confiée ») ; les destinataires
--   déjà enregistrés prennent la date de création de leur note, pour ne pas notifier d'anciens messages.
--   Un second passage ne change rien.
-- =============================================================================

INSERT INTO crm_type_note (tno_code, tno_libelle, tno_icone, tno_ordre) VALUES ('VALIDATION', 'Demande de validation', '✅', 70)
ON CONFLICT (tno_code) DO NOTHING;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'crm_note_destinataire' AND column_name = 'nde_ajoute_le') THEN
        ALTER TABLE crm_note_destinataire ADD COLUMN nde_ajoute_le TIMESTAMPTZ;
        UPDATE crm_note_destinataire d SET nde_ajoute_le = n.not_cree_le FROM crm_note n WHERE n.not_id = d.nde_not_id;
        ALTER TABLE crm_note_destinataire ALTER COLUMN nde_ajoute_le SET DEFAULT now();
        UPDATE crm_note_destinataire SET nde_ajoute_le = now() WHERE nde_ajoute_le IS NULL;
        ALTER TABLE crm_note_destinataire ALTER COLUMN nde_ajoute_le SET NOT NULL;
    END IF;
END $$;
