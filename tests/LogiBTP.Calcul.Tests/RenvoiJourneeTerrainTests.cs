using LogiBTP.Api.Btp;
using LogiBTP.Pointage.Web;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Renvoi de la même journée du terrain (B1225B, B1) : la ligne déjà enregistrée n'est pas recréée.</summary>
public class RenvoiJourneeTerrainTests
{
    private static readonly DateTimeOffset Maintenant = new(2026, 12, 24, 10, 0, 0, TimeSpan.Zero);

    private static PointageEntite Existant(long id, string par = "chef", int minutes = 480, double ilYaSecondes = 5) => new()
    {
        PoiId = id, PoiChaId = 3, PoiTypeMo = 1, PoiMinutes = (short)minutes, PoiTacId = 108, PoiSaisiPar = par,
        PoiSaisiLe = Maintenant.AddSeconds(-ilYaSecondes),
    };

    private static LigneTerrain Ligne(int minutes = 480) => new(null, 108, 3, null, 1, null, minutes, null, "Livraison en retard", null);

    [Fact]
    public void Second_envoi_identique_ignore()
    {
        var j = new JourneeTerrain(new DateOnly(2026, 12, 24), [Ligne()], []);
        Assert.Empty(TerrainBtp.SansRenvois(j, [Existant(1)], "chef", Maintenant).Lignes);
    }

    [Fact]
    public void Ligne_differente_autre_compte_pointage_connu_ou_ancien_gardes()
    {
        var j = new JourneeTerrain(new DateOnly(2026, 12, 24), [Ligne()], []);
        Assert.Single(TerrainBtp.SansRenvois(j with { Lignes = [Ligne(420)] }, [Existant(1)], "chef", Maintenant).Lignes);
        Assert.Single(TerrainBtp.SansRenvois(j, [Existant(1, par: "autre")], "chef", Maintenant).Lignes);
        Assert.Single(TerrainBtp.SansRenvois(j with { Connus = [1] }, [Existant(1)], "chef", Maintenant).Lignes);
        Assert.Single(TerrainBtp.SansRenvois(j, [Existant(1, ilYaSecondes: 600)], "chef", Maintenant).Lignes);
    }

    [Fact]
    public void Deux_lignes_identiques_voulues_une_seule_deja_recue()
    {
        var j = new JourneeTerrain(new DateOnly(2026, 12, 24), [Ligne(), Ligne()], []);
        Assert.Single(TerrainBtp.SansRenvois(j, [Existant(1)], "chef", Maintenant).Lignes);
    }
}
