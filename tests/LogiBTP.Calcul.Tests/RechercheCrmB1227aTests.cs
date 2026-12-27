using LogiBTP.Api.Btp;
using LogiBTP.Crm.Web;
using LogiBTP.Socle.Donnees;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Recherche des notes du CRM sans tenir compte des accents (campagne B1227A, M9) contre la base LOGIBTP_TEST_PG.</summary>
public class RechercheCrmB1227aTests
{
    [Fact]
    public async Task Note_trouvee_avec_ou_sans_accent()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync(api => api.MapModuleCrm(),
            services => services.AddModuleCrm<SpecialisationCrmBtp>((sp, o) => o.ConfigurerBase(sp).UseSnakeCaseNamingConvention()));
        if (s is null) return;
        var id = await ServeurDocumentsEssai.ScalaireAsync<long>(
            "INSERT INTO crm_note (not_nature, not_objet, not_cree_par) VALUES ('ACTION', 'ZZB1227A Réunion à préparer', 'essai') RETURNING not_id");
        try
        {
            foreach (var recherche in new[] { "zzb1227a reunion a preparer", "ZZB1227A Réunion", "zzb1227a réunïon" })
            {
                var r = await s.ReussirAsync(HttpMethod.Get, $"/api/crm/notes?recherche={Uri.EscapeDataString(recherche)}");
                Assert.Equal(id, Assert.Single(r["notes"]!.AsArray())!["id"]!.GetValue<long>());
            }
        }
        finally { await ServeurDocumentsEssai.ExecuterAsync("DELETE FROM crm_note WHERE not_id = @n", ("n", id)); }
    }
}
