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
/// Droits du magasinier (campagne T1223c, lot 6) contre la base LOGIBTP_TEST_PG, avec les vraies routes et le contrôle des
/// droits : profil SAISIE et profil sans aucune écriture, magasiniers ou non. Données d'essai préfixées ZZMAG, supprimées à
/// la fin ; sans variable d'environnement, les cas ne font rien.
/// </summary>
public sealed class MagasinierBaseTests : IAsyncLifetime
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");
    private const string Magasiniere = "zzmag_saisie", Lectrice = "zzmag_lecture", Comptable = "zzmag_autre";
    private const string Saisie = "SAISIE", Lecture = "ZZMAGLECT", Copie = "ZZMAGCOPIE";
    private const string Profil = "X-Essai-Profil", Compte = "X-Essai-Compte";

    private WebApplication? _app;
    private readonly HttpClient _http = new();
    private readonly List<long> _crees = [];
    private int _depot, _chantier;
    private long _article;

    public async Task InitializeAsync()
    {
        if (Connexion is null) return;
        await NettoyerAsync();
        await ExecuterAsync($"""
            INSERT INTO profil (pro_code, pro_libelle) VALUES ('{Lecture}', 'Essai lecture');
            INSERT INTO droit_profil (dpr_pro_id, dpr_noeud, dpr_actions)
              SELECT pro_id, n, '{LectureSeule}'::jsonb FROM profil, unnest(ARRAY['documents','stock']) n WHERE pro_code = '{Lecture}';
            INSERT INTO service (srv_code, srv_libelle, srv_nature) VALUES ('ZZMAG', 'Essai magasin', 'LOGISTIQUE');
            INSERT INTO individu (ind_nom, ind_utilisateur) VALUES ('{Magasiniere}', '{Magasiniere}'), ('{Lectrice}', '{Lectrice}'), ('{Comptable}', '{Comptable}');
            INSERT INTO service_membre (sme_srv_id, sme_ind_id)
              SELECT s.srv_id, i.ind_id FROM service s, individu i WHERE s.srv_code = 'ZZMAG' AND i.ind_utilisateur IN ('{Magasiniere}', '{Lectrice}')
            """);
        _depot = await ScalaireAsync<int>("SELECT cha_id FROM chantier WHERE cha_depot ORDER BY cha_id LIMIT 1");
        _chantier = await ScalaireAsync<int>("SELECT cha_id FROM chantier WHERE cha_id <> @d AND cha_statut = 'OUVERT' ORDER BY cha_id LIMIT 1", ("d", _depot));
        _article = await ScalaireAsync<long>("SELECT ele_id FROM element WHERE ele_gestion = 'STOCK' AND ele_unt_stock IS NOT NULL ORDER BY ele_id LIMIT 1");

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
        api.MapMagasinStock();
        api.MapCorrectionSortie();
        api.MapModuleDroits();
        await app.StartAsync();
        _app = app;
        _http.BaseAddress = new Uri(app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First());
    }

    private const string LectureSeule = """{"CONSULTER":"TOUT"}""";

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
                await ExecuterAsync($"DELETE FROM stk_mouvement WHERE mvt_ent_id = {id}; DELETE FROM document_lien WHERE lie_source_ent_id = {id} OR lie_cible_ent_id = {id}; DELETE FROM document WHERE ent_id = {id}");
            }
            catch (PostgresException) { /* pièce liée à un compteur ou un suivi : laissée */ }
        }
        await ExecuterAsync($"""
            DELETE FROM service_membre WHERE sme_srv_id IN (SELECT srv_id FROM service WHERE srv_code = 'ZZMAG');
            DELETE FROM service WHERE srv_code = 'ZZMAG';
            DELETE FROM individu WHERE ind_utilisateur IN ('{Magasiniere}', '{Lectrice}', '{Comptable}');
            DELETE FROM droit_profil WHERE dpr_pro_id IN (SELECT pro_id FROM profil WHERE pro_code = '{Lecture}');
            DELETE FROM profil WHERE pro_code = '{Lecture}'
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

    private Task<int> TypeAsync(string code) => ScalaireAsync<int>("SELECT tyd_id FROM type_document WHERE tyd_code = @c", ("c", code));

    private object Sortie() => new { lieu = _depot, chantier = _chantier, lignes = new[] { new { ele = _article, quantite = 1m } } };

    private async Task<long> CreerAsync(string compte, string profil, string type, int attendu = 201)
    {
        var (statut, corps) = await EnvoyerAsync(compte, profil, HttpMethod.Post, "/api/documents", new { ent_tyd_id = await TypeAsync(type) });
        Assert.True(statut == attendu, $"{compte} {type} : HTTP {statut} {corps}");
        if (statut != 201) return 0;
        var id = corps!["document"]!["ent_id"]!.GetValue<long>();
        _crees.Add(id);
        return id;
    }

    [Theory]
    [InlineData(Magasiniere, Saisie)]
    [InlineData(Lectrice, Lecture)]
    public async Task Magasinier_cree_et_valide_les_pieces_de_stock(string compte, string profil)
    {
        if (Connexion is null) return;
        await CreerAsync(compte, profil, TypesDocument.SSortie);
        // Stock présent : une sortie au-delà est refusée (T1223d, Q18) ; ici, seuls les droits sont vérifiés.
        var entree = await ScalaireAsync<long>("INSERT INTO stk_mouvement (mvt_ele_id, mvt_lieu_id, mvt_date, mvt_quantite, mvt_origine) VALUES (@a, @d, now() - interval '1 hour', 100, 'DOCUMENT') RETURNING mvt_id",
            ("a", _article), ("d", _depot));
        try
        {
            var (statut, corps) = await EnvoyerAsync(compte, profil, HttpMethod.Post, "/api/stock/magasin/sorties", Sortie());
            Assert.True(statut == 200, $"HTTP {statut} {corps}");
            _crees.Add(corps!.AsArray()[0]!["ent_id"]!.GetValue<long>());
        }
        finally
        {
            await ExecuterAsync($"DELETE FROM stk_mouvement WHERE mvt_id = {entree}");
        }
    }

    [Fact]
    public async Task Hors_magasin_les_droits_du_profil_sont_inchanges()
    {
        if (Connexion is null) return;
        await CreerAsync(Comptable, Saisie, TypesDocument.SSortie, 403);
        var (statut, _) = await EnvoyerAsync(Comptable, Saisie, HttpMethod.Post, "/api/stock/magasin/sorties", Sortie());
        Assert.Equal(403, statut);
        await CreerAsync(Comptable, Lecture, TypesDocument.SSortie, 403);
        // Magasinier sans écriture : rien sur les ventes.
        await CreerAsync(Lectrice, Lecture, TypesDocument.VDevis, 403);
    }

    /// <summary>
    /// Consommation d'un chantier (T1231a, M12) : réception de 10 à 5, retour de 2 : 8 en quantité et 40 en montant (le
    /// retour compte en négatif). Demande db/1.31 sur la base d'essai.
    /// </summary>
    [Fact]
    public async Task Consommation_additionne_les_retours_en_negatif()
    {
        if (Connexion is null) return;
        Assert.True(await ScalaireAsync<bool>("SELECT to_regclass('v_liste_consommation') IS NOT NULL"), "Vue absente : appliquer db/1.31 à la base d'essai");
        var (bl, version) = await ReceptionAsync(10);
        Assert.Equal(200, (await EnvoyerAsync(Magasiniere, Saisie, HttpMethod.Post, $"/api/documents/{bl}/valider", new { ent_version = version })).Statut);
        var ligne = await ScalaireAsync<long>("SELECT lig_id FROM document_ligne WHERE lig_ent_id = @e AND lig_code = 'ZZMAG'", ("e", bl));
        var (st, r) = await EnvoyerAsync(Magasiniere, Saisie, HttpMethod.Post, $"/api/documents/{bl}/transformer",
            new { cible_tyd_id = await TypeAsync(TypesDocument.ARetour), lignes = new[] { new { lig_id = ligne, qte = 2 } } });
        Assert.True(st is 200 or 201, $"transformation : HTTP {st} {r}");
        var retour = await ScalaireAsync<long>("SELECT max(lie_cible_ent_id) FROM document_lien WHERE lie_source_ent_id = @e", ("e", bl));
        _crees.Add(retour);
        version = await ScalaireAsync<long>("SELECT ent_version::bigint FROM document WHERE ent_id = @e", ("e", retour));
        Assert.Equal(200, (await EnvoyerAsync(Magasiniere, Saisie, HttpMethod.Post, $"/api/documents/{retour}/valider", new { ent_version = version })).Statut);
        var pieces = $"FROM v_liste_consommation WHERE chantier_id = {_chantier} AND piece_id IN ({bl}, {retour})";
        Assert.Equal(8m, await ScalaireAsync<decimal>($"SELECT sum(quantite) {pieces}"));
        Assert.Equal(40m, await ScalaireAsync<decimal>($"SELECT sum(montant) {pieces}"));
    }

    /// <summary>
    /// Correction d'une sortie (T1231a, M4) : retour et nouvelle sortie en un geste, stock juste, seconde correction refusée ;
    /// la consommation du chantier (M12, db/1.31 appliqué) compte le retour en négatif.
    /// </summary>
    [Fact]
    public async Task Sortie_corrigee_une_seule_fois_et_consommation_nette()
    {
        if (Connexion is null) return;
        var chantier = await ScalaireAsync<int>("SELECT cha_id FROM chantier WHERE NOT cha_depot AND cha_statut = 'OUVERT' ORDER BY cha_id DESC LIMIT 1");
        var entree = await ScalaireAsync<long>("INSERT INTO stk_mouvement (mvt_ele_id, mvt_lieu_id, mvt_date, mvt_quantite, mvt_origine) VALUES (@a, @d, now() - interval '1 hour', 100, 'DOCUMENT') RETURNING mvt_id",
            ("a", _article), ("d", _depot));
        try
        {
            var (statut, corps) = await EnvoyerAsync(Magasiniere, Saisie, HttpMethod.Post, "/api/stock/magasin/sorties",
                new { lieu = _depot, chantier, lignes = new[] { new { ele = _article, quantite = 10m } } });
            Assert.True(statut == 200, $"HTTP {statut} {corps}");
            var origine = corps!.AsArray()[0]!["ent_id"]!.GetValue<long>();
            _crees.Add(origine);
            var correction = new { lignes = new[] { new { ele = _article, quantite = 4m } } };
            (statut, corps) = await EnvoyerAsync(Magasiniere, Saisie, HttpMethod.Post, $"/api/stock/magasin/sorties/{origine}/correction", correction);
            Assert.True(statut == 200, $"HTTP {statut} {corps}");
            var pieces = corps!.AsArray().Select(x => x!["ent_id"]!.GetValue<long>()).ToArray();
            _crees.AddRange(pieces);
            var ids = string.Join(",", pieces.Prepend(origine));
            Assert.Equal(-4m, await ScalaireAsync<decimal>($"SELECT sum(mvt_quantite) FROM stk_mouvement WHERE mvt_lieu_id = {_depot} AND mvt_ent_id IN ({ids})"));
            if (await ScalaireAsync<bool>("SELECT to_regclass('v_liste_consommation') IS NOT NULL"))
                Assert.Equal(4m, await ScalaireAsync<decimal>($"SELECT sum(quantite) FROM v_liste_consommation WHERE chantier_id = {chantier} AND piece_id IN ({ids})"));

            (statut, corps) = await EnvoyerAsync(Magasiniere, Saisie, HttpMethod.Post, $"/api/stock/magasin/sorties/{origine}/correction", correction);
            Assert.NotEqual(200, statut);
            Assert.Equal("STK_CORRECTION_DEJA", corps!["code"]!.GetValue<string>());
        }
        finally
        {
            await ExecuterAsync($"DELETE FROM stk_mouvement WHERE mvt_id = {entree}");
        }
    }

    /// <summary>Écran et onglet des dotations (B1226C-B6 : la requête des articles ne rendait pas le PMP, erreur 500).</summary>
    [Fact]
    public async Task Dotations_lues_avec_leurs_articles()
    {
        if (Connexion is null) return;
        var mvt = await ScalaireAsync<long>("INSERT INTO stk_mouvement (mvt_ele_id, mvt_lieu_id, mvt_date, mvt_quantite, mvt_origine) VALUES (@a, @d, now() - interval '1 hour', 1, 'DOCUMENT') RETURNING mvt_id",
            ("a", _article), ("d", _depot));
        var salarie = await ScalaireAsync<int>("SELECT sal_id FROM salarie WHERE sal_cha_dotation_id IS NULL ORDER BY sal_id LIMIT 1");
        try
        {
            await ExecuterAsync($"UPDATE salarie SET sal_cha_dotation_id = {_depot} WHERE sal_id = {salarie}");
            var (statut, corps) = await EnvoyerAsync(Magasiniere, Saisie, HttpMethod.Get, $"/api/stock/magasin/dotations?salarie={salarie}");
            Assert.True(statut == 200, $"HTTP {statut} {corps}");
            Assert.Contains(corps!["articles"]!.AsArray(), a => a!["id"]!.GetValue<long>() == _article && a["code"] is not null);
        }
        finally
        {
            await ExecuterAsync($"UPDATE salarie SET sal_cha_dotation_id = NULL WHERE sal_id = {salarie}; DELETE FROM stk_mouvement WHERE mvt_id = {mvt}");
        }
    }

    /// <summary>Copie d'un profil : droits et montants de validation repris (B1228A-M1 : refusée, « Élément lié introuvable »).</summary>
    [Fact]
    public async Task Profil_copie_avec_ses_droits_et_ses_montants()
    {
        if (Connexion is null) return;
        await ExecuterAsync($"INSERT INTO limite_validation (lva_pro_id, lva_noeud, lva_piece, lva_cumul, lva_jours) SELECT pro_id, 'documents', 5000, -1, 30 FROM profil WHERE pro_code = '{Lecture}'");
        try
        {
            var source = await ScalaireAsync<Guid>("SELECT pro_id FROM profil WHERE pro_code = @c", ("c", Lecture));
            var (statut, corps) = await EnvoyerAsync("zzmag_admin", Profils.Admin, HttpMethod.Post, "/api/droits/profils", new { code = Copie, libelle = "Essai copie", copie_de = source });
            Assert.True(statut is 200 or 201, $"HTTP {statut} {corps}");
            Assert.Equal(2L, await ScalaireAsync<long>("SELECT count(*) FROM droit_profil JOIN profil ON pro_id = dpr_pro_id WHERE pro_code = @c", ("c", Copie)));
            Assert.Equal(5000m, await ScalaireAsync<decimal>("SELECT lva_piece FROM limite_validation JOIN profil ON pro_id = lva_pro_id WHERE pro_code = @c", ("c", Copie)));
        }
        finally
        {
            await ExecuterAsync($"""
                DELETE FROM limite_validation WHERE lva_pro_id IN (SELECT pro_id FROM profil WHERE pro_code IN ('{Lecture}', '{Copie}'));
                DELETE FROM droit_profil WHERE dpr_pro_id IN (SELECT pro_id FROM profil WHERE pro_code = '{Copie}');
                DELETE FROM profil WHERE pro_code = '{Copie}'
                """);
        }
    }

    /// <summary>Commande fournisseur de 10 validée par l'administrateur, puis réception transformée de la quantité donnée.</summary>
    private async Task<(long Id, long Version)> ReceptionAsync(decimal quantite)
    {
        const string admin = "zzmag_admin";
        var commande = await CreerAsync(admin, Profils.Admin, TypesDocument.ACommande);
        await ExecuterAsync($"""
            UPDATE document SET ent_tiers_id = (SELECT per_id FROM personne ORDER BY per_id LIMIT 1), ent_chantier_id = {_chantier} WHERE ent_id = {commande};
            INSERT INTO document_ligne (lig_ent_id, lig_ordre, lig_tyl_id, lig_code, lig_libelle_html, lig_qte, lig_qte_vendue, lig_unt_code, lig_pa, lig_nat_id, lig_tva_id, lig_type_prix)
              SELECT {commande}, 1, {TL.Element}, 'ZZMAG', 'Essai', 10, 10, ele_unt_stock, 5, ele_nat_id, (SELECT ttv_id FROM taux_tva WHERE ttv_actif AND ttv_categorie = 'N' ORDER BY ttv_defaut DESC, ttv_id LIMIT 1), 'V' FROM element WHERE ele_id = {_article}
            """);
        var (_, c) = await EnvoyerAsync(admin, Profils.Admin, HttpMethod.Get, $"/api/documents/{commande}");
        var (s, v) = await EnvoyerAsync(admin, Profils.Admin, HttpMethod.Post, $"/api/documents/{commande}/valider", new { ent_version = c!["document"]!["ent_version"]!.GetValue<long>() });
        Assert.True(s == 200, $"commande : HTTP {s} {v}");
        var ligne = await ScalaireAsync<long>("SELECT lig_id FROM document_ligne WHERE lig_ent_id = @e AND lig_code = 'ZZMAG'", ("e", commande));
        var (st, r) = await EnvoyerAsync(Magasiniere, Saisie, HttpMethod.Post, $"/api/documents/{commande}/transformer",
            new { cible_tyd_id = await TypeAsync(TypesDocument.AReception), lignes = new[] { new { lig_id = ligne, qte = quantite } } });
        Assert.True(st is 200 or 201, $"transformation : HTTP {st} {r}");
        var id = await ScalaireAsync<long>("SELECT max(lie_cible_ent_id) FROM document_lien WHERE lie_source_ent_id = @e", ("e", commande));
        _crees.Add(id);
        return (id, await ScalaireAsync<long>("SELECT ent_version::bigint FROM document WHERE ent_id = @e", ("e", id)));
    }

    [Fact]
    public async Task Reception_sans_depassement_validee_par_la_magasiniere()
    {
        if (Connexion is null) return;
        var (id, version) = await ReceptionAsync(10);
        var (statut, corps) = await EnvoyerAsync(Magasiniere, Saisie, HttpMethod.Post, $"/api/documents/{id}/valider", new { ent_version = version });
        Assert.True(statut == 200, $"HTTP {statut} {corps}");
    }

    /// <summary>Retour d'une réception (B1226B, Q4) : la magasinière le valide elle-même, un autre compte sans droit non.</summary>
    [Fact]
    public async Task Retour_valide_par_la_magasiniere()
    {
        if (Connexion is null) return;
        var (bl, version) = await ReceptionAsync(10);
        Assert.Equal(200, (await EnvoyerAsync(Magasiniere, Saisie, HttpMethod.Post, $"/api/documents/{bl}/valider", new { ent_version = version })).Statut);
        var ligne = await ScalaireAsync<long>("SELECT lig_id FROM document_ligne WHERE lig_ent_id = @e AND lig_code = 'ZZMAG'", ("e", bl));
        var (st, r) = await EnvoyerAsync(Magasiniere, Saisie, HttpMethod.Post, $"/api/documents/{bl}/transformer",
            new { cible_tyd_id = await TypeAsync(TypesDocument.ARetour), lignes = new[] { new { lig_id = ligne, qte = 2 } } });
        Assert.True(st is 200 or 201, $"transformation : HTTP {st} {r}");
        var retour = await ScalaireAsync<long>("SELECT max(lie_cible_ent_id) FROM document_lien WHERE lie_source_ent_id = @e", ("e", bl));
        _crees.Add(retour);
        version = await ScalaireAsync<long>("SELECT ent_version::bigint FROM document WHERE ent_id = @e", ("e", retour));
        Assert.Equal(403, (await EnvoyerAsync(Comptable, Saisie, HttpMethod.Post, $"/api/documents/{retour}/valider", new { ent_version = version })).Statut);
        var (statut, corps) = await EnvoyerAsync(Magasiniere, Saisie, HttpMethod.Post, $"/api/documents/{retour}/valider", new { ent_version = version });
        Assert.True(statut == 200, $"HTTP {statut} {corps}");
    }

    [Fact]
    public async Task Reception_au_dela_de_la_commande_refusee_au_magasinier_seul()
    {
        if (Connexion is null) return;
        var (id, version) = await ReceptionAsync(14);
        var (statut, corps) = await EnvoyerAsync(Magasiniere, Saisie, HttpMethod.Post, $"/api/documents/{id}/valider", new { ent_version = version });
        Assert.True(statut == 403, $"HTTP {statut} {corps}");
        Assert.Equal(ErreursReception.DepasseeMagasinier, corps!["code"]!.GetValue<string>());
        // Profil qui valide les réceptions : non concerné.
        (statut, corps) = await EnvoyerAsync("zzmag_admin", Profils.Admin, HttpMethod.Post, $"/api/documents/{id}/valider", new { ent_version = version });
        Assert.True(statut == 200, $"HTTP {statut} {corps}");
    }

    /// <summary>
    /// Suppression d'un brouillon (campagne T1223c, lot 11, Q11), par la vraie route : la demande de validation est close avec
    /// son historique ; pièce transformée refusée, demande intacte ; SAISIE n'a pas SUPPRIMER.
    /// </summary>
    [Fact]
    public async Task Suppression_d_un_brouillon_clot_la_demande_de_validation()
    {
        if (Connexion is null) return;
        if (!await ScalaireAsync<bool>("SELECT f_module_actif('crm')")) return;
        const string admin = "zzmag_admin";
        var devis = await CreerAsync(admin, Profils.Admin, TypesDocument.VDevis);
        var cible = await CreerAsync(admin, Profils.Admin, TypesDocument.VDevis);
        var note = await ScalaireAsync<long>("""
            INSERT INTO crm_note (not_nature, not_etat, not_tno_id, not_objet, not_cree_par)
            SELECT 'TACHE', 'A_FAIRE', tno_id, 'ZZMAG validation', 'zzmag' FROM crm_type_note WHERE tno_code = @t RETURNING not_id
            """, ("t", TypesNote.Validation));
        try
        {
            await ExecuterAsync($"""
                INSERT INTO crm_note_lien (nli_not_id, nli_type_element, nli_id_element, nli_principal)
                  SELECT {note}, 'document', COALESCE(ent_groupe_id, ent_id)::text, TRUE FROM document WHERE ent_id = {devis};
                INSERT INTO document_lien (lie_source_ent_id, lie_cible_ent_id, lie_type) VALUES ({devis}, {cible}, 'TRANSFORMATION')
                """);
            Task<string> Etat() => ScalaireAsync<string>("SELECT not_etat FROM crm_note WHERE not_id = @n", ("n", note));

            var (statut, corps) = await EnvoyerAsync(Comptable, Saisie, HttpMethod.Delete, $"/api/documents/{devis}");
            Assert.True(statut == 403, $"HTTP {statut} {corps}");
            (statut, corps) = await EnvoyerAsync(admin, Profils.Admin, HttpMethod.Delete, $"/api/documents/{devis}");
            Assert.True(statut == 409, $"HTTP {statut} {corps}");
            Assert.Equal("DOCUMENT_LIE", corps!["code"]!.GetValue<string>());
            Assert.Equal("A_FAIRE", await Etat());

            await ExecuterAsync($"DELETE FROM document_lien WHERE lie_source_ent_id = {devis}");
            (statut, corps) = await EnvoyerAsync(admin, Profils.Admin, HttpMethod.Delete, $"/api/documents/{devis}");
            Assert.True(statut == 204, $"HTTP {statut} {corps}");
            Assert.Equal("TERMINE", await Etat());
            Assert.Equal(admin, await ScalaireAsync<string>("SELECT nhi_par FROM crm_note_historique WHERE nhi_not_id = @n AND nhi_quoi = @q",
                ("n", note), ("q", HistoriqueNote.Suppression)));
        }
        finally
        {
            await ExecuterAsync($"DELETE FROM crm_note WHERE not_id = {note}");
        }
    }
}
