using LogiBTP.Reglements.Web;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Reglements.Tests;

/// <summary>Refus du paiement d'une pièce en litige (T1231a, M8) : nouveau règlement (aucun pointage enregistré à relire).</summary>
public class PaiementLitigeTests
{
    private static Task ControlerAsync(string? litige, decimal montant)
    {
        var db = new ReglementDbContext(new DbContextOptionsBuilder<ReglementDbContext>().UseNpgsql("Host=inutilise").Options);
        var echeance = new EcheanceSource(1, 10, "FF-1", "Facture fournisseur", 3, "Tiers", "D", null, montant, "NORMALE", null, Litige: litige);
        return new ServiceReglement(db, new SpecialisationReglement()).ControlerLitigesAsync(
            [new PointageSaisi(1, montant)], new Dictionary<long, EcheanceSource> { [1] = echeance }, null, default);
    }

    [Fact]
    public async Task Piece_en_litige_non_payable()
    {
        var e = await Assert.ThrowsAsync<ExceptionMetier>(() => ControlerAsync("Quantités fausses", 100));
        Assert.Equal(ErreursReglement.FactureEnLitige, e.Code);
        Assert.Contains("FF-1 en litige (Quantités fausses)", e.Message);
    }

    [Fact]
    public async Task Litige_leve_paiement_permis() => await ControlerAsync(null, 100);

    [Fact]
    public async Task Avoir_de_la_piece_pointable() => await ControlerAsync("Quantités fausses", -100);
}
