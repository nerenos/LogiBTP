using LogiBTP.Api.Btp;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Quantité d'un lien de lignes repris, recalculée depuis ses deux lignes (TRACABILITE.QUANTITE de MDE ignorée).</summary>
public class QuantiteLienRepriseTests
{
    [Fact]
    public void Meme_unite_quantite_de_la_cible_bornee_a_l_origine()
    {
        // Cas réel FA240497 : BL et facture de 5,19 t ; MDE donnait 5 190 000 au lien.
        Assert.Equal(5.19m, UnitesLignesBtp.QuantiteLien(5.19m, "t", 5.19m, "T", null));
        Assert.Equal(2m, UnitesLignesBtp.QuantiteLien(5.19m, "t", 2m, "t", null));
        Assert.Equal(5m, UnitesLignesBtp.QuantiteLien(5m, "u", 10m, "u", null));
        Assert.Equal(-5m, UnitesLignesBtp.QuantiteLien(5m, "u", -10m, "u", null));
        Assert.Equal(3m, UnitesLignesBtp.QuantiteLien(0m, "u", 3m, "u", null));
    }

    [Fact]
    public void Unites_differentes_conversion_de_l_article_sinon_rien()
    {
        // Facture en kg d'un BL en t : 1 kg = 0,001 t.
        Assert.Equal(5.19m, UnitesLignesBtp.QuantiteLien(5.19m, "t", 5190m, "kg", 0.001m));
        Assert.Null(UnitesLignesBtp.QuantiteLien(5.19m, "t", 5190m, "kg", null));
    }
}
