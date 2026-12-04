using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using LogiBTP.Api.Btp;
using LogiBTP.Bibliotheque.Web;
using LogiBTP.Documents;
using LogiBTP.Documents.Web;
using LogiBTP.Domaine;
using LogiBTP.Mcp.Web;
using LogiBTP.Socle;
using LogiBTP.Socle.Donnees;
using LogiBTP.Socle.Web;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Hosting.Server;
using Microsoft.AspNetCore.Hosting.Server.Features;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Npgsql;
using LogiBTP.Mcp;
using LogiBTP.Socle.Testing;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Recettes fournies par le cœur (plans/mcp.md, lot 13 ; db/310_mcp_recettes.sql) : valides pour ReglesRecettes avec le
/// catalogue de SpecialisationMcpBtp, un paramètre d'élément (marché, chantier ou pièce) pour le bouton « Demander à
/// l'agent », recettes de rapport limitées aux outils de lecture.
/// </summary>
public partial class McpRecettesBtpTests
{
    [GeneratedRegex("'((?:[^']|'')*)'")]
    private static partial Regex Litteral();

    /// <summary>Recettes du script : huit littéraux par ligne (code, libellé, description, prompt, paramètres, outils, sortie, auteur).</summary>
    public static List<RecetteSaisie> Fournies()
    {
        var sql = File.ReadAllText(CasPartages.Chemin("db", "310_mcp_recettes.sql"));
        var valeurs = sql[sql.IndexOf("VALUES", StringComparison.Ordinal)..sql.LastIndexOf("ON CONFLICT", StringComparison.Ordinal)];
        var l = Litteral().Matches(valeurs).Select(m => m.Groups[1].Value.Replace("''", "'")).ToList();
        Assert.Equal(0, l.Count % 8);
        return Enumerable.Range(0, l.Count / 8).Select(i => l.Skip(i * 8).Take(8).ToList()).Select(x => new RecetteSaisie(x[0], x[1], x[3],
            JsonSerializer.Deserialize<List<ParametreRecette>>(x[4], JsonCalculOptions)!, JsonSerializer.Deserialize<List<string>>(x[5])!, x[6], Description: x[2])).ToList();
    }

    private static readonly JsonSerializerOptions JsonCalculOptions = LogiBTP.Socle.JsonCalcul.Options;

    [Fact]
    public void Recettes_fournies_valides_pour_le_catalogue()
    {
        var specialisation = new SpecialisationMcpBtp();
        var catalogue = specialisation.Outils.Select(o => o.Nom).ToList();
        var recettes = Fournies();
        Assert.Equal(["devis_depuis_modele", "devis_depuis_devis", "oe_metallerie_appro", "controle_devis", "synthese_chantier"], recettes.Select(r => r.Code));
        foreach (var r in recettes)
        {
            Assert.True(ReglesRecettes.ControlerRecette(r, catalogue).Count == 0, $"{r.Code} : {string.Join(",", ReglesRecettes.ControlerRecette(r, catalogue))}");
            Assert.Contains(r.Parametres!, p => p.Type is TypeParametreRecette.Marche or TypeParametreRecette.Chantier or TypeParametreRecette.Document);
            if (r.Sortie == SortieRecette.Rapport)
                Assert.All(r.Outils!, o => Assert.Equal(ClasseOutil.Lecture, specialisation.Outil(o)!.Classe));
        }
        // Marché : OE métallerie ; chantier : synthèse et devis depuis un modèle ; pièce : contrôle et devis depuis un devis.
        Assert.Equal(["oe_metallerie_appro"], recettes.Where(r => r.Parametres!.Any(p => p.Type == TypeParametreRecette.Marche)).Select(r => r.Code));
        Assert.Equal(["devis_depuis_devis", "controle_devis"], recettes.Where(r => r.Parametres!.Any(p => p.Type == TypeParametreRecette.Document)).Select(r => r.Code));
    }

    [Fact]
    public void Types_des_arguments_decrits_par_le_dictionnaire()
    {
        var s = new SpecialisationMcpBtp();
        foreach (var t in new[] { TypeParametreRecette.Marche, TypeParametreRecette.Chantier, TypeParametreRecette.Document, TypeParametreRecette.Periode, TypeParametreRecette.Texte })
            Assert.NotEqual($"mcp.recettes.types.{t}", s.Texte($"mcp.recettes.types.{t}"));
    }
}

/// <summary>
/// Recette de l'essai du 01/12 (plans/mcp-complements.md, lot 19) rejouée par les outils MCP : devis « Fabrication et pose »
/// d'un client, deux tranches (« Service technique » : bordure, surfaçage, garde-corps technique ; « Habitation » : pare-vues)
/// en lignes libres à PV fixé, texte, prix corrigé, pied, puis suppression du brouillon. Le même scénario passe sur serveur
/// simulé (sans base) et sur les vraies routes (base LOGIBTP_TEST_PG, avec le script db/1.1_bibliotheque_provisoire.sql).
/// </summary>
public static class RecetteFabricationPose
{
    public const decimal Bordure = 38.5m, Surfacage = 22m, GardeCorps = 185m, GardeCorpsCorrige = 195m, PareVues = 340m;
    public const decimal HtBrut = 100 * Bordure + 250 * Surfacage + 15 * GardeCorps + 5 * PareVues;
    public const decimal HtCorrige = 100 * Bordure + 250 * Surfacage + 15 * GardeCorpsCorrige + 5 * PareVues;

    public sealed record Resultat(long Id, decimal HtAvantPied, decimal? HtApresPied, int Version);

    private static string Ligne(long id, long parent, string designation, int quantite, string unite, string nature, decimal pv) =>
        $$"""{"id":{{id}},"parent_id":{{parent}},"designation":"{{designation}}","quantite":{{quantite}},"unite":"{{unite}}","nature":"{{nature}}","pv":{{pv.ToString(System.Globalization.CultureInfo.InvariantCulture)}},"tva":20}""";

    private static decimal Ht(JsonObject o) => o["ent_total_ht"]!.GetValue<decimal>();

    /// <summary>Joue la recette par l'outil appelant ; contrôle les totaux à chaque étape et le statut brouillon.</summary>
    public static async Task<Resultat> JouerAsync(Func<string, string, Task<JsonObject>> outil, long tiers, string ml, string m2, string unite, string nature, long? posteDePied)
    {
        var cree = await outil("creer_devis", $$"""{"modele":"COMPLET","tiers_id":{{tiers}},"objet":"Fabrication et pose"}""");
        var id = cree["ent_id"]!.GetValue<long>();
        Assert.Equal(StatutsDocument.Brouillon, cree["statut"]!.GetValue<string>());

        var service = (await outil("ajouter_titre", $$"""{"id":{{id}},"libelle":"Service technique"}"""))["lig_id"]!.GetValue<long>();
        var bordure = (await outil("ajouter_ligne_libre", Ligne(id, service, "Bordure", 100, ml, nature, Bordure)))["lig_id"]!.GetValue<long>();
        await outil("ajouter_ligne_libre", Ligne(id, service, "Surfaçage", 250, m2, nature, Surfacage));
        var gardeCorps = (await outil("ajouter_ligne_libre", Ligne(id, service, "Garde-corps technique", 15, ml, nature, GardeCorps)))["lig_id"]!.GetValue<long>();
        Assert.NotEqual(bordure, gardeCorps);
        var habitation = (await outil("ajouter_titre", $$"""{"id":{{id}},"libelle":"Habitation"}"""))["lig_id"]!.GetValue<long>();
        Assert.NotEqual(service, habitation);
        await outil("ajouter_ligne_libre", Ligne(id, habitation, "Pare-vues", 5, unite, nature, PareVues));
        var texte = await outil("ajouter_texte", $$"""{"id":{{id}},"texte":"Pose comprise, hors raccordements."}""");
        Assert.Equal(HtBrut, Ht(texte));
        Assert.Equal(StatutsDocument.Brouillon, texte["statut"]!.GetValue<string>());

        // Prix corrigé : le garde-corps passe à son PV révisé ; le serveur recalcule.
        var corrige = await outil("modifier_prix", $$"""{"id":{{id}},"lig_id":{{gardeCorps}},"pv":{{GardeCorpsCorrige.ToString(System.Globalization.CultureInfo.InvariantCulture)}}}""");
        Assert.Equal(HtCorrige, Ht(corrige));

        decimal? apres = null;
        if (posteDePied is long poste)
        {
            var pied = await outil("ajouter_pied", $$"""{"id":{{id}},"element_id":{{poste}}}""");
            apres = Ht(pied);
        }
        return new Resultat(id, HtCorrige, apres, 0);
    }
}

/// <summary>Recette du lot 19 sur serveur simulé à état : le devis vit en mémoire, recalculé à chaque PUT.</summary>
public class McpRecetteFabricationPoseTests
{
    private const long Id = 11;

    private sealed class Serveur
    {
        public DocumentCompletBtp? Piece;
        private long _prochain = 100;
        public readonly List<string> Appels = [];

        private static JsonElement J(string json) => JsonDocument.Parse(json).RootElement.Clone();

        private static readonly ElementDetailDto Remise = new(400, 1, "GEN", "E400", "POSTE_PIED", "<p>Remise</p>", "Remise", null, 4, "U", null, "M2",
            J("""[{"unite":"M2","formule":"2"}]"""), new Dictionary<string, decimal?>(), 10m, 1.1m, 11m, 1.2m, 20m, false, 1m, 13.2m, null, true)
        { Poste = new PosteElementDto("HT", "P", "TOTAL_HT", "DEDUCTION", 5m, false, null, null, "REMISE") };

        private static void Recalculer(DocumentCompletBtp d)
        {
            var ht = d.Lignes.Where(l => l.LigTylId == TL.Element).Sum(l => (l.LigQte ?? 0) * (l.LigPv ?? 0));
            foreach (var p in d.Lignes.Where(l => l.LigTylId == TL.PiedHt && l.LigPiedMode == "P"))
                ht -= Math.Round(ht * (p.LigPiedValeur ?? 0) / 100m, 2, MidpointRounding.AwayFromZero);
            d.Document.EntTotalHt = ht;
        }

        public ExecutionOutil Execution(string nom, string arguments)
        {
            var outil = new SpecialisationMcpBtp().Outil(nom)!;
            return new(outil, ServiceMcp.Declares(outil, JsonNode.Parse(arguments)!.AsObject().ToDictionary(kv => kv.Key, kv => kv.Value?.DeepClone())), [],
                (m, chemin, corps, _) => Task.FromResult(Repondre(m, chemin.Split('?')[0], corps)));
        }

        private static ReponseInterne Ok(object o) => new(200, JsonSerializer.Serialize(o, OperationsLignesBtp.Json));

        private ReponseInterne Repondre(string m, string chemin, string? corps)
        {
            Appels.Add($"{m} {chemin}");
            var taux = new List<TauxTva> { new() { TtvId = 7, TtvCode = "N10", TtvTaux = 10m }, new() { TtvId = 8, TtvCode = "N20", TtvTaux = 20m, TtvDefaut = true } };
            switch ($"{m} {chemin}")
            {
                case "GET /api/types-document/V_DEVIS/definition":
                    return Ok(new DefinitionType
                    {
                        Type = new TypeDocument { TydId = 1, TydCode = TypesDocument.VDevis, TydFamille = FamillesDocument.Vente },
                        Statuts = [new StatutDocument { StdId = 1, StdTydId = 1, StdCode = StatutsDocument.Brouillon }],
                        TauxTva = taux, Modeles = [new ModeleDto("COMPLET", "Complet")],
                    });
                case "GET /api/unites":
                    return Ok(new[] { new Unite { UntCode = "ML", UntLibelle = "Mètre linéaire" }, new Unite { UntCode = "M2", UntLibelle = "Mètre carré" }, new Unite { UntCode = "U", UntLibelle = "Unité" } });
                case "GET /api/bibliotheque/natures":
                    return Ok(new[] { new NatureDto(7, "FAB", "Fabrication", null, null, true) });
                case "GET /api/bibliotheque/elements/400": return Ok(Remise);
                case "POST /api/documents/avec-contenu":
                    Piece = JsonSerializer.Deserialize<DocumentCompletBtp>(JsonNode.Parse(corps!)!["contenu"]!.ToJsonString(), OperationsLignesBtp.Json)!;
                    Piece.Document.EntId = Id;
                    Piece.Document.EntStdId = 1;
                    Piece.Document.EntTydId = 1;
                    Piece.Document.EntVersion = 1;
                    return Ok(new { document = Piece });
                case "GET /api/documents/11/verrou": return new(200, "null");
                case "POST /api/documents/11/verrou": return Ok(new { ok = true });
                case "DELETE /api/documents/11/verrou": return new(204, "");
                case "GET /api/documents/11":
                    return Piece is null ? new(404, "{}") : Ok(Piece);
                case "GET /api/documents/11/avertissements": return Ok(Array.Empty<object>());
                case "PUT /api/documents/11":
                    var d = JsonSerializer.Deserialize<DocumentCompletBtp>(corps!, OperationsLignesBtp.Json)!;
                    foreach (var l in d.Lignes.Where(l => l.LigId < 0)) l.LigId = _prochain++;
                    d.Document.EntVersion++;
                    d.Document.EntStdId = 1;
                    Recalculer(d);
                    Piece = d;
                    return Ok(new { document = d, avertissements = Array.Empty<object>() });
                case "DELETE /api/documents/11":
                    Piece = null;
                    return new(204, "");
            }
            return new(404, """{"code":"INTROUVABLE"}""");
        }

        public async Task<JsonObject> OutilAsync(string nom, string arguments)
        {
            var x = Execution(nom, arguments);
            var r = await x.Outil.Execution!(x, default);
            Assert.True(r.Statut == 200, $"{nom} : HTTP {r.Statut} {r.Corps}");
            return JsonNode.Parse(r.Corps)!.AsObject();
        }
    }

    [Fact]
    public async Task Devis_fabrication_et_pose_rejoue_par_les_outils_puis_brouillon_supprime()
    {
        var s = new Serveur();
        var r = await RecetteFabricationPose.JouerAsync(s.OutilAsync, 82, "ML", "M2", "U", "FAB", posteDePied: 400);
        Assert.Equal(Id, r.Id);
        Assert.Equal(13975m, r.HtAvantPied);
        // Remise de 5 % du pied sur le total HT.
        Assert.Equal(13975m - 698.75m, r.HtApresPied);

        // Structure : deux tranches, lignes libres à PV fixé sous leur titre, texte, pied ; jamais validé.
        var p = s.Piece!;
        Assert.Equal(1, p.Document.EntStdId);
        var titres = p.Lignes.Where(l => l.LigTylId == TL.Titre).OrderBy(l => l.LigOrdre).ToList();
        Assert.Equal(["Service technique", "Habitation"], titres.Select(t => t.LigLibelleHtml));
        var libres = p.Lignes.Where(l => l.LigTylId == TL.Element).ToList();
        Assert.Equal(4, libres.Count);
        Assert.All(libres, l => { Assert.Null(l.LigArtId); Assert.True(l.LigPvFixe); Assert.NotNull(l.LigNatId); });
        Assert.Equal([3, 1], titres.Select(t => libres.Count(l => l.LigParentId == t.LigId)));
        Assert.Equal(["ML", "M2", "ML", "U"], libres.OrderBy(l => l.LigId).Select(l => l.LigUntCode));
        Assert.Contains(p.Lignes, l => l.LigTylId == TL.PiedHt);

        // Brouillon supprimé par l'outil (aucune écriture humaine : suppression directe).
        var sup = await s.OutilAsync("supprimer_brouillon", $$"""{"id":{{Id}}}""");
        Assert.True(sup["supprime"]!.GetValue<bool>());
        Assert.Null(s.Piece);
    }
}

/// <summary>
/// Recette du lot 19 contre les vraies routes (base LOGIBTP_TEST_PG avec db/309 et le script de bibliothèque provisoire) :
/// totaux calculés par le serveur, historique entièrement marqué AGENT, suppression du brouillon par l'agent.
/// </summary>
public sealed class McpRecetteFabricationPoseBaseTests : IAsyncLifetime
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");
    private const string Compte = "zzmcp_lot19";
    private const string Delegation = "DZZLOT19";
    private const string Client = "Claude";
    private WebApplication? _app;
    private string _adresse = "";
    private readonly HttpClient _http = new();

    private sealed class DroitsPreparation : IDroits
    {
        private static readonly string[] Retenues = [ActionsDroits.Valider, "APPROUVER", ActionsDroits.Deverrouiller, "DEVALIDER", ActionsDroits.Forcer];

        public Task<string?> PorteeAsync(Utilisateur u, string noeud, string action, CancellationToken ct) =>
            Task.FromResult(u.Agent is not null && Retenues.Contains(action) ? null : (string?)PorteesDroits.Tout);

        public Task<IReadOnlyList<ProfilDroits>> ProfilsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<ProfilDroits>>([]);
    }

    public async Task InitializeAsync()
    {
        if (Connexion is null) return;
        var b = WebApplication.CreateSlimBuilder();
        b.WebHost.UseUrls("http://127.0.0.1:0");
        b.Logging.ClearProviders();
        b.Services.AddSingleton(new SocieteCourante(null, "Essai", Connexion));
        b.Services.AddUniteEcriture();
        void Base(IServiceProvider sp, DbContextOptionsBuilder o) => o.ConfigurerBase(sp).UseSnakeCaseNamingConvention();
        b.Services.AddDbContext<LogiBtpContext>(Base);
        b.Services.AddSingleton<IDroits, DroitsPreparation>();
        b.Services.ConfigureHttpJsonOptions(o =>
        {
            o.SerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower;
            o.SerializerOptions.NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.AllowReadingFromString;
        });
        b.Services.AddModuleDocument<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp, LogiBtpContext, SpecialisationBtp>();
        b.Services.AddModuleBibliotheque<SpecialisationBibliothequeBtp>(Base);
        var app = b.Build();
        app.UseErreursMetier();
        app.Use(async (http, suite) =>
        {
            Utilisateur.Poser(http, new Utilisateur(Compte, "SAISIE") { Agent = new AgentRequete(Delegation, Client) });
            await suite(http);
        });
        var api = app.MapGroup("/api");
        api.MapModuleDocument<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>();
        api.MapModuleBibliotheque();
        api.MapOriginesHistorique();
        await app.StartAsync();
        _app = app;
        _adresse = app.Services.GetRequiredService<IServer>().Features.Get<IServerAddressesFeature>()!.Addresses.First();
    }

    public async Task DisposeAsync()
    {
        _http.Dispose();
        if (_app is null) return;
        await _app.StopAsync();
        await _app.DisposeAsync();
    }

    private async Task<ReponseInterne> EnvoyerAsync(string methode, string chemin, string? corps)
    {
        using var m = new HttpRequestMessage(new HttpMethod(methode), _adresse + chemin);
        if (corps is not null) m.Content = new StringContent(corps, Encoding.UTF8, "application/json");
        using var r = await _http.SendAsync(m);
        return new ReponseInterne((int)r.StatusCode, await r.Content.ReadAsStringAsync());
    }

    private async Task<JsonObject> OutilAsync(string nom, string arguments)
    {
        var outil = new SpecialisationMcpBtp().Outil(nom)!;
        var args = ServiceMcp.Declares(outil, JsonNode.Parse(arguments)!.AsObject().ToDictionary(kv => kv.Key, kv => kv.Value?.DeepClone()));
        var x = new ExecutionOutil(outil, args, [], (m, chemin, corps, _) => EnvoyerAsync(m, chemin, corps));
        var r = await outil.Execution!(x, default);
        Assert.True(r.Statut == 200, $"{nom} : HTTP {r.Statut} {r.Corps}");
        return JsonNode.Parse(r.Corps)!.AsObject();
    }

    private static async Task<T?> ScalaireAsync<T>(string sql, params (string Nom, object Valeur)[] p)
    {
        await using var c = new NpgsqlConnection(Connexion);
        await c.OpenAsync();
        await using var k = new NpgsqlCommand(sql, c);
        foreach (var (n, v) in p) k.Parameters.AddWithValue(n, v);
        return await k.ExecuteScalarAsync() is T t ? t : default;
    }

    [Fact]
    public async Task Devis_fabrication_et_pose_sur_la_base_historique_agent_puis_brouillon_supprime()
    {
        if (Connexion is null) return;
        var tiers = await ScalaireAsync<long>("SELECT per_id FROM personne WHERE per_raison_sociale = 'Claude' ORDER BY per_id LIMIT 1");
        if (tiers == 0) tiers = await ScalaireAsync<long>("SELECT per_id FROM personne WHERE per_niv_code <> 'PARTICULIER' ORDER BY per_id LIMIT 1");
        var nature = await ScalaireAsync<string>("SELECT nat_code FROM nature_element WHERE nat_actif ORDER BY nat_id LIMIT 1");
        // Unités du référentiel : ML, M2 et U si présentes, sinon les premières unités actives (référentiel de la base d'essai).
        var unites = (await ScalaireAsync<string[]>("SELECT array_agg(unt_code ORDER BY (unt_code IN ('ML', 'M2', 'U')) DESC, unt_code) FROM unite WHERE unt_actif")) ?? [];
        string Unite(string voulue, int rang) => unites.Contains(voulue) ? voulue : unites[Math.Min(rang, unites.Length - 1)];
        var poste = await ScalaireAsync<long>("SELECT ele_id FROM element WHERE ele_actif AND ele_type = 'POSTE_PIED' ORDER BY ele_id LIMIT 1");
        Assert.True(tiers > 0 && nature is not null);
        Assert.NotEmpty(unites);

        var r = await RecetteFabricationPose.JouerAsync(OutilAsync, tiers, Unite("ML", 0), Unite("M2", 1), Unite("U", 2), nature!, poste > 0 ? poste : null);
        // Le pied de la bibliothèque, s'il existe, ne fait que diminuer ou majorer le total par une règle du serveur.
        if (r.HtApresPied is decimal apres) Assert.NotEqual(0m, apres);

        // Historique : toutes les écritures marquées AGENT, avec la délégation et le client.
        Assert.True(await ScalaireAsync<long>("SELECT count(*) FROM document_historique WHERE his_ent_id = @id", ("id", r.Id)) > 0);
        Assert.Equal(0L, await ScalaireAsync<long>("""
            SELECT count(*) FROM document_historique
            WHERE his_ent_id = @id AND (his_origine IS DISTINCT FROM 'AGENT' OR his_delegation IS DISTINCT FROM @d OR his_client IS DISTINCT FROM @c)
            """, ("id", r.Id), ("d", Delegation), ("c", Client)));
        Assert.Equal(0L, await ScalaireAsync<long>("SELECT count(*) FROM document WHERE ent_id = @id AND ent_verrouille", ("id", r.Id)));

        var sup = await OutilAsync("supprimer_brouillon", $$"""{"id":{{r.Id}}}""");
        Assert.True(sup["supprime"]!.GetValue<bool>());
        Assert.Equal(0L, await ScalaireAsync<long>("SELECT count(*) FROM document WHERE ent_id = @id", ("id", r.Id)));
    }
}
