using System.Collections.Concurrent;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace LogiBTP.Socle.Web.Traitements;

/// <summary>
/// Exécuteur des traitements longs (sur le modèle des planificateurs par base) : à chaque réveil, pour chaque société,
/// prend les tâches en attente (le magasin applique le plafond par base et l'exclusion des identiques, D3 ; l'exécuteur le
/// plafond global, Q3) et les exécute en parallèle dans une portée de la société avec le délai de commandes du traitement
/// (Q19). À la prise : module facultatif actif (Q16), droits du demandeur réévalués (Q13). L'état est écrit par le magasin
/// (connexion propre, hors de la transaction du traitement) ; l'arrêt est coopératif (colonne lue au battement, Q8) et
/// l'arrêt de l'API annule les traitements en cours, laissés EN_COURS (INTERROMPU au démarrage suivant, lot 6).
/// </summary>
public class ExecuteurTraitements(IServiceProvider services, IMagasinTaches magasin, RegistreTraitements registre, DiffusionTraitements diffusion,
    IOptions<OptionsTraitements> options, IOptions<OptionsSocietes> societes, ILogger<ExecuteurTraitements> journal, TimeProvider horloge) : BackgroundService
{
    private readonly string instance = $"{Environment.MachineName}:{Environment.ProcessId}:{Guid.NewGuid():N}";
    private readonly SemaphoreSlim reveil = new(0, 1);
    private readonly ConcurrentDictionary<Guid, Task> enCours = new();
    private int actives;

    /// <summary>Nombre de tâches en cours d'exécution dans ce processus.</summary>
    public int Actives => Volatile.Read(ref actives);

    /// <summary>Réveille l'exécuteur (nouvelle tâche en attente) sans attendre l'intervalle.</summary>
    public void Reveiller()
    {
        try { reveil.Release(); } catch (SemaphoreFullException) { }
    }

    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        if (!options.Value.Actif)
        {
            journal.LogInformation("Exécuteur des traitements désactivé (Traitements:Actif)");
            return;
        }
        while (!ct.IsCancellationRequested)
        {
            await PasserAsync(ct);
            using var delai = CancellationTokenSource.CreateLinkedTokenSource(ct);
            delai.CancelAfter(options.Value.IntervallePrise);
            try { await reveil.WaitAsync(delai.Token); }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested) { /* intervalle écoulé */ }
            catch (OperationCanceledException) { break; }
        }
        await AttendreFinAsync();
    }

    /// <summary>Un passage sur toutes les bases : prend les tâches possibles et les lance. Une base en erreur n'arrête pas les autres.</summary>
    public async Task PasserAsync(CancellationToken arretApi)
    {
        var o = options.Value;
        var plafondGlobal = Math.Max(1, o.PlafondGlobal);
        foreach (var societe in societes.Value.Societes())
        {
            try
            {
                while (!arretApi.IsCancellationRequested)
                {
                    // Place réservée avant la prise : le plafond global n'est jamais dépassé.
                    if (Interlocked.Increment(ref actives) > plafondGlobal)
                    {
                        Interlocked.Decrement(ref actives);
                        return;
                    }
                    Tache? tache;
                    try { tache = await magasin.PrendreAsync(societe, instance, Math.Max(1, o.PlafondParBase), arretApi); }
                    catch
                    {
                        Interlocked.Decrement(ref actives);
                        throw;
                    }
                    if (tache is null)
                    {
                        Interlocked.Decrement(ref actives);
                        break;
                    }
                    var prise = tache;
                    enCours[prise.Id] = Task.Run(async () =>
                    {
                        try { await ExecuterTacheAsync(societe, prise, arretApi); }
                        finally
                        {
                            Interlocked.Decrement(ref actives);
                            enCours.TryRemove(prise.Id, out _);
                            Reveiller(); // une place s'est libérée
                        }
                    }, CancellationToken.None);
                }
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                journal.LogWarning("Traitements : base {Societe} non traitée ({Type})", societe.Libelle, e.GetType().Name);
            }
        }
    }

    /// <summary>Attend la fin des tâches lancées par ce processus (arrêt de l'API, tests).</summary>
    public Task AttendreFinAsync() => Task.WhenAll(enCours.Values);

    private async Task ExecuterTacheAsync(SocieteCourante societe, Tache tache, CancellationToken arretApi)
    {
        diffusion.Publier(societe, tache);
        try
        {
            var traitement = registre.Trouver(tache.Code);
            if (traitement is null)
            {
                await EchouerAsync(societe, tache, ErreursTraitement.TraitementInconnu, $"Traitement « {tache.Code} » inconnu");
                return;
            }
            await using var portee = services.CreerPorteeSociete(societe, traitement.DelaiCommandes);
            var sp = portee.ServiceProvider;

            if (traitement.ModuleFacultatif is { } module && sp.GetService<IModulesActifs>() is { } modules && !await modules.EstActifAsync(module, arretApi))
            {
                await EchouerAsync(societe, tache, ErreursTraitement.ModuleInactif, $"Module « {module} » désactivé pour cette société");
                return;
            }
            var utilisateur = tache.Demandeur.Vers();
            if (sp.GetService<IReevaluationDroitsTraitement>() is { } reevaluation)
            {
                try { utilisateur = await reevaluation.ReevaluerAsync(utilisateur, arretApi); }
                catch (ExceptionMetier e) when (e.Code == "ACCES_REFUSE")
                {
                    await EchouerAsync(societe, tache, ErreursTraitement.AccesRefuse, e.Message);
                    return;
                }
            }
            if (tache.Noeud.Length > 0 && sp.GetService<IDroits>() is { } droits && !await droits.AutoriseAsync(utilisateur, tache.Noeud, tache.Action, arretApi))
            {
                await EchouerAsync(societe, tache, ErreursTraitement.AccesRefuse, $"Droit {tache.Action} retiré au demandeur");
                return;
            }

            using var arret = CancellationTokenSource.CreateLinkedTokenSource(arretApi);
            AvancementTraitement? dernier = null;
            using var parametres = JsonDocument.Parse(tache.Parametres);
            var contexte = new ContexteTraitement(tache.Id, societe, utilisateur, parametres.RootElement.Clone(), a => Volatile.Write(ref dernier, a), arret.Token);
            using var fin = new CancellationTokenSource();
            var battement = Battement(societe, tache, () => Volatile.Read(ref dernier), tache.Arretable && traitement.Arretable ? arret : null, fin.Token);
            string? resultat = null;
            Exception? echec = null;
            try
            {
                resultat = (await traitement.ExecuterAsync(contexte, arret.Token))?.ToJsonString(JsonCalcul.Options);
            }
            catch (Exception e) { echec = e; }
            await fin.CancelAsync();
            await battement;

            // Arrêt de l'API : la tâche reste EN_COURS, interrompue au démarrage suivant.
            if (arretApi.IsCancellationRequested && echec is OperationCanceledException) return;
            if (echec is OperationCanceledException && arret.IsCancellationRequested) await TerminerAsync(societe, tache, null, EtatsTraitement.Arrete);
            else if (echec is not null)
                await EchouerAsync(societe, tache, echec is ExceptionMetier m ? m.Code : ErreursTraitement.TraitementEchec, echec.Message);
            else
            {
                try { await TerminerAsync(societe, tache, resultat, EtatsTraitement.Termine); }
                catch (ArgumentException) { await EchouerAsync(societe, tache, ErreursTraitement.ResultatTropGros, "Résultat du traitement trop volumineux"); }
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception e)
        {
            journal.LogWarning("Traitement {Code} ({Id}) : échec de l'exécuteur ({Type})", tache.Code, tache.Id, e.GetType().Name);
            try { await EchouerAsync(societe, tache, ErreursTraitement.TraitementEchec, e.Message); } catch (Exception) { }
        }
    }

    /// <summary>Écrit l'avancement et le battement, lit l'arrêt demandé et annonce l'avancement, jusqu'à la fin du traitement.</summary>
    private async Task Battement(SocieteCourante societe, Tache tache, Func<AvancementTraitement?> avancement, CancellationTokenSource? arret, CancellationToken fin)
    {
        var courant = new AvancementTraitement(tache.Etape, tache.Faits, tache.Total);
        while (!fin.IsCancellationRequested)
        {
            try { await Task.Delay(options.Value.IntervalleBattement, horloge, fin); } catch (OperationCanceledException) { return; }
            try
            {
                courant = avancement() ?? courant;
                var arretDemande = await magasin.AvancerAsync(societe, tache.Id, courant, fin);
                diffusion.Publier(societe, tache with { Etat = EtatsTraitement.EnCours, Etape = courant.Etape, Faits = courant.Faits, Total = courant.Total }, avancementSeul: true);
                if (arretDemande && arret is not null) await arret.CancelAsync();
            }
            catch (OperationCanceledException) { return; }
            catch (Exception e)
            {
                journal.LogWarning("Traitement {Code} ({Id}) : battement non écrit ({Type})", tache.Code, tache.Id, e.GetType().Name);
            }
        }
    }

    private async Task TerminerAsync(SocieteCourante societe, Tache tache, string? resultat, string etat)
    {
        var finie = await magasin.TerminerAsync(societe, tache.Id, resultat, etat, CancellationToken.None);
        diffusion.Publier(societe, finie);
    }

    private async Task EchouerAsync(SocieteCourante societe, Tache tache, string code, string message)
    {
        var finie = await magasin.EchouerAsync(societe, tache.Id, code, message, CancellationToken.None);
        diffusion.Publier(societe, finie);
    }
}
