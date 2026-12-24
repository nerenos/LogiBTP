using LogiBTP.Socle.Donnees;
using System.Text.RegularExpressions;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace LogiBTP.Droits.Web;

/// <summary>Rattachement d'un gabarit de route à la table des routes (préfixe le plus long).</summary>
public static partial class RoutesDroits
{
    [GeneratedRegex(@"\{\*{0,2}([A-Za-z_][A-Za-z0-9_]*)[^}]*\}")]
    private static partial Regex Parametre();

    /// <summary>Gabarit sans contraintes ni options (« {id:long} » → « {id} »), avec « / » en tête.</summary>
    public static string Normaliser(string gabarit)
    {
        var g = Parametre().Replace(gabarit, "{$1}").TrimEnd('/');
        return g.StartsWith('/') ? g : "/" + g;
    }

    public static RouteDroits? Trouver(IEnumerable<RouteDroits> routes, string gabarit)
    {
        var g = Normaliser(gabarit);
        return routes.Where(r => g == r.Prefixe || g.StartsWith(r.Prefixe.TrimEnd('/') + "/", StringComparison.Ordinal))
            .OrderByDescending(r => r.Prefixe.Length).FirstOrDefault();
    }

    /// <summary>Nœud de la route avec ses valeurs ({type} → valeur de la route).</summary>
    public static string Noeud(string noeud, Func<string, string?> valeur) =>
        Parametre().Replace(noeud, m => valeur(m.Groups[1].Value) ?? m.Value);
}

/// <summary>Branchement du module Droits dans une application ASP.NET Core.</summary>
public static class Extensions
{
    public static IServiceCollection AddModuleDroits<TSpecialisation>(this IServiceCollection services, Action<IServiceProvider, DbContextOptionsBuilder> options)
        where TSpecialisation : SpecialisationDroits
    {
        services.AddDbContext<DroitsDbContext>(options);
        services.AddSingleton<SpecialisationDroits, TSpecialisation>();
        services.AddScoped<ServiceDroits>();
        services.AddScoped<IDroits>(sp => sp.GetRequiredService<ServiceDroits>());
        return services;
    }

    /// <summary>403 ; `noeud` refusé : sa racine part dans les détails, l'interface en tire le motif métier (« refus.{racine} » du dictionnaire).</summary>
    private static Task Refuser(HttpContext http, string code, string titre, string? noeud = null)
    {
        http.Response.StatusCode = StatusCodes.Status403Forbidden;
        return http.Response.WriteAsJsonAsync(new { status = 403, code, title = titre, details = noeud is null ? null : new { refus = noeud.Split('/')[0] } }, JsonCalcul.Options);
    }

    /// <summary>
    /// Intergiciel des droits, après l'authentification : chaque route /api est rattachée à un nœud par la table de la
    /// spécialisation ; une route absente de la table est refusée (403 DROIT_NON_DECLARE : refus par défaut).
    /// </summary>
    public static IApplicationBuilder UseDroits(this IApplicationBuilder app)
    {
        var specialisation = app.ApplicationServices.GetRequiredService<SpecialisationDroits>();
        var routes = specialisation.Routes;
        return app.Use(async (http, next) =>
        {
            if (!http.Request.Path.StartsWithSegments("/api") || HttpMethods.IsOptions(http.Request.Method)
                || http.GetEndpoint() is not RouteEndpoint ep || ep.RoutePattern.RawText is not { } gabarit)
            {
                await next(http);
                return;
            }
            var r = RoutesDroits.Trouver(routes, gabarit);
            if (r is null)
            {
                await Refuser(http, "DROIT_NON_DECLARE", "Route sans droit déclaré : accès refusé");
                return;
            }
            // Droits du profil sur le paramétrage (nœud « parametres ») : lus par le paramétrage des modules (ExigerParametres) ;
            // toujours faux pour un agent (Utilisateur).
            var utilisateur = Utilisateur.Depuis(http);
            var service = http.RequestServices.GetRequiredService<ServiceDroits>();
            var etat = await service.DroitsAsync(utilisateur.Profil, http.RequestAborted);
            utilisateur = utilisateur with
            {
                PeutConsulterParametres = ReglesDroits.Autorise(etat, "parametres", ActionsDroits.Consulter),
                PeutModifierParametres = ReglesDroits.Autorise(etat, "parametres", ActionsDroits.Modifier),
            };
            Utilisateur.Poser(http, utilisateur);
            var noeud = r.Noeud is null ? "" : RoutesDroits.Noeud(r.Noeud, n => http.Request.RouteValues.TryGetValue(n, out var v) ? v?.ToString() : null);
            if (utilisateur.Agent is { } agent)
            {
                // Agent IA : droits du profil ∩ plafond de la délégation, écritures bornées à la liste blanche (lot 3 MCP).
                var plafond = await service.PlafondAsync(agent, utilisateur.Profil, http.RequestAborted);
                var refus = AgentsDroits.ControlerRoute(r, noeud, http.Request.Method, gabarit, etat, plafond);
                if (refus is not null)
                {
                    await Refuser(http, refus, refus == ErreursAgent.AgentInterdit
                        ? $"Interdit à l'agent : {http.Request.Method} {RoutesDroits.Normaliser(gabarit)}" : $"Droit refusé : {noeud}");
                    return;
                }
            }
            else if (r.Mode == ModeRoute.Parametrage)
            {
                var ecrit = !HttpMethods.IsGet(http.Request.Method) && !HttpMethods.IsHead(http.Request.Method);
                if (!(ecrit ? utilisateur.PeutModifierParametres : utilisateur.PeutConsulterParametres) && !utilisateur.EstAdmin)
                {
                    await Refuser(http, "ACCES_REFUSE", $"Droit refusé : parametres/{(ecrit ? ActionsDroits.Modifier : ActionsDroits.Consulter)}", "parametres");
                    return;
                }
            }
            else if (r.Mode is ModeRoute.Module or ModeRoute.Action)
            {
                var ecriture = !HttpMethods.IsGet(http.Request.Method) && !HttpMethods.IsHead(http.Request.Method);
                var permis = r.Mode == ModeRoute.Module ? ReglesDroits.AccesSousArbre(etat, noeud, ecriture) : ReglesDroits.Autorise(etat, noeud, r.Action!);
                if (!permis && !(utilisateur.Agent is null
                    && await specialisation.RouteAccordeeAsync(http, utilisateur, RoutesDroits.Normaliser(gabarit), http.RequestAborted)))
                {
                    await Refuser(http, "ACCES_REFUSE", $"Droit refusé : {noeud}", noeud);
                    return;
                }
            }
            await next(http);
        });
    }

    /// <summary>
    /// Routes /api sans droit déclaré (test de démarrage) : erreur au démarrage en développement, journal ailleurs.
    /// </summary>
    public static IReadOnlyList<string> VerifierRoutesDroits(this WebApplication app)
    {
        var routes = app.Services.GetRequiredService<SpecialisationDroits>().Routes;
        var manquantes = ((IEndpointRouteBuilder)app).DataSources.SelectMany(d => d.Endpoints).OfType<RouteEndpoint>()
            .Select(e => RoutesDroits.Normaliser(e.RoutePattern.RawText ?? ""))
            .Where(g => g.StartsWith("/api/", StringComparison.Ordinal) && RoutesDroits.Trouver(routes, g) is null)
            .Distinct().Order(StringComparer.Ordinal).ToList();
        if (manquantes.Count > 0)
        {
            var message = $"Droits : {manquantes.Count} route(s) sans droit déclaré (refusées) : {string.Join(", ", manquantes)}";
            if (app.Environment.IsDevelopment()) throw new InvalidOperationException(message);
            app.Logger.LogError("{Message}", message);
        }
        return manquantes;
    }

    /// <summary>Routes HTTP du module, sous /droits (gestion : nœud administration/profils, posé par la table des routes).</summary>
    public static RouteGroupBuilder MapModuleDroits(this RouteGroupBuilder api)
    {
        // Chaque écriture du module en une seule transaction (tout ou rien).
        var g = api.MapGroup("/droits").EnTransaction();
        g.MapGet("/moi", (HttpContext http, ServiceDroits s, CancellationToken ct) => s.MoiAsync(Utilisateur.Depuis(http), ct));
        g.MapGet("/catalogue", (ServiceDroits s, CancellationToken ct) => s.CatalogueAsync(ct));
        g.MapGet("/profils", (ServiceDroits s, CancellationToken ct) => s.ListeAsync(ct));
        g.MapPost("/profils", (ProfilSaisi p, HttpContext http, ServiceDroits s, CancellationToken ct) => s.CreerAsync(p, Utilisateur.Depuis(http), ct));
        g.MapPut("/profils/{id:guid}", (Guid id, ProfilSaisi p, HttpContext http, ServiceDroits s, CancellationToken ct) => s.ModifierAsync(id, p, Utilisateur.Depuis(http), ct));
        g.MapDelete("/profils/{id:guid}", async (Guid id, HttpContext http, ServiceDroits s, CancellationToken ct) =>
        {
            await s.SupprimerAsync(id, Utilisateur.Depuis(http), ct);
            return Results.NoContent();
        });
        g.MapGet("/profils/{id:guid}/droits", (Guid id, ServiceDroits s, CancellationToken ct) => s.LignesAsync(id, ct));
        g.MapPut("/profils/{id:guid}/droits", (Guid id, DroitsSaisis d, HttpContext http, ServiceDroits s, CancellationToken ct) => s.RemplacerAsync(id, d, Utilisateur.Depuis(http), ct));
        g.MapGet("/journal", (string? profil, ServiceDroits s, CancellationToken ct) => s.JournalAsync(profil, ct));
        return g;
    }
}
