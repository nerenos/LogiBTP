using LogiBTP.Notifications.Web;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Xunit;

namespace LogiBTP.Notifications.Tests;

/// <summary>
/// Marquage « traitée » par élément (campagne T1223c, lot 5) contre la base LOGIBTP_TEST_PG (table du script 008). Tout se
/// passe dans une transaction annulée ; sans variable d'environnement, les cas ne font rien.
/// </summary>
public sealed class MarquageElementBaseTests : IAsyncLifetime
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");
    private const string Alice = "zzntf_alice", Bruno = "zzntf_bruno", Module = "zzntf";

    private NpgsqlConnection _c = null!;
    private NpgsqlTransaction _tx = null!;
    private NotificationDbContext _db = null!;
    private ServiceNotification _service = null!;

    public async Task InitializeAsync()
    {
        if (Connexion is null) return;
        _c = new NpgsqlConnection(Connexion);
        await _c.OpenAsync();
        _tx = await _c.BeginTransactionAsync();
        _db = new NotificationDbContext(new DbContextOptionsBuilder<NotificationDbContext>().UseNpgsql(_c).UseSnakeCaseNamingConvention().Options);
        await _db.Database.UseTransactionAsync(_tx);
        _service = new ServiceNotification(_db, [], [], NullLogger<ServiceNotification>.Instance);
    }

    public async Task DisposeAsync()
    {
        if (Connexion is null) return;
        await _db.DisposeAsync();
        await _tx.RollbackAsync();
        await _c.DisposeAsync();
    }

    private static NouvelleNotification Pour(string utilisateur, string idElement, string typeElement = "note", string module = Module) =>
        new(utilisateur, module, "ESSAI", $"{module} {typeElement} {idElement}", TypeElement: typeElement, IdElement: idElement);

    private async Task<List<NotificationDto>> ATraiterAsync(string compte) =>
        await _service.BoiteAsync(new Utilisateur(compte, "SAISIE"), null, null, 1, 50, default);

    [Fact]
    public async Task Element_traite_pour_tous_les_destinataires_les_autres_intacts()
    {
        if (Connexion is null) return;
        await _service.PublierAsync(
            [Pour(Alice, "12"), Pour(Bruno, "12"), Pour(Alice, "13"), Pour(Alice, "12", typeElement: "document"), Pour(Alice, "12", module: "zzntf2")], default);

        Assert.Equal(2, await _service.MarquerElementTraiteAsync(Module, "note", "12", default));

        Assert.Empty(await ATraiterAsync(Bruno));
        Assert.Equal(["zzntf document 12", "zzntf note 13", "zzntf2 note 12"], (await ATraiterAsync(Alice)).Select(n => n.Titre).Order(StringComparer.Ordinal));
        var traitees = await _db.Notifications.AsNoTracking().Where(n => n.NtfModule == Module && n.NtfTraiteeLe != null).ToListAsync();
        Assert.Equal(2, traitees.Count);
        Assert.All(traitees, n => Assert.Equal(n.NtfTraiteeLe, n.NtfLueLe));

        // Second appel : rien à marquer.
        Assert.Equal(0, await _service.MarquerElementTraiteAsync(Module, "note", "12", default));

        // Limité à un type de notification : les autres types de l'élément restent.
        Assert.Equal(0, await _service.MarquerElementTraiteAsync(Module, "note", "13", default, "AUTRE"));
        Assert.Equal(1, await _service.MarquerElementTraiteAsync(Module, "note", "13", default, "ESSAI"));
    }
}
