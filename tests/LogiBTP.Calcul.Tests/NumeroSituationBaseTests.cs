using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using LogiBTP.Documents;
using LogiBTP.Socle;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Numéro de situation (campagne T1223a, lot 6) contre la base LOGIBTP_TEST_PG, dans une transaction annulée : un brouillon
/// reçoit le numéro suivant des situations valables, un numéro saisi déjà pris par une situation valable est refusé.
/// Sans variable d'environnement (ou sans marché), les cas ne font rien.
/// </summary>
public sealed class NumeroSituationBaseTests
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");

    [Fact]
    public async Task Brouillon_numerote_a_la_validation_et_numero_pris_refuse()
    {
        if (string.IsNullOrEmpty(Connexion)) return;
        await using var c = new NpgsqlConnection(Connexion);
        await c.OpenAsync();
        await using var tx = await c.BeginTransactionAsync();
        var ids = new List<long>();
        await using (var k = new NpgsqlCommand("""
            WITH m AS (SELECT mar_id FROM marche ORDER BY mar_id LIMIT 1),
            d AS (INSERT INTO document (ent_tyd_id, ent_date, ent_std_id, ent_cree_par, ent_verrouille, ent_marche_id, ent_avt_presentation, ent_rang_avancement)
                  SELECT t.tyd_id, DATE '2026-11-30', (SELECT std_id FROM statut_document WHERE std_code NOT IN ('ANNULE', 'REMPLACE') ORDER BY std_id LIMIT 1),
                         'test', v.verrou, m.mar_id, 'C', v.rang
                  FROM type_document t, m, (VALUES (1, TRUE, 1), (2, FALSE, NULL), (3, FALSE, 1)) AS v(o, verrou, rang)
                  WHERE t.tyd_code = 'V_SITUATION' ORDER BY v.o RETURNING ent_id)
            SELECT ent_id FROM d ORDER BY ent_id
            """, c, tx))
        await using (var r = await k.ExecuteReaderAsync())
        {
            while (await r.ReadAsync()) ids.Add(r.GetInt64(0));
        }
        if (ids.Count < 3) return;
        var options = new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(c).UseSnakeCaseNamingConvention().Options;
        await using var db = new LogiBtpContext(options);
        await db.Database.UseTransactionAsync(tx);
        var type = await db.TypesDocument.AsNoTracking().FirstAsync(t => t.TydCode == TypesDocument.VSituation);

        // Brouillon sans numéro : le suivant des situations valables (1 validée → 2).
        await SpecialisationBtp.NumeroterAvancement(db, ids[1], default);
        Assert.Equal(2, await db.Database.SqlQuery<int?>($"SELECT ent_rang_avancement AS \"Value\" FROM document WHERE ent_id = {ids[1]}").FirstAsync());

        // Numéro saisi déjà porté par la situation validée : refusé ; numéro libre : accepté.
        var erreurs = new List<MessageCalcul>();
        var doublon = new DocumentCompletBtp { Document = await db.Documents.AsNoTracking().FirstAsync(x => x.EntId == ids[2]) };
        await SpecialisationBtp.ControlerNumeroSituation(db, doublon, type, erreurs, default);
        Assert.Contains(erreurs, e => e.Code == ErreursAvancement.NumeroSituationPris);
        erreurs.Clear();
        doublon.Document.EntRangAvancement = 5;
        await SpecialisationBtp.ControlerNumeroSituation(db, doublon, type, erreurs, default);
        Assert.Empty(erreurs);
        await tx.RollbackAsync();
    }
}
