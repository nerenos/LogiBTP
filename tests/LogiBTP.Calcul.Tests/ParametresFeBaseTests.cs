using LogiBTP.Api.Btp;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Lectures SQL des écrans de la facturation électronique sur une vraie base (LOGIBTP_TEST_PG, transaction annulée ;
/// sans la variable : rien). T1223d, U-3 : l'option de l'annuaire répondait 500, ses alias n'étant pas ceux des colonnes
/// attendues par la convention snake_case du contexte.
/// </summary>
public sealed class ParametresFeBaseTests
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");

    private static async Task Avec(Func<LogiBtpContext, Task> essai)
    {
        if (string.IsNullOrEmpty(Connexion)) return;
        await using var db = new LogiBtpContext(new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(Connexion).UseSnakeCaseNamingConvention().Options);
        await using var tx = await db.Database.BeginTransactionAsync();
        await essai(db);
        await tx.RollbackAsync();
    }

    [Fact]
    public Task Option_de_l_annuaire_lue_et_enregistree() => Avec(async db =>
    {
        Assert.True((await AnnuaireFeBtp.EnregistrerOptionAsync(db, true, default)).Nuit);
        await db.Database.ExecuteSqlRawAsync("UPDATE facture_electronique_annuaire_option SET fan_dernier_passage = DATE '2026-12-24', fan_dernier_nombre = 12");
        Assert.Equal(new OptionAnnuaireFe(true, new DateOnly(2026, 12, 24), 12), await AnnuaireFeBtp.OptionAsync(db, default));
    });

    [Fact]
    public Task Avertissement_d_un_tiers_lu_en_base() => Avec(async db =>
    {
        var id = (await db.Database.SqlQueryRaw<long>("""
            INSERT INTO personne (per_code, per_niv_code, per_raison_sociale, per_pays, per_fe_type)
            SELECT 'ZZFEBASE', per_niv_code, 'Essai FE', 'FR', 'B2B' FROM personne WHERE per_parent_id IS NULL LIMIT 1 RETURNING per_id AS "Value"
            """).ToListAsync())[0];
        Assert.Equal(AvertissementNonVerifie, await AnnuaireFeBtp.AvertissementDuTiersAsync(db, id, default));
    });

    private const string AvertissementNonVerifie = LogiBTP.Domaine.AvertissementAnnuaireFe.NonVerifie;

    [Fact]
    public Task Factures_a_emettre_avec_leurs_anomalies() => Avec(async db =>
    {
        var ids = await db.Database.SqlQueryRaw<long>("""
            SELECT d.ent_id AS "Value" FROM document d JOIN type_document t ON t.tyd_id = d.ent_tyd_id
            WHERE t.tyd_fe_type_facture IS NOT NULL AND t.tyd_famille = 'V' AND d.ent_verrouille AND f_document_valable(d.ent_id, FALSE)
            ORDER BY d.ent_date, d.ent_id LIMIT 1
            """).ToListAsync();
        if (ids.Count == 0) return;
        await db.Database.ExecuteSqlRawAsync("""
            INSERT INTO document_fe_emission (dfe_ent_id, dfe_etat, dfe_erreur) VALUES (@id, 'ECHEC', 'Essai')
            ON CONFLICT (dfe_ent_id) DO UPDATE SET dfe_etat = 'ECHEC', dfe_erreur = 'Essai', dfe_statut = NULL
            """, new NpgsqlParameter("id", ids[0]));
        var piece = Assert.Single(await FacturesAEmettreFe.LireAsync(db, default), p => p.Id == ids[0]);
        Assert.Equal(("ERREUR", "Essai", true), (piece.Pastille, piece.Erreur, piece.Emettable));
    });
}
