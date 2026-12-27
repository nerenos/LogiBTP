using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Calendrier.Web;
using LogiBTP.Comptabilite.Web;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Droits.Web;
using LogiBTP.Pointage.Web;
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
/// Profils de métier livrés (campagne T1223d, plan 1, lots 1 et 2 ; db/1.12) contre la base LOGIBTP_TEST_PG, avec les vraies
/// routes et le contrôle des droits : COMPTABLE, RH et CONDUCTEUR font leur métier, SAISIE reste inchangé, la RH agit sur les
/// salariés de toute la société. Données d'essai préfixées ZZPRO, supprimées à la fin ; sans variable d'environnement, les
/// cas ne font rien.
/// </summary>
public sealed class ProfilsMetierBaseTests : IAsyncLifetime
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");
    private const string Saisie = "SAISIE", Comptable = "COMPTABLE", Rh = "RH", Conducteur = "CONDUCTEUR";
    // Compte rattaché à aucun service, et compte membre d'un service administratif.
    private const string Isole = "zzpro_isole", Administratif = "zzpro_admin";
    private const string Profil = "X-Essai-Profil", Compte = "X-Essai-Compte";
    private const string Lundi = "2031-03-03";

    private WebApplication? _app;
    private readonly HttpClient _http = new();
    private readonly List<long> _pieces = [];
    private int _salarie;

    public async Task InitializeAsync()
    {
        if (Connexion is null) return;
        await NettoyerAsync();
        await ExecuterAsync($"""
            INSERT INTO service (srv_code, srv_libelle, srv_nature) VALUES ('ZZPRO', 'Essai administratif', 'ADMINISTRATIF');
            INSERT INTO individu (ind_nom, ind_utilisateur) VALUES ('{Isole}', '{Isole}'), ('{Administratif}', '{Administratif}');
            INSERT INTO service_membre (sme_srv_id, sme_ind_id)
              SELECT s.srv_id, i.ind_id FROM service s, individu i WHERE s.srv_code = 'ZZPRO' AND i.ind_utilisateur = '{Administratif}';
            INSERT INTO salarie (sal_code, sal_nom, sal_prenom, sal_statut) VALUES ('ZZPRO', 'ZZPRO', 'Essai', 'CDI')
            """);
        _salarie = await ScalaireAsync<int>("SELECT sal_id FROM salarie WHERE sal_nom = 'ZZPRO'");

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
        b.Services.AddModuleComptabilite<SpecialisationComptabiliteBtp>(Base);
        b.Services.AddModuleCalendrier<SpecialisationCalendrierBtp>(Base);
        b.Services.AddModulePointage<SpecialisationPointageBtp>(Base);
        b.Services.AddDiffusion();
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
        api.MapModuleComptabilite();
        api.MapModulePointage();
        api.MapEquipes();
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
        foreach (var id in _pieces)
        {
            try { await ExecuterAsync($"DELETE FROM document WHERE ent_id = {id}"); }
            catch (PostgresException) { /* pièce liée à un compteur ou un suivi : laissée */ }
        }
        await ExecuterAsync($"""
            DELETE FROM equipe WHERE equ_code LIKE 'ZZPRO%';
            DELETE FROM poi_pointage WHERE poi_sal_id IN (SELECT sal_id FROM salarie WHERE sal_nom = 'ZZPRO');
            DELETE FROM poi_conge WHERE pco_sal_id IN (SELECT sal_id FROM salarie WHERE sal_nom = 'ZZPRO');
            DELETE FROM salarie WHERE sal_nom = 'ZZPRO';
            DELETE FROM service_membre WHERE sme_srv_id IN (SELECT srv_id FROM service WHERE srv_code = 'ZZPRO');
            DELETE FROM service WHERE srv_code = 'ZZPRO';
            DELETE FROM individu WHERE ind_utilisateur IN ('{Isole}', '{Administratif}')
            """);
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

    private async Task<JsonNode?> AttendreAsync(int attendu, string compte, string profil, HttpMethod methode, string chemin, object? corps = null)
    {
        var (statut, r) = await EnvoyerAsync(compte, profil, methode, chemin, corps);
        Assert.True(statut == attendu, $"{profil} {methode} {chemin} : HTTP {statut} {r}");
        return r;
    }

    [Theory]
    [InlineData(Comptable, 200)]
    [InlineData(Saisie, 403)]
    [InlineData(Conducteur, 403)]
    public async Task Comptabilite_reservee_au_comptable(string profil, int attendu)
    {
        if (Connexion is null) return;
        await AttendreAsync(attendu, Isole, profil, HttpMethod.Get, "/api/comptabilite/plan");
        // Tout ce que charge la page « Tiers », sans droit de paramétrage (B1227A-M2).
        await AttendreAsync(attendu, Isole, profil, HttpMethod.Get, "/api/comptabilite/reglages");
        await AttendreAsync(attendu, Isole, profil, HttpMethod.Get, "/api/comptabilite/tiers");
        await AttendreAsync(403, Isole, profil, HttpMethod.Get, "/api/comptabilite/parametres");
    }

    private static object Equipe(string code, string libelle = "Essai", int? version = null, Guid? jeton = null) =>
        new { code, libelle, srv_id = (int?)null, actif = true, commentaire = (string?)null, periodes = Array.Empty<object>(), version, jeton };

    [Fact]
    public async Task Conducteur_cree_et_modifie_une_equipe()
    {
        if (Connexion is null) return;
        await AttendreAsync(403, Isole, Saisie, HttpMethod.Post, "/api/ressources/equipes", Equipe("ZZPRO1"));
        await AttendreAsync(403, Isole, Rh, HttpMethod.Post, "/api/ressources/equipes", Equipe("ZZPRO1"));
        await AttendreAsync(200, Isole, Conducteur, HttpMethod.Post, "/api/ressources/equipes", Equipe("ZZPRO1"));
        var id = await ScalaireAsync<int>("SELECT equ_id FROM equipe WHERE equ_code = 'ZZPRO1'");
        var jeton = Guid.NewGuid();
        await AttendreAsync(403, Isole, Saisie, HttpMethod.Post, $"/api/ressources/equipes/{id}/verrou", new { jeton });
        var v = await AttendreAsync(200, Isole, Conducteur, HttpMethod.Post, $"/api/ressources/equipes/{id}/verrou", new { jeton });
        await AttendreAsync(200, Isole, Conducteur, HttpMethod.Put, $"/api/ressources/equipes/{id}", Equipe("ZZPRO1", "Renommée", v!["version"]!.GetValue<int>(), jeton));
        Assert.Equal("Renommée", await ScalaireAsync<string>("SELECT equ_libelle FROM equipe WHERE equ_id = @i", ("i", id)));
    }

    [Theory]
    [InlineData(Conducteur, true)]
    [InlineData(Saisie, false)]
    public async Task Droits_des_equipes_annonces_a_l_ecran(string profil, bool attendu)
    {
        if (Connexion is null) return;
        var d = await AttendreAsync(200, Isole, profil, HttpMethod.Get, "/api/ressources/equipes/droits");
        Assert.Equal(attendu, d!["creer"]!.GetValue<bool>());
        Assert.Equal(attendu, d["modifier"]!.GetValue<bool>());
        Assert.Empty(d["services"]!.AsArray());
    }

    /// <summary>Validation accordée par profil et par type : le refus de droit (403) est distingué des contrôles de la pièce.</summary>
    [Theory]
    [InlineData(TypesDocument.EOe, Conducteur, true)]
    [InlineData(TypesDocument.EOe, Saisie, false)]
    [InlineData(TypesDocument.EOe, Comptable, false)]
    [InlineData(TypesDocument.AFacture, Comptable, true)]
    [InlineData(TypesDocument.AFacture, Conducteur, false)]
    [InlineData(TypesDocument.VDevis, Conducteur, false)]
    [InlineData(TypesDocument.VDevis, Comptable, false)]
    public async Task Validation_des_pieces_du_metier(string type, string profil, bool permis)
    {
        if (Connexion is null) return;
        var c = await AttendreAsync(201, Isole, Saisie, HttpMethod.Post, "/api/documents", new { ent_tyd_id = await ScalaireAsync<int>("SELECT tyd_id FROM type_document WHERE tyd_code = @c", ("c", type)) });
        var id = c!["document"]!["ent_id"]!.GetValue<long>();
        _pieces.Add(id);
        var (statut, corps) = await EnvoyerAsync(Isole, profil, HttpMethod.Post, $"/api/documents/{id}/valider", new { ent_version = c["document"]!["ent_version"]!.GetValue<long>() });
        Assert.True(permis ? statut is 200 or 400 or 409 or 422 : statut == 403, $"{type} {profil} : HTTP {statut} {corps}");
    }

    private object Conge(bool valider = false) => new { salarie = _salarie, du = Lundi, au = Lundi, debut_midi = false, fin_midi = false, commentaire = "essai", valider };

    [Theory]
    [InlineData(Administratif, Saisie)]
    [InlineData(Isole, Rh)]
    public async Task Rh_traite_les_conges_et_les_pointages_de_tous(string compte, string profil)
    {
        if (Connexion is null) return;
        var nature = await ScalaireAsync<string>("SELECT pna_code FROM poi_nature_absence WHERE pna_actif ORDER BY pna_ordre LIMIT 1");
        var c = await AttendreAsync(200, compte, profil, HttpMethod.Post, "/api/pointage/conges", Conge());
        c = await AttendreAsync(200, compte, profil, HttpMethod.Post, $"/api/pointage/conges/{c!["id"]}/valider", new { version = c["version"]!.GetValue<int>(), nature });
        Assert.Equal("VALIDE", c!["etat"]!.GetValue<string>());
        await AttendreAsync(200, compte, profil, HttpMethod.Get, $"/api/pointage/semaine/{_salarie}/{Lundi}");
        await AttendreAsync(200, compte, profil, HttpMethod.Put, $"/api/pointage/semaine/{_salarie}/{Lundi}", new { pointages = Array.Empty<object>() });
    }

    [Fact]
    public async Task Hors_rh_les_salaries_des_autres_restent_refuses()
    {
        if (Connexion is null) return;
        var r = await AttendreAsync(403, Isole, Saisie, HttpMethod.Post, "/api/pointage/conges", Conge());
        Assert.Equal("ACCES_REFUSE", r!["code"]!.GetValue<string>());
        await AttendreAsync(403, Isole, Saisie, HttpMethod.Get, $"/api/pointage/semaine/{_salarie}/{Lundi}");
        await AttendreAsync(403, Isole, Conducteur, HttpMethod.Post, "/api/pointage/conges", Conge());
    }
}
