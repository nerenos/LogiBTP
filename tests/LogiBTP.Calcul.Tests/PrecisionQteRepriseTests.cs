using LogiBTP.Api.Reprise;
using LogiBTP.Documents;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Décimales des quantités reprises : celles demandées (MDE : 3), relevées à celles de la source quand elle en a plus
/// (BR160637 / FA160789 : 0,38552 t arrondi à 0,386 ajoutait un écart de reprise de −0,28 € au BL et à la facture).
/// </summary>
public class PrecisionQteRepriseTests
{
    private static LignePiece Ligne(decimal? qte, short precision = 2) => new() { Cle = "1", Type = TL.Element, Qte = qte, PrecisionQte = precision };

    [Theory]
    [InlineData("0.38552", (short)3, (short)5)]
    [InlineData("12.5", (short)3, (short)3)]
    [InlineData("1.1234567", (short)3, (short)6)]
    public void Decimales_demandees_relevees_a_celles_de_la_source(string qte, short demandees, short attendues) =>
        Assert.Equal(attendues, PiecesReprise.PrecisionQte(Ligne(decimal.Parse(qte, System.Globalization.CultureInfo.InvariantCulture)), demandees));

    [Fact]
    public void Sans_decimales_demandees_celles_de_la_ligne() => Assert.Equal((short)4, PiecesReprise.PrecisionQte(Ligne(1.5m, 4), null));
}
