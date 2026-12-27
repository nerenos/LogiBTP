using LogiBTP.Api.Btp;
using LogiBTP.Calendrier.Web;
using LogiBTP.Pointage.Web;
using LogiBTP.Socle.Web;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Pointage (campagne B1225B) : le chef d'équipe ne voit et ne saisit que ses équipiers et lui-même (M27) ; minutes
/// prévues par le calendrier du salarié (M24). Sur une vraie base (LOGIBTP_TEST_PG), transaction annulée.
/// </summary>
public sealed class PointageEquipeTests
{
    [Fact]
    public async Task Chef_d_equipe_limite_a_ses_equipiers_et_minutes_prevues()
    {
        if (ServeurDocumentsEssai.Connexion is null) return;
        await using var db = ServeurDocumentsEssai.Contexte<PointageDbContext>();
        await using var calendriers = ServeurDocumentsEssai.Contexte<CalendrierDbContext>();
        await using var tx = await db.Database.BeginTransactionAsync();
        var u = new Utilisateur($"essai-{Guid.NewGuid():N}"[..20], "BUREAU");
        // Quatre salariés sans équipe ni responsabilité de service ; les trois premiers forment une équipe, le premier la mène.
        var s = await db.Database.SqlQueryRaw<int>("""
            SELECT min(sal_id) AS "Value" FROM salarie WHERE sal_actif AND sal_ind_id IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM equipe_composition WHERE eqc_sal_id = sal_id) AND NOT EXISTS (SELECT 1 FROM service WHERE srv_responsable_id = sal_ind_id)
            GROUP BY sal_ind_id ORDER BY 1 LIMIT 4
            """).ToListAsync();
        Assert.Equal(4, s.Count);
        await db.Database.ExecuteSqlRawAsync("UPDATE individu SET ind_utilisateur = {0} WHERE ind_id = (SELECT sal_ind_id FROM salarie WHERE sal_id = {1})", u.Code, s[0]);
        var equipe = (await db.Database.SqlQueryRaw<int>("INSERT INTO equipe (equ_code, equ_libelle) VALUES ('ZZCHEF', 'Essai chef') RETURNING equ_id AS \"Value\"").ToListAsync())[0];
        for (var i = 0; i < 3; i++)
            await db.Database.ExecuteSqlRawAsync("""
                INSERT INTO equipe_composition (eqc_equ_id, eqc_sal_id, eqc_du, eqc_chef, eqc_type, eqc_ressource) VALUES ({0}, {1}, current_date, {2}, 'SALARIE', {3})
                """, equipe, s[i], i == 0, s[i].ToString());
        await using var fournisseur = new ServiceCollection().AddSingleton(new ServiceCalendrier(calendriers, new SpecialisationCalendrierBtp())).BuildServiceProvider();
        var specialisation = new SpecialisationPointageBtp(new HttpContextAccessor { HttpContext = new DefaultHttpContext { RequestServices = fournisseur } });

        Assert.Equal([s[0], s[1], s[2]], (await specialisation.SaisissablesAsync(db, u, s, default)).Order());
        Assert.True(await specialisation.PeutSaisirAsync(db, u, s[1], default));
        Assert.False(await specialisation.PeutSaisirAsync(db, u, s[3], default));

        var lundi = new DateOnly(2026, 11, 16);
        var prevues = await specialisation.MinutesPrevuesAsync(db, s, lundi, default);
        var jours = await specialisation.JoursTravaillesAsync(db, s, lundi, default);
        Assert.All(s, x =>
        {
            Assert.NotEmpty(jours[x]);
            if (prevues.TryGetValue(x, out var p)) { Assert.Equal(p.Keys.Order(), jours[x]); Assert.All(p.Values, m => Assert.True(m > 0)); }
        });
    }
}
