using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Copie restée en brouillon (campagne T1223a, lot 14, Q20) contre la base LOGIBTP_TEST_PG, dans une transaction
/// annulée : devis brouillon du même tiers et du même projet, montant HT à ± 5 %. Sans variable ni tiers : rien.
/// </summary>
public sealed class CopieEnBrouillonBaseTests
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");

    [Fact]
    public async Task Devis_voisin_en_brouillon_signale_autres_ecartes()
    {
        if (string.IsNullOrEmpty(Connexion)) return;
        await using var c = new NpgsqlConnection(Connexion);
        await c.OpenAsync();
        await using var tx = await c.BeginTransactionAsync();
        var ids = new List<long>();
        await using (var k = new NpgsqlCommand("""
            WITH p AS (SELECT per_id FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1),
            d AS (INSERT INTO document (ent_tyd_id, ent_numero, ent_date, ent_std_id, ent_cree_par, ent_verrouille, ent_tiers_id, ent_total_ht)
                  SELECT t.tyd_id, v.numero, DATE '2026-12-01', (SELECT std_id FROM statut_document WHERE std_code NOT IN ('ANNULE', 'REMPLACE') ORDER BY std_id LIMIT 1),
                         'test', v.verrou, CASE WHEN v.autre THEN NULL ELSE p.per_id END, v.ht
                  FROM type_document t, p, (VALUES (1, 'ZZCOP-A', FALSE, 1000, FALSE), (2, 'ZZCOP-B', FALSE, 1040, FALSE), (3, 'ZZCOP-C', FALSE, 1200, FALSE),
                                                   (4, 'ZZCOP-D', TRUE, 1000, FALSE), (5, 'ZZCOP-E', FALSE, 1000, TRUE)) AS v(o, numero, verrou, ht, autre)
                  WHERE t.tyd_code = 'V_DEVIS' ORDER BY v.o RETURNING ent_id)
            SELECT ent_id FROM d ORDER BY ent_id
            """, c, tx))
        await using (var r = await k.ExecuteReaderAsync())
        {
            while (await r.ReadAsync()) ids.Add(r.GetInt64(0));
        }
        if (ids.Count < 5) return;
        await using var db = new LogiBtpContext(new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(c).UseSnakeCaseNamingConvention().Options);
        await db.Database.UseTransactionAsync(tx);
        var type = await db.TypesDocument.AsNoTracking().FirstAsync(t => t.TydCode == TypesDocument.VDevis);
        var devis = await db.Documents.AsNoTracking().FirstAsync(x => x.EntId == ids[0]);
        // B : 4 % d'écart → signalé ; C : 20 % ; D : validé ; E : autre tiers → écartés.
        Assert.Equal(["ZZCOP-B"], await SpecialisationBtp.CopiesEnBrouillonAsync(db, devis, type, default));
        await tx.RollbackAsync();
    }
}
