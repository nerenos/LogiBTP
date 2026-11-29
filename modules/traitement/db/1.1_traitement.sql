-- Module Traitement 1.1 – tâches des traitements longs du serveur (plan traitements-longs, lot 5).
-- traitement : une ligne par tâche (une file par base, D2) ; état écrit sur une connexion propre, hors de la transaction du traitement.
-- Aucune colonne binaire : le résultat est un JSON court (Q14), le produit lourd reste dans le module qui le range.
-- Prise atomique par FOR UPDATE SKIP LOCKED (Q9) ; instance et battement servent à interrompre les tâches d'une instance disparue.

CREATE TABLE IF NOT EXISTS traitement (
    tra_id             UUID          PRIMARY KEY,
    tra_ordre          BIGSERIAL     NOT NULL,
    tra_code           VARCHAR(100)  NOT NULL,
    tra_cle            VARCHAR(400)  NOT NULL DEFAULT '',
    tra_parametres     JSONB         NOT NULL DEFAULT '{}'::jsonb,
    tra_etat           VARCHAR(20)   NOT NULL DEFAULT 'EN_ATTENTE',
    tra_demandeur      VARCHAR(100)  NOT NULL,
    tra_profil         VARCHAR(50)   NOT NULL,
    tra_groupe         VARCHAR(100),
    tra_usurpateur     VARCHAR(100),
    tra_delegation     VARCHAR(100),
    tra_client         VARCHAR(100),
    tra_rattaches      JSONB         NOT NULL DEFAULT '[]'::jsonb,
    tra_noeud          VARCHAR(200)  NOT NULL DEFAULT '',
    tra_action         VARCHAR(50)   NOT NULL DEFAULT '',
    tra_arretable      BOOLEAN       NOT NULL DEFAULT FALSE,
    tra_demande_le     TIMESTAMPTZ   NOT NULL DEFAULT now(),
    tra_commence_le    TIMESTAMPTZ,
    tra_fini_le        TIMESTAMPTZ,
    tra_etape          VARCHAR(200),
    tra_faits          BIGINT        NOT NULL DEFAULT 0,
    tra_total          BIGINT        NOT NULL DEFAULT 0,
    tra_resultat       JSONB,
    tra_erreur_code    VARCHAR(100),
    tra_erreur_message VARCHAR(1000),
    tra_arret_demande  BOOLEAN       NOT NULL DEFAULT FALSE,
    tra_instance       VARCHAR(100),
    tra_battement      TIMESTAMPTZ,
    CONSTRAINT ck_traitement_etat CHECK (tra_etat IN ('EN_ATTENTE', 'EN_COURS', 'TERMINE', 'ERREUR', 'INTERROMPU', 'ARRETE'))
);

-- Prise (plus ancienne en attente) et comptage des tâches en cours.
CREATE INDEX IF NOT EXISTS ix_traitement_etat_ordre ON traitement (tra_etat, tra_ordre);
-- Rattachement (Q2 a) : une seule tâche en attente par code et clé de périmètre.
CREATE UNIQUE INDEX IF NOT EXISTS ux_traitement_attente ON traitement (tra_code, tra_cle) WHERE tra_etat = 'EN_ATTENTE';
-- Identique en cours (D3).
CREATE INDEX IF NOT EXISTS ix_traitement_en_cours ON traitement (tra_code, tra_cle) WHERE tra_etat = 'EN_COURS';
-- Purge et liste des récentes.
CREATE INDEX IF NOT EXISTS ix_traitement_fini ON traitement (tra_fini_le) WHERE tra_fini_le IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_traitement_demandeur ON traitement (tra_demandeur, tra_ordre DESC);
