using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Contrôle de facturation électronique d'une pièce incomplète (campagne T1223a, lot 14, Q26) contre la base
/// LOGIBTP_TEST_PG, dans une transaction annulée : facture sans tiers, sans numéro ni ligne → anomalies, jamais d'erreur.
/// </summary>
public sealed class ControleFePieceVideTests
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");

    [Theory]
    [InlineData("vide")]
    [InlineData("marche")]
    [InlineData("ligne_sans_tva")]
    [InlineData("ligne_sans_prix")]
    public async Task Facture_incomplete_donne_des_anomalies_sans_erreur(string variante)
    {
        if (string.IsNullOrEmpty(Connexion)) return;
        await using var c = new NpgsqlConnection(Connexion);
        await c.OpenAsync();
        await using var tx = await c.BeginTransactionAsync();
        long id;
        await using (var k = new NpgsqlCommand("""
            INSERT INTO document (ent_tyd_id, ent_date, ent_std_id, ent_cree_par, ent_verrouille, ent_marche_id)
            SELECT t.tyd_id, DATE '2026-12-01', (SELECT std_id FROM statut_document ORDER BY std_id LIMIT 1), 'test', FALSE,
                   CASE WHEN @v = 'marche' THEN (SELECT mar_id FROM marche ORDER BY mar_id LIMIT 1) END
            FROM type_document t WHERE t.tyd_code = 'V_FACTURE' RETURNING ent_id
            """, c, tx))
        {
            k.Parameters.AddWithValue("v", variante);
            id = (long)(await k.ExecuteScalarAsync())!;
        }
        if (variante.StartsWith("ligne"))
        {
            await using var k = new NpgsqlCommand("""
                INSERT INTO document_ligne (lig_ent_id, lig_ordre, lig_tyl_id, lig_libelle_html, lig_qte, lig_qte_vendue, lig_pv, lig_montant_ht, lig_type_prix)
                VALUES (@d, 1, 3, 'Travaux', 1, 1, CASE WHEN @v = 'ligne_sans_prix' THEN NULL ELSE 10 END, CASE WHEN @v = 'ligne_sans_prix' THEN NULL ELSE 10 END, 'V')
                """, c, tx);
            k.Parameters.AddWithValue("d", id);
            k.Parameters.AddWithValue("v", variante);
            await k.ExecuteNonQueryAsync();
        }
        await using var db = new LogiBtpContext(new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(c).UseSnakeCaseNamingConvention().Options);
        await db.Database.UseTransactionAsync(tx);
        var r = await EmissionFactureBtp.ControleAsync(db, id, default);
        Assert.True(r.Applicable);
        Assert.NotEmpty(r.Completude.Concat(r.Emission));
        Assert.Contains(r.Emission, x => x.Regle == EcartsEmissionFe.TiersAbsent);
        await tx.RollbackAsync();
    }
}
