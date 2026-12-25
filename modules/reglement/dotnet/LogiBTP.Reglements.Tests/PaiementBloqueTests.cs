using LogiBTP.Reglements.Web;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Reglements.Tests;

/// <summary>Paiement d'un tiers bloqué par l'application (T1223d, plan 3, lot 1) : refus, forçage avec motif et droit FORCER.</summary>
public class PaiementBloqueTests
{
    private const long Bloque = 7;

    private sealed class Specialisation : SpecialisationReglement
    {
        public override Task<IReadOnlyList<string>> PaiementBloqueAsync(ReglementDbContext db, long tiers, CancellationToken ct) =>
            Task.FromResult<IReadOnlyList<string>>(tiers == Bloque ? ["Pièce A manquante", "Pièce B expirée"] : []);
    }

    private sealed class DroitsFixes(bool forcer) : IDroits
    {
        public Task<string?> PorteeAsync(Utilisateur u, string noeud, string action, CancellationToken ct) =>
            Task.FromResult(forcer && noeud == "reglement" && action == ActionsDroits.Forcer ? "TOUT" : null);

        public Task<IReadOnlyList<ProfilDroits>> ProfilsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<ProfilDroits>>([]);
    }

    private static readonly Utilisateur U = new("marie", "SAISIE");

    // Contexte sans base : le contrôle ne lit que la spécialisation et les droits.
    private static ServiceReglement Service(bool forcer) =>
        new(new ReglementDbContext(new DbContextOptionsBuilder<ReglementDbContext>().Options), new Specialisation(), new DroitsFixes(forcer));

    [Fact]
    public async Task Rien_ne_bloque_un_tiers_sans_motif()
    {
        Assert.Null(await Service(false).ControlerPaiementAsync(8, "inutile", U, default));
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task Sans_motif_le_paiement_est_refuse_et_dit_s_il_est_forcable(bool forcer)
    {
        var e = await Assert.ThrowsAsync<ExceptionMetier>(() => Service(forcer).ControlerPaiementAsync(Bloque, " ", U, default));
        Assert.Equal(ErreursReglement.PaiementBloque, e.Code);
        Assert.Contains("Pièce A manquante ; Pièce B expirée", e.Message);
        Assert.Equal(forcer, (bool)e.Details!.GetType().GetProperty("forcable")!.GetValue(e.Details)!);
    }

    [Fact]
    public async Task Avec_motif_seul_le_droit_FORCER_passe()
    {
        var e = await Assert.ThrowsAsync<ExceptionMetier>(() => Service(false).ControlerPaiementAsync(Bloque, "Accord du gérant", U, default));
        Assert.Equal(403, e.Statut);
        Assert.Equal("Accord du gérant", await Service(true).ControlerPaiementAsync(Bloque, " Accord du gérant ", U, default));
    }
}
