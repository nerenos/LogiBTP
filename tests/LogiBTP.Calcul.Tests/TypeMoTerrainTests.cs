using LogiBTP.Api.Btp;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Type de main-d'œuvre proposé au pointage du terrain (usage T1231a, M19).</summary>
public sealed class TypeMoTerrainTests
{
    [Fact]
    public void Service_de_la_tache_puis_de_la_personne_puis_dernier_pointage()
    {
        Assert.Equal(1, TerrainBtp.TypeMoPropose(1, 2, 3));
        Assert.Equal(2, TerrainBtp.TypeMoPropose(null, 2, 3));
        Assert.Equal(3, TerrainBtp.TypeMoPropose(null, null, 3));
    }

    [Fact]
    public void Rien_si_jamais_pointe() => Assert.Null(TerrainBtp.TypeMoPropose(null, null, null));
}
