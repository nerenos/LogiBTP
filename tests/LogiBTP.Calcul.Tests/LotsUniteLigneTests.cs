using System.Text.Json;
using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using LogiBTP.Socle;
using LogiBTP.Socle.Donnees;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Lots d'une ligne dans une autre unité que celle du stock (campagne T1223d, S8-4), contre la base LOGIBTP_TEST_PG :
/// 3 palettes de 60 u = 180 u, reste sans lot signalé, dépassement refusé.
/// </summary>
public sealed class LotsUniteLigneTests
{
    [Fact]
    public async Task Les_lots_se_comparent_a_la_quantite_convertie()
    {
        if (Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG") is not { Length: > 0 } connexion) return;
        await using var db = new LogiBtpContext(new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(connexion).UseSnakeCaseNamingConvention().Options);
        await using var tx = await db.Unite().CommencerAsync(default);
        var palette = "[{\"unite\":\"pal\",\"formule\":\"60\"}]";
        var article = (await db.Database.SqlQuery<long>($"""
            INSERT INTO element (ele_bib_id, ele_type, ele_code, ele_libelle_html, ele_gestion, ele_unt_stock, ele_unites, ele_nat_id)
            SELECT (SELECT min(bib_id) FROM bibliotheque), 'ARTICLE', 'ZZLOTPAL', 'Essai palette', 'STOCK', 'u', {palette}::jsonb, nat_id FROM nature_element ORDER BY nat_id LIMIT 1
            RETURNING ele_id AS "Value"
            """).ToListAsync())[0];
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO stk_article_suivi (sas_ele_id, sas_suivi) VALUES ({article}, 'LOT')");
        var type = await db.TypesDocument.AsNoTracking().FirstAsync(t => t.TydCode == TypesDocument.AReception);

        async Task<(List<MessageCalcul> Erreurs, List<MessageCalcul> Avertissements)> ControlerAsync(decimal lot)
        {
            var ligne = new DocumentLigneBtp
            {
                LigId = 1, LigArtId = article, LigCode = "ZZLOTPAL", LigUntCode = "pal", LigQte = 3, LigQteTotale = 3, LigTypePrix = "V",
                LigProprietes = JsonSerializer.SerializeToDocument(new { lots = new[] { new { numero = "L1", quantite = lot } } }),
            };
            List<MessageCalcul> erreurs = [], avertissements = [];
            await MouvementsStockBtp.ControlerLotsAsync(db, [ligne], type, erreurs, default);
            await MouvementsStockBtp.AvertirLotsAsync(db, [ligne], type, avertissements, default);
            return (erreurs, avertissements);
        }

        var juste = await ControlerAsync(180);
        Assert.Empty(juste.Erreurs);
        Assert.Empty(juste.Avertissements);
        var oubli = await ControlerAsync(3);
        Assert.Empty(oubli.Erreurs);
        Assert.Contains("177", Assert.Single(oubli.Avertissements).Message);
        Assert.Single((await ControlerAsync(181)).Erreurs);
    }
}
