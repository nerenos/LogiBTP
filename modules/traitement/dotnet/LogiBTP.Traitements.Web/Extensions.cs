using LogiBTP.Socle.Web.Traitements;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace LogiBTP.Traitements.Web;

public static class ExtensionsModuleTraitement
{
    /// <summary>
    /// Enregistre le magasin PostgreSQL des tâches (singleton, une base par société). À appeler **avant** <c>AddTraitements</c> :
    /// celui-ci n'enregistre le magasin en mémoire que si aucun magasin n'est déjà déclaré (<c>TryAdd</c>). Les routes de suivi,
    /// la reprise au démarrage et la purge viennent au lot 6 ; le branchement du cœur au lot 8.
    /// </summary>
    public static IServiceCollection AddModuleTraitement(this IServiceCollection services)
    {
        services.TryAddSingleton(TimeProvider.System);
        services.AddSingleton<IMagasinTaches, MagasinTachesPg>();
        return services;
    }
}
