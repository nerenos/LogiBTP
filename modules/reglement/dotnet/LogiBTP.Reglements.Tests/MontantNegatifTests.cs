using LogiBTP.Reglements.Web;
using Xunit;

namespace LogiBTP.Reglements.Tests;

/// <summary>Règlement à montant négatif (T1225a, Q4) : admis seulement pour rembourser un avoir pointé.</summary>
public class MontantNegatifTests
{
    private static ReglementSaisi Saisi(decimal montant, params PointageSaisi[] pointages) =>
        new(1, "E", new DateOnly(2026, 12, 25), "VIR", montant, null, null, [.. pointages]);

    [Fact]
    public void Negatif_sans_pointage_refuse() => Assert.False(ServiceReglement.MontantAdmis(Saisi(-10)));

    [Fact]
    public void Negatif_qui_pointe_un_avoir_admis() => Assert.True(ServiceReglement.MontantAdmis(Saisi(-10, new PointageSaisi(5, -10))));

    [Fact]
    public void Positif_admis() => Assert.True(ServiceReglement.MontantAdmis(Saisi(10)));
}
