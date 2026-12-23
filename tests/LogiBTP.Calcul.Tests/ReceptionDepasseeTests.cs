using LogiBTP.Api.Btp;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Réception au-delà de la commande (campagne T1223a, lot 11, Q18) : avertissement non bloquant.</summary>
public sealed class ReceptionDepasseeTests
{
    private static DocumentLigneBtp Ligne(long id, decimal qte) => new() { LigId = id, LigNumerotation = id.ToString(), LigQteVendue = qte };
    private static ResteLigne Reste(long id, long source, decimal parent, decimal autres = 0, decimal brouillons = 0) =>
        new(id, source, "RECEPTION", parent, autres, brouillons, 0, 0, 0);

    [Fact]
    public void Reception_de_120_pour_40_commandes_avertit_de_80()
    {
        var restes = new RestesDocument(0, 0, [Reste(1, 10, 40)]);
        var m = Assert.Single(SpecialisationBtp.ReceptionDepassee(restes, [Ligne(1, 120)], new HashSet<long> { 10 }));
        Assert.Equal((1L, AvertissementsGestion.ReceptionDepassee), (m.LigId, m.Code));
        Assert.Contains("120 reçu(s) pour 40", m.Message);
        Assert.Contains("80 de plus", m.Message);
    }

    [Fact]
    public void Reception_partielle_seuil_brouillons_et_source_hors_commande_n_avertissent_pas()
    {
        var commandes = new HashSet<long> { 10 };
        // 30 déjà reçus (validés) + 10 : juste la commande.
        Assert.Empty(SpecialisationBtp.ReceptionDepassee(new(0, 0, [Reste(1, 10, 40, 30)]), [Ligne(1, 10)], commandes));
        // Brouillon d'une autre réception : pas compté.
        Assert.Empty(SpecialisationBtp.ReceptionDepassee(new(0, 0, [Reste(1, 10, 40, 30, 30)]), [Ligne(1, 40)], commandes));
        // 2 de plus pour un seuil de 5 % de 100 : toléré ; 6 de plus : signalé.
        Assert.Empty(SpecialisationBtp.ReceptionDepassee(new(5, 0, [Reste(1, 10, 100)]), [Ligne(1, 102)], commandes));
        Assert.Single(SpecialisationBtp.ReceptionDepassee(new(5, 0, [Reste(1, 10, 100)]), [Ligne(1, 106)], commandes));
        // Facture reprise d'une réception (source hors commande) : rien.
        Assert.Empty(SpecialisationBtp.ReceptionDepassee(new(0, 0, [Reste(1, 11, 40)]), [Ligne(1, 120)], commandes));
    }

    /// <summary>Mêmes cas que la fenêtre Transformer (client/test/reception-achat.test.js, excedentReception).</summary>
    [Fact]
    public void Excedent_identique_a_la_fenetre_Transformer()
    {
        var commandes = new HashSet<long> { 10 };
        var m = Assert.Single(SpecialisationBtp.ReceptionDepassee(new(0, 0, [Reste(1, 10, 10, 40, 30)]), [Ligne(1, 120)], commandes));
        Assert.Contains("120 de plus", m.Message);
        Assert.Single(SpecialisationBtp.ReceptionDepassee(new(0, 0, [Reste(1, 10, 10, 40, 30)]), [Ligne(1, 10)], commandes));
    }
}
