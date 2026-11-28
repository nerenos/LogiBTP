using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using LogiBTP.Socle.Web.Traitements;
using LogiBTP.Traitements.Web;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Npgsql;
using Xunit;

namespace LogiBTP.Traitements.Tests;

/// <summary>
/// Suivi des tâches (lecture, liste, arrêt, relance), reprise au démarrage et purge, sur le magasin PostgreSQL d'une base
/// jetable (variable LOGIBTP_TEST_PG ; sans variable, les cas qui touchent la base ne font rien).
/// </summary>
public sealed class RoutesTraitementsTests : IAsyncLifetime
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");
    private static readonly CancellationToken Ct = CancellationToken.None;
    private readonly string _base = "logibtp_test_suivi_" + Guid.NewGuid().ToString("N")[..10];
    private SocieteCourante _a = null!;
    private MagasinTachesPg _m = null!;
    private ServiceSuiviTraitements _s = null!;
    private Func<string, string, bool> _autorise = (_, _) => false;

    private static readonly Utilisateur Alice = new("alice", "COMMERCIAL");
    private static readonly Utilisateur Bob = new("bob", "COMMERCIAL");
    private static readonly Utilisateur Admin = new("root", Profils.Admin);

    private sealed class Horloge(DateTimeOffset maintenant) : TimeProvider
    {
        public override DateTimeOffset GetUtcNow() => maintenant;
    }

    private sealed class DroitsTest(Func<string, string, bool> autorise) : IDroits
    {
        public Task<string?> PorteeAsync(Utilisateur u, string noeud, string action, CancellationToken ct) => Task.FromResult<string?>(autorise(noeud, action) ? "TOUT" : null);
        public Task<IReadOnlyList<ProfilDroits>> ProfilsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<ProfilDroits>>([]);
    }

    private sealed class TraitementTest : ITraitementLong
    {
        public string Code => "t.un";
        public bool Arretable => true;
        public string CleDePerimetre(JsonElement p) => p.ValueKind == JsonValueKind.Object && p.TryGetProperty("cle", out var c) ? c.GetString()! : "k";
        public Task<JsonNode?> ExecuterAsync(ContexteTraitement c, CancellationToken ct) => Task.FromResult<JsonNode?>(null);
    }

    private static async Task Rejouer(string connexion)
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "modules", "traitement", "db", "1.1_traitement.sql"))) dir = dir.Parent;
        await using var c = new NpgsqlConnection(connexion);
        await c.OpenAsync(Ct);
        await using var cmd = new NpgsqlCommand(File.ReadAllText(Path.Combine(dir!.FullName, "modules", "traitement", "db", "1.1_traitement.sql")), c);
        await cmd.ExecuteNonQueryAsync(Ct);
    }

    public async Task InitializeAsync()
    {
        if (Connexion is null) return;
        await using (var c = new NpgsqlConnection(Connexion))
        {
            await c.OpenAsync(Ct);
            await using var cmd = new NpgsqlCommand($"CREATE DATABASE \"{_base}\"", c);
            await cmd.ExecuteNonQueryAsync(Ct);
        }
        _a = new SocieteCourante("a", "A", new NpgsqlConnectionStringBuilder(Connexion) { Database = _base, Pooling = true }.ConnectionString);
        await Rejouer(_a.Connexion);
        _m = new MagasinTachesPg(TimeProvider.System);
        _s = Service(_m);
    }

    public async Task DisposeAsync()
    {
        if (Connexion is null) return;
        NpgsqlConnection.ClearAllPools();
        await using var c = new NpgsqlConnection(Connexion);
        await c.OpenAsync(Ct);
        await using var cmd = new NpgsqlCommand($"DROP DATABASE IF EXISTS \"{_base}\" WITH (FORCE)", c);
        await cmd.ExecuteNonQueryAsync(Ct);
    }

    private ServiceSuiviTraitements Service(MagasinTachesPg magasin)
    {
        var options = Microsoft.Extensions.Options.Options.Create(new OptionsTraitements { IntervallePrise = TimeSpan.FromHours(1) });
        var registre = new RegistreTraitements([new TraitementTest()]);
        var diffusion = new DiffusionTraitements(new Diffuseur(), options, TimeProvider.System);
        var sp = new ServiceCollection().BuildServiceProvider();
        var executeur = new ExecuteurTraitements(sp, magasin, registre, diffusion, options,
            Microsoft.Extensions.Options.Options.Create(new OptionsSocietes()), NullLogger<ExecuteurTraitements>.Instance, TimeProvider.System);
        var soumission = new ServiceTraitements(registre, magasin, diffusion, executeur);
        return new ServiceSuiviTraitements(magasin, soumission, diffusion, Microsoft.Extensions.Options.Options.Create(new OptionsModuleTraitement()),
            TimeProvider.System, new DroitsTest((n, a) => _autorise(n, a)));
    }

    private static DemandeTache Demande(string compte, string cle = "k", string code = "t.un") =>
        new(code, cle, "{\"cle\":\"" + cle + "\"}", new DemandeurTraitement(compte, "COMMERCIAL"), "noeud/x", "MODIFIER", true);

    private async Task<Tache> Creer(string compte, string cle = "k") => (await _m.CreerOuRattacherAsync(_a, Demande(compte, cle), Ct)).Tache;

    private static async Task<ExceptionMetier> Refus(Func<Task> action) => await Assert.ThrowsAsync<ExceptionMetier>(action);

    [Fact]
    public async Task Lecture_demandeur_administrateur_et_droit_du_noeud_enregistre()
    {
        if (Connexion is null) return;
        var t = await Creer("alice");
        Assert.Equal(t.Id, (await _s.LireAsync(_a, Alice, t.Id, Ct)).Id);
        Assert.Equal(t.Id, (await _s.LireAsync(_a, Admin, t.Id, Ct)).Id);
        // Un tiers sans le droit du nœud : introuvable (l'existence n'est pas révélée).
        var e = await Refus(() => _s.LireAsync(_a, Bob, t.Id, Ct));
        Assert.Equal(404, e.Statut);
        Assert.Equal(ErreursTraitement.TraitementIntrouvable, e.Code);
        // Avec le droit du nœud et de l'action de la route d'origine : lisible.
        _autorise = (n, a) => n == "noeud/x" && a == "MODIFIER";
        Assert.Equal(t.Id, (await _s.LireAsync(_a, Bob, t.Id, Ct)).Id);
        _autorise = (n, _) => n == "autre";
        await Refus(() => _s.LireAsync(_a, Bob, t.Id, Ct));
    }

    [Fact]
    public async Task Tache_inconnue_est_introuvable()
    {
        if (Connexion is null) return;
        var e = await Refus(() => _s.LireAsync(_a, Admin, Guid.NewGuid(), Ct));
        Assert.Equal(ErreursTraitement.TraitementIntrouvable, e.Code);
    }

    [Fact]
    public async Task Rattache_lit_la_tache_et_la_voit_dans_sa_liste()
    {
        if (Connexion is null) return;
        await Creer("alice");
        var (t, rattachee) = await _m.CreerOuRattacherAsync(_a, Demande("bob"), Ct);
        Assert.True(rattachee);
        var vue = await _s.LireAsync(_a, Bob, t.Id, Ct);
        Assert.True(vue.Rattachee);
        Assert.Single(await _s.ListerAsync(_a, Bob, Ct));
    }

    [Fact]
    public async Task Liste_miennes_pour_un_utilisateur_et_toutes_pour_l_administrateur()
    {
        if (Connexion is null) return;
        await Creer("alice", "1");
        await Creer("alice", "2");
        await Creer("bob", "3");
        Assert.Equal(2, (await _s.ListerAsync(_a, Alice, Ct)).Count);
        Assert.Single(await _s.ListerAsync(_a, Bob, Ct));
        Assert.Equal(3, (await _s.ListerAsync(_a, Admin, Ct)).Count);
    }

    [Fact]
    public async Task Arret_refuse_a_un_tiers_meme_avec_le_droit_de_lecture_permis_au_demandeur_et_a_l_administrateur()
    {
        if (Connexion is null) return;
        _autorise = (_, _) => true;
        var t = await Creer("alice", "1");
        var e = await Refus(() => _s.ArreterAsync(_a, Bob, t.Id, Ct));
        Assert.Equal(403, e.Statut);
        Assert.Equal(EtatsTraitement.EnAttente, (await _m.LireAsync(_a, t.Id, Ct))!.Etat);
        Assert.Equal(EtatsTraitement.Arrete, (await _s.ArreterAsync(_a, Alice, t.Id, Ct)).Etat);
        var t2 = await Creer("alice", "2");
        Assert.Equal(EtatsTraitement.Arrete, (await _s.ArreterAsync(_a, Admin, t2.Id, Ct)).Etat);
        var e2 = await Refus(() => _s.ArreterAsync(_a, Alice, t2.Id, Ct));
        Assert.Equal(ErreursTraitement.TraitementNonArretable, e2.Code);
    }

    [Fact]
    public async Task Relance_d_une_tache_finie_cree_une_tache_identique_et_refuse_une_tache_active()
    {
        if (Connexion is null) return;
        var t = await Creer("alice", "9");
        var e = await Refus(() => _s.RelancerAsync(_a, Alice, t.Id, Ct));
        Assert.Equal(409, e.Statut);
        Assert.Equal(ErreursTraitement.TraitementNonRelancable, e.Code);
        await _s.ArreterAsync(_a, Alice, t.Id, Ct);
        await Refus(() => _s.RelancerAsync(_a, Bob, t.Id, Ct));
        var reponse = await _s.RelancerAsync(_a, Alice, t.Id, Ct);
        var accepte = Assert.IsType<Accepted<InstantaneTache>>(reponse);
        Assert.NotEqual(t.Id, accepte.Value!.Id);
        var neuve = (await _m.LireAsync(_a, accepte.Value.Id, Ct))!;
        Assert.Equal(("t.un", "9", "noeud/x", "MODIFIER"), (neuve.Code, neuve.Cle, neuve.Noeud, neuve.Action));
        Assert.Equal(EtatsTraitement.EnAttente, neuve.Etat);
        Assert.Equal("alice", neuve.Demandeur.Code);
    }

    private OptionsSocietes Societes() => new() { Principale = _a.Connexion };

    private static IOptions<OptionsModuleTraitement> Reglages(Action<OptionsModuleTraitement>? r = null)
    {
        var o = new OptionsModuleTraitement();
        r?.Invoke(o);
        return Microsoft.Extensions.Options.Options.Create(o);
    }

    [Fact]
    public async Task Demarrage_interrompt_la_tache_en_cours_perimee_laisse_la_vivante_et_les_attentes()
    {
        if (Connexion is null) return;
        await Creer("alice", "1");
        await Creer("alice", "2");
        await Creer("alice", "3");
        var enCours = await _m.PrendreAsync(_a, "i1", 5, Ct);
        await Creer("alice", "4");
        Assert.NotNull(enCours);
        // Battement récent : l'instance est vivante, la tâche reste en cours.
        var vivante = new DemarrageTraitements(_m, Microsoft.Extensions.Options.Options.Create(Societes()), Reglages(), NullLogger<DemarrageTraitements>.Instance, TimeProvider.System);
        Assert.Equal(0, await vivante.ReprendreAsync(Ct));
        Assert.Equal(EtatsTraitement.EnCours, (await _m.LireAsync(_a, enCours!.Id, Ct))!.Etat);
        // Dix minutes plus tard sans battement : interrompue ; les attentes ne sont pas touchées (la file les reprend).
        var plusTard = new DemarrageTraitements(_m, Microsoft.Extensions.Options.Options.Create(Societes()), Reglages(), NullLogger<DemarrageTraitements>.Instance,
            new Horloge(DateTimeOffset.UtcNow.AddMinutes(10)));
        Assert.Equal(1, await plusTard.ReprendreAsync(Ct));
        var lue = (await _m.LireAsync(_a, enCours.Id, Ct))!;
        Assert.Equal(EtatsTraitement.Interrompu, lue.Etat);
        Assert.NotNull(lue.FiniLe);
        var attentes = (await _m.ListerAsync(_a, new FiltreTaches(), Ct)).Count(x => x.Etat == EtatsTraitement.EnAttente);
        Assert.Equal(3, attentes);
        Assert.NotNull(await _m.PrendreAsync(_a, "i2", 5, Ct));
    }

    [Fact]
    public async Task Demarrage_d_une_base_injoignable_n_arrete_pas_le_demarrage()
    {
        var societes = new OptionsSocietes { Principale = "Host=127.0.0.1;Port=1;Database=absente;Timeout=1" };
        var demarrage = new DemarrageTraitements(new MagasinTachesPg(TimeProvider.System), Microsoft.Extensions.Options.Options.Create(societes), Reglages(),
            NullLogger<DemarrageTraitements>.Instance, TimeProvider.System);
        Assert.Equal(0, await demarrage.ReprendreAsync(Ct));
    }

    [Fact]
    public async Task Purge_selon_la_date_de_fin_garde_les_actives_et_les_recentes()
    {
        if (Connexion is null) return;
        var passe = new MagasinTachesPg(new Horloge(DateTimeOffset.UtcNow.AddDays(-40)));
        var (vieille, _) = await passe.CreerOuRattacherAsync(_a, Demande("alice", "v"), Ct);
        await passe.PrendreAsync(_a, "i", 5, Ct);
        await passe.TerminerAsync(_a, vieille.Id, null, EtatsTraitement.Termine, Ct);
        var recente = await Creer("alice", "r");
        await _m.PrendreAsync(_a, "i", 5, Ct);
        await _m.TerminerAsync(_a, recente.Id, null, EtatsTraitement.Termine, Ct);
        var active = await Creer("alice", "a");
        var purge = new PurgeTraitements(_m, Microsoft.Extensions.Options.Options.Create(Societes()), Reglages(), NullLogger<PurgeTraitements>.Instance, TimeProvider.System);
        Assert.Equal(1, await purge.PurgerAsync(Ct));
        Assert.Null(await _m.LireAsync(_a, vieille.Id, Ct));
        Assert.NotNull(await _m.LireAsync(_a, recente.Id, Ct));
        Assert.NotNull(await _m.LireAsync(_a, active.Id, Ct));
        // La durée est une option : à 1 jour, la tâche finie à l'instant reste, la vieille de 40 jours est déjà partie.
        Assert.Equal(0, await purge.PurgerAsync(Ct));
    }

    [Fact]
    public void Prochain_passage_de_purge_est_la_prochaine_occurrence_de_l_heure()
    {
        var decalage = TimeSpan.FromHours(1);
        Assert.Equal(new DateTimeOffset(2026, 11, 29, 3, 0, 0, decalage), PurgeTraitements.ProchainPassage(new DateTimeOffset(2026, 11, 29, 1, 30, 0, decalage), 3));
        Assert.Equal(new DateTimeOffset(2026, 11, 30, 3, 0, 0, decalage), PurgeTraitements.ProchainPassage(new DateTimeOffset(2026, 11, 29, 3, 0, 0, decalage), 3));
        Assert.Equal(new DateTimeOffset(2026, 11, 30, 3, 0, 0, decalage), PurgeTraitements.ProchainPassage(new DateTimeOffset(2026, 11, 29, 22, 0, 0, decalage), 3));
    }

    [Fact]
    public void La_vue_rend_les_champs_lus_par_le_client_en_snake_case()
    {
        var t = new Tache
        {
            Id = Guid.NewGuid(), Code = "t.un", Etat = EtatsTraitement.Erreur, Faits = 3, Total = 6, Resultat = "{\"n\":1}",
            ErreurCode = "X", ErreurMessage = "boum", Demandeur = new DemandeurTraitement("alice", "COMMERCIAL"),
        };
        var json = JsonSerializer.SerializeToNode(VueTache.De(t, Alice), JsonCalcul.Web)!.AsObject();
        foreach (var champ in new[] { "id", "code", "etat", "faits", "total", "pourcentage", "resultat", "erreur_code", "erreur_message", "peut_arreter", "peut_relancer" })
            Assert.True(json.ContainsKey(champ), champ);
        Assert.Equal(50, (int)json["pourcentage"]!);
        Assert.Equal(1, (int)json["resultat"]!["n"]!);
        Assert.Equal("boum", (string)json["erreur_message"]!);
        Assert.True((bool)json["peut_relancer"]!);
        Assert.False((bool)json["peut_arreter"]!);
        Assert.False((bool)JsonSerializer.SerializeToNode(VueTache.De(t, Bob), JsonCalcul.Web)!["peut_relancer"]!);
    }
}
