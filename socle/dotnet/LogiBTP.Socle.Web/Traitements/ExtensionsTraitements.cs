using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace LogiBTP.Socle.Web.Traitements;

public static class ExtensionsTraitements
{
    /// <summary>
    /// Enregistre l'exécuteur, la soumission et l'annonce par diffusion (à appeler après <c>AddSocietes</c> et
    /// <c>AddDiffusion</c>). Sans autre magasin enregistré avant (module Traitement, singleton), le magasin en mémoire sert.
    /// </summary>
    public static IServiceCollection AddTraitements(this IServiceCollection services, IConfiguration? configuration = null)
    {
        if (configuration is not null) services.Configure<OptionsTraitements>(configuration.GetSection("Traitements"));
        else services.AddOptions<OptionsTraitements>();
        services.TryAddSingleton(TimeProvider.System);
        services.TryAddSingleton<IMagasinTaches, MagasinTachesMemoire>();
        services.TryAddSingleton<RegistreTraitements>();
        services.TryAddSingleton<DiffusionTraitements>();
        services.TryAddSingleton<ExecuteurTraitements>();
        services.TryAddSingleton<ServiceTraitements>();
        services.AddHostedService(sp => sp.GetRequiredService<ExecuteurTraitements>());
        return services;
    }

    /// <summary>Déclare un traitement long du module (singleton sans état : la portée de la tâche vient de <see cref="ContexteTraitement"/> et des services de la portée).</summary>
    public static IServiceCollection AddTraitement<T>(this IServiceCollection services) where T : class, ITraitementLong =>
        services.AddSingleton<ITraitementLong, T>();
}
