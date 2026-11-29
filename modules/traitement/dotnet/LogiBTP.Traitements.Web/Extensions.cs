using LogiBTP.Socle.Web;
using LogiBTP.Socle.Web.Traitements;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace LogiBTP.Traitements.Web;

public static class ExtensionsModuleTraitement
{
    /// <summary>
    /// Enregistre le magasin PostgreSQL des tâches (singleton, une base par société), le service de suivi, la reprise au
    /// démarrage et la purge nocturne. À appeler **avant** <c>AddTraitements</c> : celui-ci n'enregistre le magasin en mémoire
    /// que si aucun magasin n'est déjà déclaré (<c>TryAdd</c>). Section de réglages « ModuleTraitement ». Le branchement du
    /// cœur (droits des routes) est au lot 8.
    /// </summary>
    public static IServiceCollection AddModuleTraitement(this IServiceCollection services, IConfiguration? configuration = null)
    {
        if (configuration is not null) services.Configure<OptionsModuleTraitement>(configuration.GetSection("ModuleTraitement"));
        else services.AddOptions<OptionsModuleTraitement>();
        services.TryAddSingleton(TimeProvider.System);
        services.AddSingleton<IMagasinTaches, MagasinTachesPg>();
        services.AddScoped<ServiceSuiviTraitements>();
        services.AddSingleton<DemarrageTraitements>();
        services.AddHostedService(sp => sp.GetRequiredService<DemarrageTraitements>());
        services.AddSingleton<PurgeTraitements>();
        services.AddHostedService(sp => sp.GetRequiredService<PurgeTraitements>());
        return services;
    }

    /// <summary>
    /// Routes de suivi sous <c>/traitements</c> : <c>GET /{id}</c>, <c>GET /</c> (miennes et rattachées ; toutes pour
    /// l'administrateur), <c>POST /{id}/arreter</c>, <c>POST /{id}/relancer</c> (202). La consultation se contrôle par tâche
    /// dans le service (Q4) ; les déclarations de droits et d'écriture sont celles du cœur (lot 8).
    /// </summary>
    public static RouteGroupBuilder MapModuleTraitement(this RouteGroupBuilder api)
    {
        var g = api.MapGroup("/traitements");
        g.MapGet("", (HttpContext http, SocieteCourante societe, ServiceSuiviTraitements s, CancellationToken ct) =>
            s.ListerAsync(societe, Utilisateur.Depuis(http), ct));
        g.MapGet("/{id:guid}", (Guid id, HttpContext http, SocieteCourante societe, ServiceSuiviTraitements s, CancellationToken ct) =>
            s.LireAsync(societe, Utilisateur.Depuis(http), id, ct));
        g.MapPost("/{id:guid}/arreter", (Guid id, HttpContext http, SocieteCourante societe, ServiceSuiviTraitements s, CancellationToken ct) =>
            s.ArreterAsync(societe, Utilisateur.Depuis(http), id, ct));
        g.MapPost("/{id:guid}/relancer", (Guid id, HttpContext http, SocieteCourante societe, ServiceSuiviTraitements s, CancellationToken ct) =>
            s.RelancerAsync(societe, Utilisateur.Depuis(http), id, ct));
        return g;
    }
}
