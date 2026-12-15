using LogiBTP.Api.Btp;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Écart de prix facture / réception : valeur reçue par un lien, bornée à la réception entière.</summary>
public class ValeurLienReceptionTests
{
    [Fact]
    public void Part_de_la_reception()
    {
        Assert.Equal((2465.25m, false), SpecialisationRentabiliteBtp.ValeurLienReception(5.19m, 5.19m, 2465.25m));
        Assert.Equal((1232.625m, false), SpecialisationRentabiliteBtp.ValeurLienReception(2.595m, 5.19m, 2465.25m));
        Assert.Equal((2465.25m, false), SpecialisationRentabiliteBtp.ValeurLienReception(0m, 0m, 2465.25m));
    }

    [Fact]
    public void Quantite_du_lien_hors_de_proportion_bornee_et_signalee()
    {
        // Cas réel (FA240497) : quantité du lien un million de fois celle du BL → −2 465 247 534,75 d'écart de prix.
        Assert.Equal((2465.25m, true), SpecialisationRentabiliteBtp.ValeurLienReception(5190000m, 5.19m, 2465.25m));
        Assert.Equal((-2465.25m, true), SpecialisationRentabiliteBtp.ValeurLienReception(-5190000m, 5.19m, 2465.25m));
    }
}
