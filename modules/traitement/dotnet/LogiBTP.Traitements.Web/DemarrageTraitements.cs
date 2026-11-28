using LogiBTP.Socle.Web;
using LogiBTP.Socle.Web.Traitements;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace LogiBTP.Traitements.Web;

/// <summary>
/// Reprise au démarrage (Q6, Q9), pour chaque société : les tâches EN_COURS dont le battement est plus ancien que
/// <see cref="OptionsModuleTraitement.BattementPerime"/> passent INTERROMPU (leur instance a disparu) ; celles d'une instance
/// vivante (battement récent) restent. Les EN_ATTENTE ne sont pas touchées : la file de l'exécuteur les reprend. Une base
/// injoignable est notée et n'empêche ni les autres ni le démarrage de l'API.
/// </summary>
public sealed class DemarrageTraitements(IMagasinTaches magasin, IOptions<OptionsSocietes> societes, IOptions<OptionsModuleTraitement> options,
    ILogger<DemarrageTraitements> journal, TimeProvider horloge) : IHostedService
{
    public Task StartAsync(CancellationToken ct) => ReprendreAsync(ct);

    public Task StopAsync(CancellationToken ct) => Task.CompletedTask;

    /// <summary>Un passage sur toutes les bases ; rend le nombre de tâches interrompues.</summary>
    public async Task<int> ReprendreAsync(CancellationToken ct)
    {
        var total = 0;
        var limite = horloge.GetUtcNow() - options.Value.BattementPerime;
        foreach (var societe in societes.Value.Societes())
        {
            try
            {
                var n = await magasin.InterrompreAsync(societe, limite, ct);
                if (n > 0) journal.LogWarning("Traitements : {N} tâche(s) interrompue(s) au démarrage ({Societe})", n, societe.Libelle);
                total += n;
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                journal.LogWarning(e, "Traitements : reprise de la base {Societe} impossible", societe.Libelle);
            }
        }
        return total;
    }
}
