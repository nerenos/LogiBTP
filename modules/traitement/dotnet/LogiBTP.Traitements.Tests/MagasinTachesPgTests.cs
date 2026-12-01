using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using LogiBTP.Socle.Web.Traitements;
using LogiBTP.Traitements.Web;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Xunit;

namespace LogiBTP.Traitements.Tests;

/// <summary>
/// Magasin PostgreSQL des tâches : mêmes cas que <c>MagasinTachesMemoireTests</c> du socle, plus la concurrence des prises.
/// Chaque test crée une base jetable (variable LOGIBTP_TEST_PG : connexion d'un compte pouvant créer une base), y charge la
/// mineure 1.1 du module (une base neuve) puis la supprime ; sans variable, les tests ne font rien.
/// </summary>
public sealed class MagasinTachesPgTests : IAsyncLifetime
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");
    private static readonly CancellationToken Ct = CancellationToken.None;
    private readonly string _base = "logibtp_test_traitement_" + Guid.NewGuid().ToString("N")[..10];
    private SocieteCourante _a = null!;
    private SocieteCourante _b = null!;
    private MagasinTachesPg _m = null!;

    private static string Script()
    {
        var dir = new DirectoryInfo(AppContext.BaseDirectory);
        while (dir is not null && !File.Exists(Path.Combine(dir.FullName, "modules", "traitement", "db", "1.1_traitement.sql"))) dir = dir.Parent;
        return File.ReadAllText(Path.Combine(dir!.FullName, "modules", "traitement", "db", "1.1_traitement.sql"));
    }

    private static string Vers(string connexion, string nomBase) => new NpgsqlConnectionStringBuilder(connexion) { Database = nomBase, Pooling = true }.ConnectionString;

    private async Task Admin(string sql)
    {
        await using var c = new NpgsqlConnection(Connexion);
        await c.OpenAsync(Ct);
        await using var cmd = new NpgsqlCommand(sql, c);
        await cmd.ExecuteNonQueryAsync(Ct);
    }

    public async Task InitializeAsync()
    {
        if (Connexion is null) return;
        await Admin($"CREATE DATABASE \"{_base}\"");
        _a = new SocieteCourante("a", "A", Vers(Connexion, _base));
        // « Base existante » : le script est rejouable sans dommage (IF NOT EXISTS), joué deux fois.
        await using var c = new NpgsqlConnection(_a.Connexion);
        await c.OpenAsync(Ct);
        for (var i = 0; i < 2; i++)
        {
            await using var cmd = new NpgsqlCommand(Script(), c);
            await cmd.ExecuteNonQueryAsync(Ct);
        }
        await Admin($"CREATE DATABASE \"{_base}_b\"");
        _b = new SocieteCourante("b", "B", Vers(Connexion, _base + "_b"));
        await using var cb = new NpgsqlConnection(_b.Connexion);
        await cb.OpenAsync(Ct);
        await using var cmdb = new NpgsqlCommand(Script(), cb);
        await cmdb.ExecuteNonQueryAsync(Ct);
        _m = new MagasinTachesPg(TimeProvider.System);
    }

    public async Task DisposeAsync()
    {
        if (Connexion is null) return;
        NpgsqlConnection.ClearAllPools();
        await Admin($"DROP DATABASE IF EXISTS \"{_base}\" WITH (FORCE)");
        await Admin($"DROP DATABASE IF EXISTS \"{_base}_b\" WITH (FORCE)");
    }

    private static DemandeTache Demande(string code = "t.un", string cle = "k", string compte = "alice", bool arretable = true) =>
        new(code, cle, "{}", new DemandeurTraitement(compte, "ADMIN", "G", "root", "d1", "c1"), "noeud/x", "MODIFIER", arretable);

    [Fact]
    public async Task Demande_identique_a_une_attente_rattache_au_lieu_de_creer()
    {
        if (Connexion is null) return;
        var (t1, r1) = await _m.CreerOuRattacherAsync(_a, Demande(), Ct);
        var (t2, r2) = await _m.CreerOuRattacherAsync(_a, Demande(compte: "bob"), Ct);
        var (t3, r3) = await _m.CreerOuRattacherAsync(_a, Demande(compte: "bob"), Ct);
        Assert.False(r1);
        Assert.True(r2);
        Assert.True(r3);
        Assert.Equal(t1.Id, t2.Id);
        Assert.Equal(["bob"], t3.Rattaches);
        Assert.True(t3.Concerne("bob"));
        Assert.Single(await _m.ListerAsync(_a, new FiltreTaches(), Ct));
        Assert.Equal(new DemandeurTraitement("alice", "ADMIN", "G", "root", "d1", "c1"), t1.Demandeur);
        Assert.Equal("noeud/x", t1.Noeud);
        Assert.True(t1.Arretable);
    }

    [Fact]
    public async Task Demande_identique_a_une_tache_en_cours_cree_une_attente_non_prise_tant_que_la_premiere_tourne()
    {
        if (Connexion is null) return;
        var (t1, _) = await _m.CreerOuRattacherAsync(_a, Demande(), Ct);
        var prise = await _m.PrendreAsync(_a, "i1", 5, Ct);
        Assert.Equal(t1.Id, prise!.Id);
        Assert.Equal(EtatsTraitement.EnCours, prise.Etat);
        Assert.NotNull(prise.CommenceLe);
        var (t2, rattachee) = await _m.CreerOuRattacherAsync(_a, Demande(), Ct);
        Assert.False(rattachee);
        Assert.NotEqual(t1.Id, t2.Id);
        Assert.Null(await _m.PrendreAsync(_a, "i1", 5, Ct));
        await _m.TerminerAsync(_a, t1.Id, "{\"n\":1}", EtatsTraitement.Termine, Ct);
        Assert.Equal(t2.Id, (await _m.PrendreAsync(_a, "i1", 5, Ct))!.Id);
    }

    [Fact]
    public async Task Une_tache_bloquee_par_son_identique_laisse_passer_la_suivante_et_l_ordre_est_respecte()
    {
        if (Connexion is null) return;
        var (a1, _) = await _m.CreerOuRattacherAsync(_a, Demande("t.un"), Ct);
        await _m.PrendreAsync(_a, "i", 5, Ct);
        await _m.CreerOuRattacherAsync(_a, Demande("t.un"), Ct);
        var (autre, _) = await _m.CreerOuRattacherAsync(_a, Demande("t.deux"), Ct);
        Assert.Equal(autre.Id, (await _m.PrendreAsync(_a, "i", 5, Ct))!.Id);
        Assert.NotEqual(a1.Id, autre.Id);
    }

    [Fact]
    public async Task La_plus_ancienne_est_prise_d_abord()
    {
        if (Connexion is null) return;
        var (premiere, _) = await _m.CreerOuRattacherAsync(_a, Demande(cle: "1"), Ct);
        var (seconde, _) = await _m.CreerOuRattacherAsync(_a, Demande(cle: "2"), Ct);
        Assert.Equal(premiere.Id, (await _m.PrendreAsync(_a, "i", 5, Ct))!.Id);
        Assert.Equal(seconde.Id, (await _m.PrendreAsync(_a, "i", 5, Ct))!.Id);
    }

    [Fact]
    public async Task Plafond_de_taches_en_cours_par_base()
    {
        if (Connexion is null) return;
        for (var i = 0; i < 3; i++) await _m.CreerOuRattacherAsync(_a, Demande(cle: $"k{i}"), Ct);
        Assert.NotNull(await _m.PrendreAsync(_a, "i", 2, Ct));
        Assert.NotNull(await _m.PrendreAsync(_a, "i", 2, Ct));
        Assert.Null(await _m.PrendreAsync(_a, "i", 2, Ct));
    }

    [Fact]
    public async Task Deux_bases_sont_independantes()
    {
        if (Connexion is null) return;
        var (ta, _) = await _m.CreerOuRattacherAsync(_a, Demande(), Ct);
        var (tb, rattachee) = await _m.CreerOuRattacherAsync(_b, Demande(), Ct);
        Assert.False(rattachee);
        Assert.NotEqual(ta.Id, tb.Id);
        Assert.NotNull(await _m.PrendreAsync(_a, "i", 1, Ct));
        Assert.NotNull(await _m.PrendreAsync(_b, "i", 1, Ct));
        Assert.Null(await _m.LireAsync(_b, ta.Id, Ct));
    }

    [Fact]
    public async Task Resultat_trop_gros_refuse()
    {
        if (Connexion is null) return;
        var (t, _) = await _m.CreerOuRattacherAsync(_a, Demande(), Ct);
        await _m.PrendreAsync(_a, "i", 1, Ct);
        var gros = "\"" + new string('x', LimitesTraitement.TailleMaxResultat) + "\"";
        await Assert.ThrowsAsync<ArgumentException>(() => _m.TerminerAsync(_a, t.Id, gros, EtatsTraitement.Termine, Ct));
        var fin = await _m.TerminerAsync(_a, t.Id, "{\"n\":1}", EtatsTraitement.Termine, Ct);
        Assert.Equal(EtatsTraitement.Termine, fin.Etat);
        Assert.NotNull(fin.FiniLe);
        Assert.Contains("\"n\"", fin.Resultat);
        await Assert.ThrowsAsync<InvalidOperationException>(() => _m.TerminerAsync(_a, t.Id, null, EtatsTraitement.Termine, Ct));
    }

    [Fact]
    public async Task Avancement_battement_et_arret_lu_au_battement()
    {
        if (Connexion is null) return;
        var (t, _) = await _m.CreerOuRattacherAsync(_a, Demande(), Ct);
        await _m.PrendreAsync(_a, "i", 1, Ct);
        Assert.False(await _m.AvancerAsync(_a, t.Id, new AvancementTraitement("pièces", 3, 12), Ct));
        var lue = await _m.LireAsync(_a, t.Id, Ct);
        Assert.Equal(25, lue!.Pourcentage);
        Assert.Equal("i", lue.Instance);
        Assert.Equal("pièces", lue.Etape);
        Assert.NotNull(lue.Battement);
        await _m.DemanderArretAsync(_a, t.Id, Ct);
        Assert.True(await _m.AvancerAsync(_a, t.Id, new AvancementTraitement("pièces", 4, 12), Ct));
        await Assert.ThrowsAsync<ExceptionMetier>(() => _m.AvancerAsync(_a, Guid.NewGuid(), new AvancementTraitement(null, 0, 0), Ct));
    }

    [Fact]
    public async Task Arret_d_une_attente_d_une_arretable_et_refus_d_une_non_arretable()
    {
        if (Connexion is null) return;
        var (attente, _) = await _m.CreerOuRattacherAsync(_a, Demande(cle: "a"), Ct);
        Assert.Equal(EtatsTraitement.Arrete, (await _m.DemanderArretAsync(_a, attente.Id, Ct)).Etat);
        var (non, _) = await _m.CreerOuRattacherAsync(_a, Demande(cle: "n", arretable: false), Ct);
        await _m.PrendreAsync(_a, "i", 5, Ct);
        var e = await Assert.ThrowsAsync<ExceptionMetier>(() => _m.DemanderArretAsync(_a, non.Id, Ct));
        Assert.Equal(ErreursTraitement.TraitementNonArretable, e.Code);
        var inconnu = await Assert.ThrowsAsync<ExceptionMetier>(() => _m.DemanderArretAsync(_a, Guid.NewGuid(), Ct));
        Assert.Equal(ErreursTraitement.TraitementIntrouvable, inconnu.Code);
        var (arretable, _) = await _m.CreerOuRattacherAsync(_a, Demande(cle: "ok"), Ct);
        await _m.PrendreAsync(_a, "i", 5, Ct);
        var demandee = await _m.DemanderArretAsync(_a, arretable.Id, Ct);
        Assert.Equal(EtatsTraitement.EnCours, demandee.Etat);
        Assert.True(demandee.ArretDemande);
    }

    [Fact]
    public async Task Erreur_masquee_et_tronquee()
    {
        if (Connexion is null) return;
        var (t, _) = await _m.CreerOuRattacherAsync(_a, Demande(), Ct);
        var fin = await _m.EchouerAsync(_a, t.Id, "ECHEC", "contact jean@exemple.fr " + new string('y', 3000), Ct);
        Assert.Equal(EtatsTraitement.Erreur, fin.Etat);
        Assert.Equal("ECHEC", fin.ErreurCode);
        Assert.DoesNotContain("jean@exemple.fr", fin.ErreurMessage);
        Assert.True(fin.ErreurMessage!.Length <= LimitesTraitement.LongueurMaxMessage);
        await Assert.ThrowsAsync<InvalidOperationException>(() => _m.EchouerAsync(_a, t.Id, "X", "y", Ct));
    }

    [Fact]
    public async Task Interruption_des_battements_perimes_liste_et_purge()
    {
        if (Connexion is null) return;
        var (t, _) = await _m.CreerOuRattacherAsync(_a, Demande(compte: "alice"), Ct);
        await _m.CreerOuRattacherAsync(_a, Demande(cle: "autre", compte: "bob"), Ct);
        await _m.PrendreAsync(_a, "i", 5, Ct);
        Assert.Equal(0, await _m.InterrompreAsync(_a, DateTimeOffset.UtcNow.AddMinutes(-5), Ct));
        Assert.Equal(1, await _m.InterrompreAsync(_a, DateTimeOffset.UtcNow.AddMinutes(5), Ct));
        Assert.Equal(EtatsTraitement.Interrompu, (await _m.LireAsync(_a, t.Id, Ct))!.Etat);
        Assert.Single(await _m.ListerAsync(_a, new FiltreTaches(Compte: "bob"), Ct));
        Assert.Single(await _m.ListerAsync(_a, new FiltreTaches(Etats: [EtatsTraitement.Interrompu]), Ct));
        Assert.Equal(2, (await _m.ListerAsync(_a, new FiltreTaches(DepuisLe: DateTimeOffset.UtcNow.AddMinutes(-1)), Ct)).Count);
        Assert.Single(await _m.ListerAsync(_a, new FiltreTaches(DepuisLe: DateTimeOffset.UtcNow.AddMinutes(1)), Ct));
        Assert.Equal(1, await _m.PurgerAsync(_a, DateTimeOffset.UtcNow.AddDays(1), Ct));
    }

    [Fact]
    public async Task Prises_concurrentes_ne_prennent_jamais_la_meme_tache_ni_ne_depassent_le_plafond()
    {
        if (Connexion is null) return;
        for (var i = 0; i < 6; i++) await _m.CreerOuRattacherAsync(_a, Demande(cle: $"k{i}"), Ct);
        var prises = await Task.WhenAll(Enumerable.Range(0, 8).Select(i => _m.PrendreAsync(_a, $"i{i}", 3, Ct)));
        var ids = prises.Where(p => p is not null).Select(p => p!.Id).ToList();
        Assert.Equal(3, ids.Count);
        Assert.Equal(ids.Count, ids.Distinct().Count());
    }

    [Fact]
    public async Task Creations_concurrentes_identiques_donnent_une_seule_attente()
    {
        if (Connexion is null) return;
        var r = await Task.WhenAll(Enumerable.Range(0, 8).Select(i => _m.CreerOuRattacherAsync(_a, Demande(compte: $"u{i}"), Ct)));
        Assert.Single(r.Select(x => x.Tache.Id).Distinct());
        Assert.Single(r, x => !x.Rattachee);
        Assert.Single(await _m.ListerAsync(_a, new FiltreTaches(), Ct));
    }

    [Fact]
    public void Enregistrement_du_module_remplace_le_magasin_en_memoire_de_AddTraitements()
    {
        var services = new ServiceCollection();
        services.AddModuleTraitement();
        services.AddTraitements();
        using var sp = services.BuildServiceProvider();
        Assert.IsType<MagasinTachesPg>(sp.GetRequiredService<IMagasinTaches>());
    }
}
