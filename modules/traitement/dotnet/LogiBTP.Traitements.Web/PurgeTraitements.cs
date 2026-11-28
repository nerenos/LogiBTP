using LogiBTP.Socle.Web;
using LogiBTP.Socle.Web.Traitements;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace LogiBTP.Traitements.Web;

/// <summary>
/// Purge nocturne (Q7) : supprime, pour chaque société, les tâches finies depuis plus de
/// <see cref="OptionsModuleTraitement.ConservationJours"/> jours. À chaque passage, interrompt aussi les tâches en cours dont
/// le battement est périmé (instance disparue sans redémarrage de celle-ci).
/// </summary>
public sealed class PurgeTraitements(IMagasinTaches magasin, IOptions<OptionsSocietes> societes, IOptions<OptionsModuleTraitement> options,
    ILogger<PurgeTraitements> journal, TimeProvider horloge) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        if (!options.Value.PurgeActive) return;
        while (!ct.IsCancellationRequested)
        {
            var maintenant = horloge.GetLocalNow();
            try { await Task.Delay(ProchainPassage(maintenant, options.Value.HeurePurge) - maintenant, horloge, ct); }
            catch (OperationCanceledException) { return; }
            await PurgerAsync(ct);
        }
    }

    /// <summary>Prochaine occurrence (strictement future) de l'heure donnée.</summary>
    public static DateTimeOffset ProchainPassage(DateTimeOffset maintenant, int heure)
    {
        var h = Math.Clamp(heure, 0, 23);
        var jour = new DateTimeOffset(maintenant.Year, maintenant.Month, maintenant.Day, h, 0, 0, maintenant.Offset);
        return jour > maintenant ? jour : jour.AddDays(1);
    }

    /// <summary>Un passage sur toutes les bases ; rend le nombre de tâches supprimées.</summary>
    public async Task<int> PurgerAsync(CancellationToken ct)
    {
        var total = 0;
        var maintenant = horloge.GetUtcNow();
        var limite = maintenant - TimeSpan.FromDays(Math.Max(1, options.Value.ConservationJours));
        foreach (var societe in societes.Value.Societes())
        {
            try
            {
                await magasin.InterrompreAsync(societe, maintenant - options.Value.BattementPerime, ct);
                total += await magasin.PurgerAsync(societe, limite, ct);
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                journal.LogWarning(e, "Traitements : purge de la base {Societe} impossible", societe.Libelle);
            }
        }
        return total;
    }
}
