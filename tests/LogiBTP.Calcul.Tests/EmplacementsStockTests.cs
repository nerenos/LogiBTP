using LogiBTP.Domaine;
using LogiBTP.Socle.Donnees;
using LogiBTP.Stock.Web;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Emplacements de plusieurs dépôts en un appel (campagne T1223d, U-2), contre la base LOGIBTP_TEST_PG.</summary>
public sealed class EmplacementsStockTests
{
    [Fact]
    public async Task Les_emplacements_de_plusieurs_depots_viennent_en_un_appel()
    {
        if (Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG") is not { Length: > 0 } connexion) return;
        await using var db = new StockDbContext(new DbContextOptionsBuilder<StockDbContext>().UseNpgsql(connexion).UseSnakeCaseNamingConvention().Options);
        await using var tx = await db.Unite().CommencerAsync(default);
        var chantiers = await db.Database.SqlQuery<long>($"SELECT cha_id::bigint AS \"Value\" FROM chantier ORDER BY cha_id LIMIT 2").ToListAsync();
        await db.Emplacements.Where(e => chantiers.Contains(e.EmpLieuId)).ExecuteDeleteAsync();
        await db.Database.ExecuteSqlInterpolatedAsync($"INSERT INTO stk_emplacement (emp_lieu_id, emp_code, emp_niveau) VALUES ({chantiers[1]}, 'ZZ-A', 'ZONE'), ({chantiers[1]}, 'ZZ-B', 'ZONE')");

        var l = await new ServiceStock(db, new LogiBTP.Api.Btp.SpecialisationStockBtp(new Microsoft.AspNetCore.Http.HttpContextAccessor())).EmplacementsLieuxAsync([.. chantiers], default);

        Assert.Equal(chantiers, l.Select(x => x.Lieu));
        Assert.Empty(l[0].Emplacements);
        Assert.Equal(["ZZ-A", "ZZ-B"], l[1].Emplacements.Select(e => e.Code));
    }
}
