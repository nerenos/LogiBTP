using LogiBTP.Api.Btp;
using LogiBTP.Droits.Web;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Traitements longs, branchement du cœur (plans/traitements-longs.md, lot 8) : routes de suivi déclarées (droits, écritures).</summary>
public class TraitementsBtpTests
{
    [Theory]
    [InlineData("/api/traitements")]
    [InlineData("/api/traitements/{id:guid}")]
    [InlineData("/api/traitements/{id:guid}/arreter")]
    [InlineData("/api/traitements/{id:guid}/relancer")]
    public void Routes_de_suivi_declarees_en_session(string gabarit)
    {
        var droit = RoutesDroits.Trouver(new SpecialisationDroitsBtp().Routes, gabarit);
        Assert.NotNull(droit);
        Assert.Equal(ModeRoute.Session, droit!.Mode);
    }

    [Fact]
    public void Arret_et_relance_declares_en_action_aux_ecritures()
    {
        foreach (var fin in new[] { "arreter", "relancer" })
        {
            var r = Assert.Single(EcrituresBtp.Routes, x => x.Prefixe == $"/api/traitements/{{id}}/{fin}");
            Assert.Equal(LogiBTP.Socle.TypesEcriture.Action, r.Type);
        }
    }
}
