using LogiBTP.Api.Btp;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Budget d'une composante d'ouvrage : montant pour une unité du parent porté au total par les quantités englobantes.</summary>
public class FacteurComposanteTests
{
    [Fact]
    public void Composante_portee_par_la_quantite_totale_du_parent()
    {
        // Cas réel (commande D155646, ligne « Engins ») : quantité 1, quantité totale 184,566, PA 15,05 → 2 777,72.
        var f = SpecialisationRentabiliteBtp.FacteurComposante(184.566m, 1m);
        Assert.Equal(184.566m, f);
        Assert.Equal(2777.7183m, decimal.Round(15.05m * f, 4));
        Assert.Equal(2m, SpecialisationRentabiliteBtp.FacteurComposante(6m, 3m));
        Assert.Equal(1m, SpecialisationRentabiliteBtp.FacteurComposante(5m, 0m));
    }
}
