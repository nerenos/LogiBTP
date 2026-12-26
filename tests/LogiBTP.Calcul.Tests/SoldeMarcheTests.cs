using LogiBTP.Api.Btp;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Facture du solde d'un marché : écart d'arrondi de TVA absorbé (campagne B1226A, M47, Q6).</summary>
public class SoldeMarcheTests
{
    [Fact]
    public void Deux_centimes_de_trop_sont_deduits() => Assert.Equal(-0.02m, SoldeMarche.Ecart(19854.64m, 15000m, 4854.66m));

    [Fact]
    public void Centime_manquant_ajoute() => Assert.Equal(0.01m, SoldeMarche.Ecart(1200m, 600m, 599.99m));

    [Fact]
    public void Sans_ecart_ou_ecart_trop_grand_rien()
    {
        Assert.Null(SoldeMarche.Ecart(1200m, 600m, 600m));
        Assert.Null(SoldeMarche.Ecart(1200m, 600m, 500m));
    }
}
