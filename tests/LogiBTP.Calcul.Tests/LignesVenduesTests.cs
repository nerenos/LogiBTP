using LogiBTP.Api.Btp;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Lignes vendues des avertissements de gestion (campagne T1223d, D11) : l'option d'une tranche vaut pour son contenu.</summary>
public class LignesVenduesTests
{
    private static DocumentLigneBtp L(long id, short type, long? parent = null, string? prix = "V") =>
        new() { LigId = id, LigTylId = type, LigParentId = parent, LigTypePrix = prix! };

    [Fact]
    public void Tranche_en_option_et_composantes_ecartees()
    {
        DocumentLigneBtp[] lignes =
        [
            L(1, TL.Titre), L(2, TL.Element, 1),
            L(3, TL.Titre, prix: "O"), L(4, TL.Titre, 3), L(5, TL.Element, 4), // option portée par la tranche de tête
            L(6, TL.Ouvrage), L(7, TL.Element, 6), // composante
            L(8, TL.Element, prix: "O"),
        ];
        Assert.Equal([2L, 6L], SpecialisationBtp.LignesVendues(lignes).Select(l => l.LigId));
    }
}
