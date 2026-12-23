using LogiBTP.Api.Btp;
using LogiBTP.Stock;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Refus de la gestion du stock (campagne T1223a, lots 5 et 9) : code du module, règle du cœur dans le message.</summary>
public sealed class RefusStockTests
{
    [Fact]
    public void Refus_du_magasin_nomme_les_magasiniers()
    {
        var e = SpecialisationStockBtp.Refus();
        Assert.Equal((403, ErreurStock.GestionRefusee), (e.Statut, e.Code));
        Assert.Contains(SpecialisationStockBtp.QuiGere, e.Message);
        Assert.Contains("Logistique", e.Message);
    }
}
