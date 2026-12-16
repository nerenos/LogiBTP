using LogiBTP.Api.Btp;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Réception facturée : faits découpés par facture qui la reprend (affichage), la ligne entière toujours au total.</summary>
public class RepartitionFactureTests
{
    [Fact]
    public void Reception_entierement_facturee_par_une_facture()
    {
        // Cas réel (BR160637 → FA160789) : 0,386 t, 223,88 €, lien de 0,386 t.
        var r = SpecialisationRentabiliteBtp.RepartirParFacture(223.88m, 0.386m, [(45461, 0.386m)]);
        Assert.Equal([(45461L, 223.88m, 0.386m)], r.Select(x => (x.Facture!.Value, x.Ht, x.Qte)));
    }

    [Fact]
    public void Deux_factures_partielles_et_reste_non_facture()
    {
        var r = SpecialisationRentabiliteBtp.RepartirParFacture(100m, 10m, [(1, 3m), (2, 5m)]);
        Assert.Equal([((long?)1, 30m, 3m), (2, 50m, 5m), (null, 20m, 2m)], r);
        Assert.Equal(100m, r.Sum(x => x.Ht));
    }

    [Fact]
    public void Liens_plus_forts_que_la_reception_bornes_a_la_ligne()
    {
        var r = SpecialisationRentabiliteBtp.RepartirParFacture(100m, 10m, [(1, 8m), (2, 8m)]);
        Assert.Equal([((long?)1, 80m, 8m), (2, 20m, 2m)], r);
    }

    [Fact]
    public void Sans_facture_une_seule_part_entiere()
    {
        Assert.Equal([((long?)null, 50m, 4m)], SpecialisationRentabiliteBtp.RepartirParFacture(50m, 4m, []));
    }
}
