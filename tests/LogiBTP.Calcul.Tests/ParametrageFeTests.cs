using LogiBTP.Api.Btp;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Paramétrage de la facturation électronique (<see cref="ParametrageFeBtp"/>) sur la base jetable (LOGIBTP_TEST_PG_JETABLE),
/// dans une transaction annulée : signal, code BT-3 d'un type de pièce, nature d'une nature d'article, valeurs refusées ;
/// codes BT-3 permis identiques à la contrainte ck_tyd_fe_type_facture (db/299).
/// </summary>
[Collection(EnvoiFactureBtpTests.CollectionBase)]
public class ParametrageFeTests
{
    [Fact]
    public async Task Signal_type_et_nature_enregistres_valeurs_hors_liste_refusees()
    {
        var connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG_JETABLE");
        if (string.IsNullOrEmpty(connexion)) return;
        await using var c = new NpgsqlConnection(connexion);
        await c.OpenAsync();
        await using var tx = await c.BeginTransactionAsync();
        var options = new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(c).UseSnakeCaseNamingConvention().Options;
        await using var db = new LogiBtpContext(options);
        await db.Database.UseTransactionAsync(tx);

        var p = await ParametrageFeBtp.LireAsync(db, default);
        Assert.Contains(p.Types, t => t.Code == "V_FACTURE" && t.TypeFacture == "380");
        Assert.DoesNotContain(p.Types, t => t.Code.StartsWith("A_", StringComparison.Ordinal));

        p = await ParametrageFeBtp.EnregistrerSignalAsync(db, "RECUE", new("URGENT", false), default);
        Assert.Contains(p.Signaux, s => s.Code == "RECUE" && s.Niveau == "URGENT" && !s.Actif);
        p = await ParametrageFeBtp.EnregistrerTypeAsync(db, "V_FACTURE", new("389"), default);
        Assert.Contains(p.Types, t => t.Code == "V_FACTURE" && t.TypeFacture == "389");
        p = await ParametrageFeBtp.EnregistrerTypeAsync(db, "V_FACTURE", new(" "), default);
        Assert.Contains(p.Types, t => t.Code == "V_FACTURE" && t.TypeFacture == null);
        var nature = p.Natures[0];
        p = await ParametrageFeBtp.EnregistrerNatureAsync(db, nature.Id, new(nature.Nature == "B" ? "S" : "B"), default);
        Assert.NotEqual(nature.Nature, p.Natures.Single(n => n.Id == nature.Id).Nature);
        p = await ParametrageFeBtp.EnregistrerNatureAsync(db, nature.Id, new(null), default);
        Assert.Null(p.Natures.Single(n => n.Id == nature.Id).Nature);

        Assert.Equal(422, (await Assert.ThrowsAsync<ExceptionMetier>(() => ParametrageFeBtp.EnregistrerTypeAsync(db, "V_FACTURE", new("999"), default))).Statut);
        Assert.Equal(422, (await Assert.ThrowsAsync<ExceptionMetier>(() => ParametrageFeBtp.EnregistrerNatureAsync(db, nature.Id, new("M"), default))).Statut);
        Assert.Equal(422, (await Assert.ThrowsAsync<ExceptionMetier>(() => ParametrageFeBtp.EnregistrerSignalAsync(db, "RECUE", new("FORT", true), default))).Statut);
        Assert.Equal(404, (await Assert.ThrowsAsync<ExceptionMetier>(() => ParametrageFeBtp.EnregistrerTypeAsync(db, "A_COMMANDE", new("380"), default))).Statut);

        // Codes permis = contrainte de la base.
        var contrainte = await db.Database.SqlQueryRaw<string>(
            "SELECT pg_get_constraintdef(oid) AS \"Value\" FROM pg_constraint WHERE conname = 'ck_tyd_fe_type_facture'").SingleAsync();
        var codes = System.Text.RegularExpressions.Regex.Matches(contrainte, "'(\\d{3})'").Select(m => m.Groups[1].Value).ToHashSet();
        Assert.True(codes.SetEquals(ParametrageFeBtp.TypesFacture));
        await tx.RollbackAsync();
    }
}
