using System.Text.Json;
using LogiBTP.Reglements.Web;
using LogiBTP.Socle;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using static LogiBTP.Api.Btp.SqlBtp;
using NpgsqlTypes;

namespace LogiBTP.Api.Btp;

/// <summary>
/// Module Règlements spécialisé par le cœur : échéances des pièces validées non annulées (document_echeance du module
/// Document) ; sens E pour les ventes, D pour les achats ; objet = marché de la pièce ; tiers de l'annuaire. Montant signé :
/// négatif pour un avoir (f_signe_reglement, db/306 ; l'échéancier de la pièce reste positif).
/// </summary>
public sealed class SpecialisationReglementBtp : SpecialisationReglement
{
    private const string SqlEcheances = """
        SELECT coalesce(json_agg(json_build_object(
          'id', e.ech_id, 'piece_id', d.ent_id, 'piece', d.ent_numero, 'type', t.tyd_libelle, 'tiers_id', d.ent_tiers_id, 'tiers', p.per_raison_sociale,
          'sens', CASE WHEN f_famille_achat(t.tyd_famille) THEN 'D' ELSE 'E' END, 'date', e.ech_date, 'montant', e.ech_montant * f_signe_reglement(d.ent_id), 'nature', e.ech_nature,
          'objet_id', d.ent_marche_id, 'date_piece', d.ent_date,
          -- Pièce contestée (db/1.32) : paiement refusé par le module.
          'litige', CASE WHEN d.ent_litige_le IS NOT NULL THEN d.ent_litige_motif END,
          -- Paiement direct ou délégation acceptés : payé par le client, réparti sur les échéances dans l'ordre, retenue en dernier (B1226B-N8).
          'prise_en_charge', CASE WHEN pd.accepte IS NULL THEN 0 ELSE least(e.ech_montant, greatest(0, pd.accepte - coalesce((SELECT sum(y.ech_montant) FROM document_echeance y
              WHERE y.ech_ent_id = e.ech_ent_id AND (y.ech_nature = 'RETENUE', y.ech_rang) < (e.ech_nature = 'RETENUE', e.ech_rang)), 0))) END) ORDER BY e.ech_date NULLS LAST, d.ent_id, e.ech_rang), '[]') AS "Value"
        FROM document_echeance e
        JOIN document d ON d.ent_id = e.ech_ent_id
        JOIN type_document t ON t.tyd_id = d.ent_tyd_id
        JOIN statut_document s ON s.std_id = d.ent_std_id
        LEFT JOIN personne p ON p.per_id = d.ent_tiers_id
        LEFT JOIN (SELECT spd_facture_id, spd_montant_accepte AS accepte FROM stt_paiement_direct WHERE spd_etat IN ('ACCEPTEE', 'PARTIELLE', 'TRANSMISE', 'PAYEE')) pd
               ON pd.spd_facture_id = d.ent_id
        WHERE f_document_valable(d.ent_id, FALSE) AND d.ent_tiers_id IS NOT NULL
          AND (@tiers IS NULL OR d.ent_tiers_id = @tiers)
          AND (@sens IS NULL OR (CASE WHEN f_famille_achat(t.tyd_famille) THEN 'D' ELSE 'E' END) = @sens)
          AND (@ids IS NULL OR e.ech_id = ANY(@ids))
          AND (@pieces IS NULL OR d.ent_id = ANY(@pieces))
          AND (@objet IS NULL OR d.ent_marche_id = @objet)
        """;

    private const string SqlTiers = """
        SELECT coalesce(json_agg(json_build_object('id', x.per_id, 'nom', x.nom, 'sens', x.sens) ORDER BY x.nom), '[]') AS "Value"
        FROM (SELECT DISTINCT p.per_id, coalesce(p.per_raison_sociale, '#' || p.per_id) AS nom, CASE WHEN f_famille_achat(t.tyd_famille) THEN 'D' ELSE 'E' END AS sens
              FROM document_echeance e JOIN document d ON d.ent_id = e.ech_ent_id JOIN type_document t ON t.tyd_id = d.ent_tyd_id
              JOIN personne p ON p.per_id = d.ent_tiers_id
              -- Tiers actifs de casquette client, fournisseur ou sous-traitant, même sans échéance (B1226A-M51 : avance reçue
              -- d'un client sans pièce, acompte à pointer plus tard).
              UNION
              SELECT p.per_id, coalesce(p.per_raison_sociale, '#' || p.per_id), s.sens
              FROM personne p JOIN casquette c ON p.per_casquettes @> jsonb_build_array(c.cas_code)
              -- Un client a les deux sens : son encaissement, et le remboursement d'un trop-perçu ou d'un acompte (B1226B-N14).
              CROSS JOIN LATERAL (VALUES (CASE WHEN c.cas_groupes @> '["client"]'::jsonb THEN 'E' END),
                                         (CASE WHEN c.cas_groupes @> '["client"]'::jsonb THEN 'D' END),
                                         (CASE WHEN c.cas_groupes @> '["fournisseur"]'::jsonb OR c.cas_groupes @> '["sous_traitant"]'::jsonb THEN 'D' END)) s(sens)
              WHERE p.per_actif AND s.sens IS NOT NULL) x
        """;

    public override async Task<List<EcheanceSource>> EcheancesAsync(ReglementDbContext db, FiltreEcheances f, CancellationToken ct)
    {
        var json = await db.Database.SqlQueryRaw<string>(SqlEcheances,
            P("tiers", f.TiersId, NpgsqlDbType.Bigint), P("sens", f.Sens, NpgsqlDbType.Text),
            P("ids", f.Ids?.ToArray(), NpgsqlDbType.Array | NpgsqlDbType.Bigint), P("pieces", f.Pieces?.ToArray(), NpgsqlDbType.Array | NpgsqlDbType.Bigint),
            P("objet", f.ObjetId, NpgsqlDbType.Bigint)).FirstAsync(ct);
        return JsonSerializer.Deserialize<List<EcheanceSource>>(json, JsonCalcul.Options) ?? [];
    }

    /// <summary>
    /// État de paiement des pièces des échéances touchées (P19) : T quand toutes les échéances hors retenue de garantie
    /// sont réglées, P quand l'une est pointée, sinon aucun ; statut recalculé (PAYE, PAYE_PARTIEL). Facture reçue par la
    /// plateforme payée par un règlement émis : Paiement transmis (<see cref="StatutsReceptionBtp"/>).
    /// </summary>
    public override async Task ApresPointageAsync(ReglementDbContext db, IReadOnlyCollection<long> echeances, CancellationToken ct)
    {
        if (echeances.Count == 0) return;
        var ids = echeances.Distinct().ToArray();
        await EtatPaiementAsync(db, ids, ct);
        // Facture reçue par la plateforme payée par un règlement émis : Paiement transmis (211, module Facturation électronique, lot 13).
        if (SpecialisationBtp.Http?.HttpContext is { } http)
        {
            var payees = await StatutsReceptionBtp.PiecesPayeesAsync(db, ids, ct);
            if (payees.Count > 0)
            {
                await new StatutsReceptionBtp(http.RequestServices, http.RequestServices.GetRequiredService<ILoggerFactory>().CreateLogger<StatutsReceptionBtp>())
                    .PaiementTransmisAsync(payees, LogiBTP.Socle.Web.Utilisateur.Depuis(http).Code, ct);
            }
        }
    }

    /// <summary>
    /// Reçu d'acompte validé (B1227B-M9) : pointé avec l'encaissement du client quand un seul a pour reste non pointé le
    /// montant exact du reçu ; aucun ou plusieurs : rien n'est fait, le pointage reste à la main. Module Règlements actif.
    /// </summary>
    public static async Task<bool> PointerRecuAsync(DbContext db, long recu, CancellationToken ct)
    {
        var pointees = await db.Database.SqlQuery<long>($"""
            WITH due AS (
                SELECT min(e.ech_id) AS ech_id, sum(e.ech_montant) AS montant, d.ent_tiers_id AS tiers
                FROM document_echeance e JOIN document d ON d.ent_id = e.ech_ent_id
                WHERE e.ech_ent_id = {recu} AND f_module_actif('reglement')
                  AND NOT EXISTS (SELECT 1 FROM pointage p JOIN document_echeance x ON x.ech_id = p.poi_echeance_id WHERE x.ech_ent_id = {recu})
                GROUP BY d.ent_tiers_id HAVING count(*) = 1 AND sum(e.ech_montant) > 0),
            candidats AS (
                SELECT r.reg_id, due.ech_id, due.montant, count(*) OVER () AS nombre
                FROM due JOIN reglement r ON r.reg_tiers_id = due.tiers AND r.reg_sens = 'E'
                WHERE r.reg_montant - coalesce((SELECT sum(p.poi_montant) FROM pointage p WHERE p.poi_reg_id = r.reg_id), 0) = due.montant),
            ecrit AS (
                INSERT INTO pointage (poi_reg_id, poi_echeance_id, poi_montant)
                SELECT reg_id, ech_id, montant FROM candidats WHERE nombre = 1 RETURNING poi_echeance_id)
            SELECT poi_echeance_id AS "Value" FROM ecrit
            """).ToListAsync(ct);
        if (pointees.Count == 0) return false;
        await EtatPaiementAsync(db, [.. pointees], ct);
        return true;
    }

    /// <summary>État de paiement et statut des pièces de ces échéances : pointages, et part payée au sous-traitant par le client (B1226B-N8).</summary>
    public static async Task EtatPaiementAsync(DbContext db, long[] ids, CancellationToken ct)
    {
        if (ids.Length == 0) return;
        await db.Database.ExecuteSqlInterpolatedAsync($"""
            WITH pieces AS (SELECT DISTINCT ech_ent_id AS ent_id FROM document_echeance WHERE ech_id = ANY({ids})),
            etat AS (
                SELECT e.ech_ent_id AS ent_id,
                       bool_and(abs(e.ech_montant * f_signe_reglement(e.ech_ent_id) - coalesce(p.pointe, 0)) <= 0)
                         OR coalesce(max(pd.paye), 0) > 0 AND sum(e.ech_montant) <= sum(coalesce(p.pointe, 0)) + max(pd.paye) AS regle,
                       bool_or(coalesce(p.pointe, 0) <> 0) OR coalesce(max(pd.paye), 0) > 0 AS entame
                FROM document_echeance e
                LEFT JOIN (SELECT poi_echeance_id, sum(poi_montant) AS pointe FROM pointage GROUP BY 1) p ON p.poi_echeance_id = e.ech_id
                LEFT JOIN (SELECT spd_facture_id, spd_montant_accepte AS paye FROM stt_paiement_direct WHERE spd_etat = 'PAYEE') pd ON pd.spd_facture_id = e.ech_ent_id
                WHERE e.ech_ent_id IN (SELECT ent_id FROM pieces) AND e.ech_nature = 'NORMALE'
                GROUP BY 1)
            UPDATE document d SET ent_etat_paiement = CASE WHEN etat.regle THEN 'T' WHEN etat.entame THEN 'P' END
            FROM etat WHERE d.ent_id = etat.ent_id
            """, ct);
        await db.Database.SqlQuery<string>($"""
            SELECT coalesce(f_document_statut(ech_ent_id), '') AS "Value" FROM (SELECT DISTINCT ech_ent_id FROM document_echeance WHERE ech_id = ANY({ids})) x
            """).ToListAsync(ct);
    }

    /// <summary>Paiement d'un sous-traitant dont une pièce bloquante (Kbis, URSSAF dans le paramétrage livré) est en défaut (T1223d, Q7).</summary>
    public override Task<IReadOnlyList<string>> PaiementBloqueAsync(ReglementDbContext db, long tiers, CancellationToken ct) =>
        SpecialisationSousTraitanceBtp.PaiementBloqueAsync(db, SpecialisationBtp.Http?.HttpContext?.RequestServices, tiers, ct);

    /// <summary>Retours validés du fournisseur qui attendent leur avoir (B1226B-M26) : rappelés avant de le payer.</summary>
    public override async Task<IReadOnlyList<string>> AvertissementsPaiementAsync(ReglementDbContext db, long tiers, CancellationToken ct) =>
        await SpecialisationBtp.RetoursEnAttenteAsync(db, tiers, ct) is { Count: > 0 } retours
            ? [$"Retour en cours chez ce fournisseur, avoir attendu : {string.Join(", ", retours)}"] : [];

    public override async Task<List<TiersReglement>> TiersAsync(ReglementDbContext db, CancellationToken ct)
    {
        var json = await db.Database.SqlQueryRaw<string>(SqlTiers).FirstAsync(ct);
        return JsonSerializer.Deserialize<List<TiersReglement>>(json, JsonCalcul.Options) ?? [];
    }
}
