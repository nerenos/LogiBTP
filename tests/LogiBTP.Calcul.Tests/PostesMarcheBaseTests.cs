using System.Net.Http.Json;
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
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Npgsql;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Retenue de garantie d'un brouillon de facture d'avancement (campagne T1223c, lot 7) contre la base LOGIBTP_TEST_PG, avec
/// les vraies routes : situation validée puis transformée, brouillon réenregistré, facture validée. Données d'essai
/// préfixées ZZRET, supprimées à la fin ; sans variable d'environnement, les cas ne font rien.
/// </summary>
public sealed class PostesMarcheBaseTests : IAsyncLifetime
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");
    private const string Admin = "zzret_admin", Profil = "X-Essai-Profil", Compte = "X-Essai-Compte";

    private WebApplication? _app;
    private readonly HttpClient _http = new();
    private readonly List<long> _crees = [];

    public async Task InitializeAsync()
    {
        if (Connexion is null) return;
        await NettoyerAsync();

        var b = WebApplication.CreateSlimBuilder();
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
        var app = b.Build();
        SpecialisationBtp.Http = app.Services.GetRequiredService<IHttpContextAccessor>();
        app.UseErreursMetier();
        app.UseRouting();
        app.Use(async (http, suite) =>
        {
            Utilisateur.Poser(http, new Utilisateur(http.Request.Headers[Compte].ToString(), http.Request.Headers[Profil].ToString()));
            await suite(http);
        });
        app.UseDroits();
        var api = app.MapGroup("/api");
        api.MapModuleDocument<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>();
        await app.StartAsync();
        _app = app;
        _http.BaseAddress = new Uri(app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First());
    }

    public async Task DisposeAsync()
    {
        _http.Dispose();
        if (_app is null) return;
        await _app.StopAsync();
        await _app.DisposeAsync();
        await NettoyerAsync();
    }

    private async Task NettoyerAsync()
    {
        foreach (var id in _crees.AsEnumerable().Reverse())
        {
            try
            {
                await ExecuterAsync($"DELETE FROM document_lien WHERE lie_source_ent_id = {id} OR lie_cible_ent_id = {id}; DELETE FROM document WHERE ent_id = {id}");
            }
            catch (PostgresException) { /* pièce liée à un compteur ou un suivi : laissée */ }
        }
        try
        {
            await ExecuterAsync("DELETE FROM marche WHERE mar_code = 'ZZRET'");
        }
        catch (PostgresException) { /* marché d'une pièce laissée */ }
    }

    private static async Task ExecuterAsync(string sql)
    {
        await using var c = new NpgsqlConnection(Connexion);
        await c.OpenAsync();
        await using var k = new NpgsqlCommand(sql, c);
        await k.ExecuteNonQueryAsync();
    }

    private static async Task<T> ScalaireAsync<T>(string sql, params (string Nom, object Valeur)[] p)
    {
        await using var c = new NpgsqlConnection(Connexion);
        await c.OpenAsync();
        await using var k = new NpgsqlCommand(sql, c);
        foreach (var (n, v) in p) k.Parameters.AddWithValue(n, v);
        return (T)(await k.ExecuteScalarAsync())!;
    }

    private async Task<(int Statut, JsonNode? Corps)> EnvoyerAsync(string compte, string profil, HttpMethod methode, string chemin, object? corps = null)
    {
        using var m = new HttpRequestMessage(methode, chemin);
        m.Headers.Add(Compte, compte);
        m.Headers.Add(Profil, profil);
        if (corps is not null) m.Content = JsonContent.Create(corps);
        using var r = await _http.SendAsync(m);
        var t = await r.Content.ReadAsStringAsync();
        return ((int)r.StatusCode, t.Length > 0 ? JsonNode.Parse(t) : null);
    }

    private async Task<JsonNode> ExigerAsync(HttpMethod methode, string chemin, object? corps = null)
    {
        var (statut, r) = await EnvoyerAsync(Admin, Profils.Admin, methode, chemin, corps);
        Assert.True(statut is 200 or 201, $"{methode} {chemin} : HTTP {statut} {r}");
        return r!;
    }

    private Task<int> TypeAsync(string code) => ScalaireAsync<int>("SELECT tyd_id FROM type_document WHERE tyd_code = @c", ("c", code));

    private Task<JsonNode> ValiderAsync(long id, JsonNode d) =>
        ExigerAsync(HttpMethod.Post, $"/api/documents/{id}/valider", new { ent_version = d["document"]!["ent_version"]!.GetValue<long>() });

    private static void ControlerRetenue(JsonNode d)
    {
        static decimal N(JsonNode n) => n.GetValue<decimal>();
        var doc = d["document"]!;
        Assert.Equal((6649.64m, 1329.93m, 7580.59m), (N(doc["ent_total_ht"]!), N(doc["ent_total_tva"]!), N(doc["ent_net_a_payer"]!)));
        var retenue = Assert.Single(d["lignes"]!.AsArray(), l => l!["lig_pied_retenue"]!.GetValue<bool>())!;
        Assert.Equal(-398.98m, N(retenue["lig_montant_ht"]!));
        Assert.Single(d["lignes"]!.AsArray(), l => l!["lig_tyl_id"]!.GetValue<int>() == TL.Tva);
    }

    [Fact]
    public async Task Retenue_sur_le_ttc_visible_en_brouillon_et_gardee_a_la_validation()
    {
        if (Connexion is null) return;
        var marche = await ScalaireAsync<int>("""
            INSERT INTO marche (mar_code, mar_libelle, mar_cha_id, mar_tiers_id, mar_retenue_pct)
            SELECT 'ZZRET', 'Essai retenue', (SELECT cha_id FROM chantier WHERE NOT cha_depot ORDER BY cha_id LIMIT 1),
                   (SELECT per_id FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1), 5
            RETURNING mar_id
            """);
        var cree = await ExigerAsync(HttpMethod.Post, "/api/documents", new { ent_tyd_id = await TypeAsync(TypesDocument.VSituation) });
        var situation = cree["document"]!["ent_id"]!.GetValue<long>();
        _crees.Add(situation);
        await ExecuterAsync($"""
            UPDATE document d SET ent_marche_id = m.mar_id, ent_tiers_id = m.mar_tiers_id, ent_chantier_id = m.mar_cha_id, ent_avt_presentation = 'C'
              FROM marche m WHERE d.ent_id = {situation} AND m.mar_id = {marche};
            INSERT INTO document_ligne (lig_ent_id, lig_ordre, lig_tyl_id, lig_code, lig_libelle_html, lig_qte, lig_qte_vendue, lig_pv, lig_pv_fixe, lig_tva_id, lig_type_prix,
                lig_avt_mode, lig_avt_valeur, lig_avt_montant_marche, lig_avt_qte_marche, lig_nat_id)
              SELECT {situation}, 1, {TL.Element}, 'ZZRET', 'Essai', 1, 1, 6649.64, TRUE, ttv_id, 'V', 'M', 6649.64, 10000, 1, (SELECT nat_id FROM nature_element ORDER BY nat_id LIMIT 1)
              FROM taux_tva WHERE ttv_actif AND ttv_categorie = 'N' AND ttv_taux = 20 ORDER BY ttv_id LIMIT 1
            """);
        var s = await ExigerAsync(HttpMethod.Get, $"/api/documents/{situation}");
        s = await ExigerAsync(HttpMethod.Put, $"/api/documents/{situation}", s);
        await ValiderAsync(situation, s["document"]!);

        var brouillon = await ExigerAsync(HttpMethod.Post, $"/api/documents/{situation}/transformer", new { cible_tyd_id = await TypeAsync(TypesDocument.VFactureAvt) });
        var facture = brouillon["document"]!["ent_id"]!.GetValue<long>();
        _crees.Add(facture);
        ControlerRetenue(brouillon);
        // Lien de transformation annoncé au client (marge nette masquée).
        Assert.True(brouillon["transformee"]!.GetValue<bool>());
        Assert.False(s["document"]!["transformee"]!.GetValue<bool>());

        // Brouillon sans ses lignes de pied (retirées à l'écran) : reposées à l'enregistrement.
        var saisie = brouillon.DeepClone();
        var lignes = saisie["lignes"]!.AsArray();
        foreach (var l in lignes.Where(l => l!["lig_tyl_id"]!.GetValue<int>() is TL.Tva or TL.PiedTtc).ToList()) lignes.Remove(l);
        var enregistre = (await ExigerAsync(HttpMethod.Put, $"/api/documents/{facture}", saisie))["document"]!;
        ControlerRetenue(enregistre);

        ControlerRetenue((await ValiderAsync(facture, enregistre))["document"]!);
    }
}
