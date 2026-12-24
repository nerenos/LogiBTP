using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Crm.Web;
using LogiBTP.Documents.Web;
using LogiBTP.Documents;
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
/// Demandes de validation (campagne T1223d, plan 1, lot 3) contre la base LOGIBTP_TEST_PG, avec les vraies routes : ordre né
/// d'une transformation demandé à valider aux comptes qui le peuvent, dans leurs tâches, demande proposée à l'écran et close
/// par la validation. Données d'essai préfixées ZZDEM, supprimées à la fin ; sans variable d'environnement, les cas ne font rien.
/// </summary>
public sealed class DemandesValidationBaseTests : IAsyncLifetime
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");
    private const string Demandeur = "zzdem_demandeur", Valideur = "zzdem_gerant", Conducteur = "zzdem_conducteur";
    private const string Saisie = "SAISIE", ProfilConducteur = "CONDUCTEUR";
    private const string Profil = "X-Essai-Profil", Compte = "X-Essai-Compte";

    private WebApplication? _app;
    private readonly HttpClient _http = new();
    private readonly List<long> _pieces = [];

    public async Task InitializeAsync()
    {
        if (Connexion is null) return;
        await NettoyerAsync();
        await ExecuterAsync($"""
            INSERT INTO service (srv_code, srv_libelle, srv_nature) VALUES ('ZZDEM', 'Essai demandes', 'PRODUCTION');
            INSERT INTO individu (ind_nom, ind_utilisateur) VALUES ('{Demandeur}', '{Demandeur}'), ('{Valideur}', '{Valideur}'), ('{Conducteur}', '{Conducteur}');
            INSERT INTO compte (cpt_code, cpt_profil, cpt_cree_par) VALUES ('{Demandeur}', '{Saisie}', 'essai'), ('{Valideur}', '{Profils.Admin}', 'essai'), ('{Conducteur}', '{ProfilConducteur}', 'essai');
            INSERT INTO service_membre (sme_srv_id, sme_ind_id)
              SELECT s.srv_id, i.ind_id FROM service s, individu i WHERE s.srv_code = 'ZZDEM' AND i.ind_utilisateur = '{Demandeur}'
            """);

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
        b.Services.AddModuleCrm<SpecialisationCrmBtp>(Base);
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
        api.MapDemandesValidation();
        api.MapModuleCrm();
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
        await ExecuterAsync($"DELETE FROM crm_note WHERE not_cree_par IN ('{Demandeur}', '{Conducteur}')");
        foreach (var id in _pieces.AsEnumerable().Reverse())
        {
            try { await ExecuterAsync($"DELETE FROM document_lien WHERE lie_source_ent_id = {id} OR lie_cible_ent_id = {id}; DELETE FROM document WHERE ent_id = {id}"); }
            catch (PostgresException) { /* pièce liée à un suivi : laissée */ }
        }
        await ExecuterAsync($"""
            DELETE FROM service_membre WHERE sme_srv_id IN (SELECT srv_id FROM service WHERE srv_code = 'ZZDEM');
            DELETE FROM service WHERE srv_code = 'ZZDEM';
            DELETE FROM compte WHERE cpt_code LIKE 'zzdem%';
            DELETE FROM individu WHERE ind_utilisateur LIKE 'zzdem%'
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

    private Task<int> TypeAsync(string code) => ScalaireAsync<int>("SELECT tyd_id FROM type_document WHERE tyd_code = @c", ("c", code));
    private Task<long> IndividuAsync(string compte) => ScalaireAsync<long>("SELECT ind_id FROM individu WHERE ind_utilisateur = @u", ("u", compte));

    /// <summary>Ordre d'exécution validé d'une ligne libre, puis transformé dans le type donné ; renvoie la pièce créée.</summary>
    private async Task<JsonNode> TransformerAsync(string cible, string compte, string profil)
    {
        var c = await AttendreAsync(201, Valideur, Profils.Admin, HttpMethod.Post, "/api/documents", new { ent_tyd_id = await TypeAsync(TypesDocument.EOe) });
        var ordre = c!["document"]!["ent_id"]!.GetValue<long>();
        _pieces.Add(ordre);
        await ExecuterAsync($"""
            UPDATE document SET ent_chantier_id = (SELECT cha_id FROM chantier WHERE cha_statut = 'OUVERT' AND NOT cha_depot ORDER BY cha_id LIMIT 1) WHERE ent_id = {ordre};
            INSERT INTO document_ligne (lig_ent_id, lig_ordre, lig_tyl_id, lig_code, lig_libelle_html, lig_qte, lig_qte_vendue, lig_unt_code, lig_pa, lig_nat_id, lig_tva_id, lig_type_prix)
              SELECT {ordre}, 1, {TL.Element}, 'ZZDEM', 'Essai', 10, 10, ele_unt_stock, 5, ele_nat_id, (SELECT ttv_id FROM taux_tva WHERE ttv_actif ORDER BY ttv_defaut DESC, ttv_id LIMIT 1), 'V'
              FROM element WHERE ele_unt_stock IS NOT NULL ORDER BY ele_id LIMIT 1
            """);
        var lu = await AttendreAsync(200, Valideur, Profils.Admin, HttpMethod.Get, $"/api/documents/{ordre}");
        await AttendreAsync(200, Valideur, Profils.Admin, HttpMethod.Post, $"/api/documents/{ordre}/valider", new { ent_version = lu!["document"]!["ent_version"]!.GetValue<long>() });
        var ligne = await ScalaireAsync<long>("SELECT lig_id FROM document_ligne WHERE lig_ent_id = @e AND lig_code = 'ZZDEM'", ("e", ordre));
        var (statut, r) = await EnvoyerAsync(compte, profil, HttpMethod.Post, $"/api/documents/{ordre}/transformer",
            new { cible_tyd_id = await TypeAsync(cible), lignes = new[] { new { lig_id = ligne, qte = 10m } } });
        Assert.True(statut is 200 or 201, $"transformation : HTTP {statut} {r}");
        var piece = r!["document"]!;
        _pieces.Add(piece["ent_id"]!.GetValue<long>());
        return piece;
    }

    private async Task<List<string>> MesTachesAsync(string compte, string profil)
    {
        var l = await AttendreAsync(200, compte, profil, HttpMethod.Get, "/api/crm/notes?vue=mes&taille=200");
        return [.. l!["notes"]!.AsArray().Select(n => n!["objet"]!.GetValue<string>())];
    }

    [Fact]
    public async Task Ordre_ne_d_une_transformation_demande_a_ceux_qui_peuvent_le_valider()
    {
        if (Connexion is null || !await ScalaireAsync<bool>("SELECT f_module_actif('crm')")) return;
        var piece = await TransformerAsync(TypesDocument.EDap, Demandeur, Saisie);
        var id = piece["ent_id"]!.GetValue<long>();
        var objet = $"Validation demandée : {await ScalaireAsync<string>("SELECT tyd_libelle FROM type_document WHERE tyd_code = @c", ("c", TypesDocument.EDap))} {piece["ent_numero"]!.GetValue<string>()}";

        // Aucun responsable au service du demandeur : le gérant et le conducteur l'ont dans leurs tâches, pas le demandeur.
        Assert.Contains(objet, await MesTachesAsync(Valideur, Profils.Admin));
        Assert.Contains(objet, await MesTachesAsync(Conducteur, ProfilConducteur));
        Assert.DoesNotContain(objet, await MesTachesAsync(Demandeur, Saisie));

        // L'écran sait qu'une demande est déjà ouverte.
        var d = await AttendreAsync(200, Demandeur, Saisie, HttpMethod.Get, $"/api/documents/{id}/demande-validation");
        Assert.Equal(objet, d!["en_cours"]!["objet"]!.GetValue<string>());
        var valideurs = d["destinataires"]!.AsArray().Select(x => x!["id"]!.GetValue<long>()).ToList();
        Assert.Contains(await IndividuAsync(Valideur), valideurs);
        Assert.DoesNotContain(await IndividuAsync(Demandeur), valideurs);
    }

    [Fact]
    public async Task Auteur_qui_peut_valider_sans_demande()
    {
        if (Connexion is null || !await ScalaireAsync<bool>("SELECT f_module_actif('crm')")) return;
        var piece = await TransformerAsync(TypesDocument.EDap, Conducteur, ProfilConducteur);
        var d = await AttendreAsync(200, Demandeur, Saisie, HttpMethod.Get, $"/api/documents/{piece["ent_id"]}/demande-validation");
        Assert.Null(d!["en_cours"]);
    }

    /// <summary>« Nouvel indice » sans le droit de dévalider (T1223d, Q10) : ceux qui dévalident reçoivent la demande, la dévalidation la termine.</summary>
    [Fact]
    public async Task Nouvel_indice_demande_a_ceux_qui_devalident_et_clos_par_la_devalidation()
    {
        if (Connexion is null || !await ScalaireAsync<bool>("SELECT f_module_actif('crm')")) return;
        var c = await AttendreAsync(201, Demandeur, Saisie, HttpMethod.Post, "/api/documents", new { ent_tyd_id = await TypeAsync(TypesDocument.VDevis) });
        var id = c!["document"]!["ent_id"]!.GetValue<long>();
        _pieces.Add(id);
        await ExecuterAsync($"""
            UPDATE document SET ent_tiers_id = (SELECT per_id FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1) WHERE ent_id = {id};
            INSERT INTO document_ligne (lig_ent_id, lig_ordre, lig_tyl_id, lig_code, lig_libelle_html, lig_qte, lig_qte_vendue, lig_unt_code, lig_pa, lig_pv, lig_pv_fixe, lig_nat_id, lig_tva_id, lig_type_prix)
              SELECT {id}, 1, {TL.Element}, 'ZZDEM', 'Essai', 1, 1, ele_unt_stock, 5, 10, TRUE, ele_nat_id, (SELECT ttv_id FROM taux_tva WHERE ttv_actif ORDER BY ttv_defaut DESC, ttv_id LIMIT 1), 'V'
              FROM element WHERE ele_unt_stock IS NOT NULL ORDER BY ele_id LIMIT 1
            """);
        var lu = await AttendreAsync(200, Valideur, Profils.Admin, HttpMethod.Get, $"/api/documents/{id}");
        await AttendreAsync(200, Valideur, Profils.Admin, HttpMethod.Post, $"/api/documents/{id}/valider", new { ent_version = lu!["document"]!["ent_version"]!.GetValue<long>() });

        var d = await AttendreAsync(200, Demandeur, Saisie, HttpMethod.Get, $"/api/documents/{id}/demande-validation");
        var destinataires = d!["destinataires"]!.AsArray().Select(x => x!["id"]!.GetValue<long>()).ToList();
        Assert.Contains(await IndividuAsync(Valideur), destinataires);
        Assert.DoesNotContain(await IndividuAsync(Demandeur), destinataires);
        var note = await ScalaireAsync<long>($"""
            WITH n AS (INSERT INTO crm_note (not_nature, not_etat, not_tno_id, not_objet, not_srv_id, not_cree_par)
              SELECT 'TACHE', 'A_FAIRE', tno_id, 'Nouvel indice demandé', (SELECT srv_id FROM service WHERE srv_code = 'ZZDEM'), '{Demandeur}' FROM crm_type_note WHERE tno_code = 'VALIDATION' RETURNING not_id),
            l AS (INSERT INTO crm_note_lien (nli_not_id, nli_type_element, nli_id_element, nli_principal) SELECT not_id, 'document', '{id}', TRUE FROM n)
            SELECT not_id FROM n
            """);

        await AttendreAsync(403, Demandeur, Saisie, HttpMethod.Post, $"/api/documents/{id}/devalider", new { motif = "Essai" });
        var b = await AttendreAsync(200, Valideur, Profils.Admin, HttpMethod.Post, $"/api/documents/{id}/devalider", new { motif = "Essai" });
        _pieces.Add(b!["document"]!["ent_id"]!.GetValue<long>());
        Assert.Equal("TERMINE", await ScalaireAsync<string>("SELECT not_etat FROM crm_note WHERE not_id = @n", ("n", note)));
    }

    [Fact]
    public async Task Responsable_du_service_du_demandeur_d_abord()
    {
        if (Connexion is null || !await ScalaireAsync<bool>("SELECT f_module_actif('crm')")) return;
        await ExecuterAsync($"UPDATE service SET srv_responsable_id = {await IndividuAsync(Conducteur)} WHERE srv_code = 'ZZDEM'");
        var c = await AttendreAsync(201, Demandeur, Saisie, HttpMethod.Post, "/api/documents", new { ent_tyd_id = await TypeAsync(TypesDocument.EDap) });
        var id = c!["document"]!["ent_id"]!.GetValue<long>();
        _pieces.Add(id);
        var d = await AttendreAsync(200, Demandeur, Saisie, HttpMethod.Get, $"/api/documents/{id}/demande-validation");
        Assert.Equal(await IndividuAsync(Conducteur), d!["responsable"]!["id"]!.GetValue<long>());
        Assert.Empty(d["destinataires"]!.AsArray());
        Assert.Equal(await ScalaireAsync<int>("SELECT srv_id FROM service WHERE srv_code = 'ZZDEM'"), d["srv_id"]!.GetValue<int>());

        // Un devis ne se valide pas avec ce profil : le responsable le reçoit, et ceux qui le peuvent aussi.
        c = await AttendreAsync(201, Demandeur, Saisie, HttpMethod.Post, "/api/documents", new { ent_tyd_id = await TypeAsync(TypesDocument.VDevis) });
        id = c!["document"]!["ent_id"]!.GetValue<long>();
        _pieces.Add(id);
        d = await AttendreAsync(200, Demandeur, Saisie, HttpMethod.Get, $"/api/documents/{id}/demande-validation");
        Assert.Contains(await IndividuAsync(Valideur), d!["destinataires"]!.AsArray().Select(x => x!["id"]!.GetValue<long>()));
    }
}
