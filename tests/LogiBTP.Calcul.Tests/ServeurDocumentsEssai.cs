using System.Net.Http.Json;
using System.Runtime.CompilerServices;
using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Droits.Web;
using LogiBTP.Socle;
using LogiBTP.Socle.Donnees;
using LogiBTP.Socle.Web;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Npgsql;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Serveur local des tests de pièces contre la base LOGIBTP_TEST_PG : vraies routes du module Document spécialisé BTP,
/// utilisateur administrateur posé d'office, pièces créées par les tests supprimées à la fin. Routes supplémentaires par
/// <c>routes</c>. Sans variable d'environnement, <see cref="DemarrerAsync"/> renvoie null et le test ne fait rien.
/// </summary>
public sealed class ServeurDocumentsEssai : IAsyncDisposable
{
    public static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");
    private const string Compte = "zzpieces";

    private readonly WebApplication _app;
    private readonly HttpClient _http;
    private readonly List<long> _pieces = [];

    private readonly StrongBox<string> _profil;

    private ServeurDocumentsEssai(WebApplication app, HttpClient http, StrongBox<string> profil) => (_app, _http, _profil) = (app, http, profil);

    /// <summary>Contexte sur la base d'essai, hors des requêtes du serveur.</summary>
    public static T Contexte<T>() where T : DbContext =>
        (T)Activator.CreateInstance(typeof(T), new DbContextOptionsBuilder<T>().UseNpgsql(Connexion).UseSnakeCaseNamingConvention().Options)!;

    /// <summary>Portée de services du serveur (comme une tâche de fond), pour ce qui ne passe pas par une route.</summary>
    public AsyncServiceScope Portee() => _app.Services.CreateAsyncScope();

    /// <summary>Profil de l'utilisateur des appels suivants (administrateur par défaut).</summary>
    public string Profil { get => _profil.Value!; set => _profil.Value = value; }

    public static async Task<ServeurDocumentsEssai?> DemarrerAsync(Action<RouteGroupBuilder>? routes = null, Action<IServiceCollection>? services = null)
    {
        if (string.IsNullOrEmpty(Connexion)) return null;
        var b = WebApplication.CreateBuilder();
        b.WebHost.UseUrls("http://127.0.0.1:0");
        b.Logging.ClearProviders();
        b.Services.AddSingleton(new SocieteCourante(null, "Essai", Connexion));
        b.Services.AddUniteEcriture();
        void Base(IServiceProvider sp, DbContextOptionsBuilder o) => o.ConfigurerBase(sp).UseSnakeCaseNamingConvention();
        b.Services.AddDbContext<LogiBtpContext>(Base);
        b.Services.ConfigureHttpJsonOptions(o =>
        {
            o.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower;
            o.SerializerOptions.NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.AllowReadingFromString;
        });
        b.Services.AddModuleDocument<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp, LogiBtpContext, SpecialisationBtp>();
        b.Services.AddScoped<ModulesSociete>();
        b.Services.AddModuleDroits<SpecialisationDroitsBtp>(Base);
        b.Services.AddScoped<AccesPortee>();
        b.Services.AddDiffusion();
        services?.Invoke(b.Services);
        var app = b.Build();
        SpecialisationBtp.Http = app.Services.GetRequiredService<IHttpContextAccessor>();
        var profil = new StrongBox<string>(Profils.Admin);
        app.UseErreursMetier();
        app.UseRouting();
        app.Use(async (http, suite) =>
        {
            Utilisateur.Poser(http, new Utilisateur(Compte, profil.Value!));
            await suite(http);
        });
        app.UseDroits();
        app.UseMontantsVente();
        var api = app.MapGroup("/api");
        api.MapModuleDocument<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>();
        routes?.Invoke(api);
        await app.StartAsync();
        return new ServeurDocumentsEssai(app, new HttpClient { BaseAddress = new Uri(app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First()) }, profil);
    }

    public async ValueTask DisposeAsync()
    {
        _http.Dispose();
        await _app.StopAsync();
        await _app.DisposeAsync();
        foreach (var id in _pieces.AsEnumerable().Reverse())
        {
            try { await ExecuterAsync($"DELETE FROM document_lien WHERE lie_source_ent_id = {id} OR lie_cible_ent_id = {id}; DELETE FROM document WHERE ent_id = {id}"); }
            catch (PostgresException) { /* pièce liée à un suivi : laissée */ }
        }
    }

    /// <summary>Pièce à supprimer à la fin du test.</summary>
    public long Suivre(JsonNode? complet)
    {
        var id = complet!["document"]!["ent_id"]!.GetValue<long>();
        _pieces.Add(id);
        return id;
    }

    public async Task<(int Statut, JsonNode? Corps)> EnvoyerAsync(HttpMethod methode, string chemin, object? corps = null)
    {
        using var m = new HttpRequestMessage(methode, chemin);
        if (corps is not null) m.Content = JsonContent.Create(corps);
        using var r = await _http.SendAsync(m);
        var t = await r.Content.ReadAsStringAsync();
        return ((int)r.StatusCode, t.Length > 0 ? JsonNode.Parse(t) : null);
    }

    /// <summary>Appel réussi (200 ou 201), corps renvoyé.</summary>
    public async Task<JsonNode> ReussirAsync(HttpMethod methode, string chemin, object? corps = null)
    {
        var (statut, r) = await EnvoyerAsync(methode, chemin, corps);
        Assert.True(statut is 200 or 201, $"{methode} {chemin} : HTTP {statut} {r?.ToJsonString()}");
        return r!;
    }

    public Task<JsonNode> LireAsync(long id) => ReussirAsync(HttpMethod.Get, $"/api/documents/{id}");

    public async Task<JsonNode> ValiderAsync(long id)
    {
        var lu = await LireAsync(id);
        return await ReussirAsync(HttpMethod.Post, $"/api/documents/{id}/valider", new { ent_version = lu["document"]!["ent_version"]!.GetValue<long>() });
    }

    /// <summary>Brouillon d'une ligne libre (10 × 5 €, sans remise) ; renvoie son identifiant.</summary>
    public async Task<long> CreerAsync(string type, long? tiers = null, decimal qte = 10m, decimal pv = 5m)
    {
        var id = Suivre(await ReussirAsync(HttpMethod.Post, "/api/documents", new { ent_tyd_id = await TypeAsync(type) }));
        await ExecuterAsync("""
            UPDATE document SET ent_tiers_id = @t WHERE ent_id = @e;
            INSERT INTO document_ligne (lig_ent_id, lig_ordre, lig_tyl_id, lig_code, lig_libelle_html, lig_qte, lig_qte_vendue, lig_unt_code, lig_pa, lig_pv, lig_pv_fixe, lig_nat_id, lig_tva_id, lig_type_prix)
              SELECT @e, 1, @l, 'ZZPIECE', 'Essai', @q, @q, ele_unt_stock, @p, @p, TRUE, ele_nat_id, (SELECT ttv_id FROM taux_tva WHERE ttv_actif ORDER BY ttv_defaut DESC, ttv_id LIMIT 1), 'V'
              FROM element WHERE ele_unt_stock IS NOT NULL ORDER BY ele_id LIMIT 1
            """, ("t", (object?)tiers ?? DBNull.Value), ("e", id), ("l", TL.Element), ("q", qte), ("p", pv));
        return id;
    }

    public static Task<int> TypeAsync(string code) => ScalaireAsync<int>("SELECT tyd_id FROM type_document WHERE tyd_code = @c", ("c", code));

    public static async Task ExecuterAsync(string sql, params (string Nom, object Valeur)[] p)
    {
        await using var c = new NpgsqlConnection(Connexion);
        await c.OpenAsync();
        await using var k = new NpgsqlCommand(sql, c);
        foreach (var (n, v) in p) k.Parameters.Add(v is DBNull ? new NpgsqlParameter(n, NpgsqlTypes.NpgsqlDbType.Bigint) { Value = v } : new NpgsqlParameter(n, v));
        await k.ExecuteNonQueryAsync();
    }

    public static async Task<T> ScalaireAsync<T>(string sql, params (string Nom, object Valeur)[] p)
    {
        await using var c = new NpgsqlConnection(Connexion);
        await c.OpenAsync();
        await using var k = new NpgsqlCommand(sql, c);
        foreach (var (n, v) in p) k.Parameters.AddWithValue(n, v);
        return (T)(await k.ExecuteScalarAsync())!;
    }
}
