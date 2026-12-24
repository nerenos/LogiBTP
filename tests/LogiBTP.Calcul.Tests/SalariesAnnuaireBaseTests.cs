using LogiBTP.Api.Btp;
using LogiBTP.Socle.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Rattachement des salariés à la structure (campagne T1222a, lot 5) contre la base LOGIBTP_TEST_PG :
/// <see cref="SalariesAnnuaire.Synchroniser"/> et la reprise db/1.10. Tout se passe dans une transaction annulée ; sans
/// variable d'environnement, les cas ne font rien.
/// </summary>
public sealed class SalariesAnnuaireBaseTests : IAsyncLifetime
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");

    private NpgsqlConnection _c = null!;
    private NpgsqlTransaction _tx = null!;
    private LogiBtpContext _db = null!;
    private ServiceProvider _sp = null!;
    private long _societe, _agence, _autreAgence, _depot, _individu;

    public async Task InitializeAsync()
    {
        if (Connexion is null) return;
        _c = new NpgsqlConnection(Connexion);
        await _c.OpenAsync();
        _tx = await _c.BeginTransactionAsync();
        _db = new LogiBtpContext(new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(_c).UseSnakeCaseNamingConvention().Options);
        await _db.Database.UseTransactionAsync(_tx);
        _sp = new ServiceCollection().AddSingleton(_db).BuildServiceProvider();
        _societe = await ScalaireAsync<long>("SELECT per_id FROM v_agences_societe WHERE profondeur = 0");
        _agence = await PersonneAsync("ZZRAT1", "AGENCE");
        _autreAgence = await PersonneAsync("ZZRAT2", "AGENCE");
        _depot = await PersonneAsync("ZZRAT3", "DEPOT");
        _individu = await IndividuAsync();
    }

    public async Task DisposeAsync()
    {
        if (Connexion is null) return;
        await _sp.DisposeAsync();
        await _db.DisposeAsync();
        await _tx.RollbackAsync();
        await _c.DisposeAsync();
    }

    private async Task<T> ScalaireAsync<T>(string sql, params (string Nom, object? Valeur)[] p)
    {
        await using var k = new NpgsqlCommand(sql, _c, _tx);
        foreach (var (n, v) in p) k.Parameters.AddWithValue(n, v ?? DBNull.Value);
        return (T)(await k.ExecuteScalarAsync())!;
    }

    private Task<long> PersonneAsync(string code, string niveau) =>
        ScalaireAsync<long>("INSERT INTO personne (per_code, per_niv_code, per_raison_sociale, per_parent_id) VALUES (@c, @n, @c, @p) RETURNING per_id",
            ("c", code), ("n", niveau), ("p", _societe));

    private Task<long> IndividuAsync() => ScalaireAsync<long>("INSERT INTO individu (ind_nom, ind_prenom) VALUES ('ZZRAT', 'Essai') RETURNING ind_id");

    private Task<long> RattacherAsync(long individu, long personne, bool principal = false, bool actif = true) =>
        ScalaireAsync<long>("INSERT INTO rattachement (rat_ind_id, rat_per_id, rat_fonction, rat_principal, rat_actif) VALUES (@i, @p, 'Avant', @r, @a) RETURNING rat_id",
            ("i", individu), ("p", personne), ("r", principal), ("a", actif));

    private Task<int> SalarieAsync(string code, long? individu, long? agence, bool actif = true) =>
        ScalaireAsync<int>("""
            INSERT INTO salarie (sal_code, sal_nom, sal_prenom, sal_poste, sal_statut, sal_date_entree, sal_actif, sal_usage, sal_ind_id, sal_agence_per_id)
            VALUES (@c, 'ZZRAT', 'Essai', 'Maçon', 'INTERIM', DATE '2026-01-05', @a, CASE WHEN @a THEN 'A' ELSE 'S' END, CAST(@i AS bigint), CAST(@g AS int)) RETURNING sal_id
            """, ("c", code), ("a", actif), ("i", individu), ("g", agence));

    private Task SynchroniserAsync(long? agence, string poste = "Maçon", bool actif = true) =>
        SalariesAnnuaire.Synchroniser(_sp, new Dictionary<string, object?>
        {
            ["ind_id"] = _individu, ["nom"] = "ZZRAT", ["prenom"] = "Essai", ["statut"] = "CDI", ["actif"] = actif,
            ["poste"] = poste, ["date_entree"] = "2026-01-05", ["agence"] = agence?.ToString(),
        }, default);

    private async Task<List<(long Id, long Personne, string? Fonction, bool Actif)>> RattachementsAsync(long individu)
    {
        await using var k = new NpgsqlCommand("SELECT rat_id, rat_per_id, rat_fonction, rat_actif FROM rattachement WHERE rat_ind_id = @i ORDER BY rat_id", _c, _tx);
        k.Parameters.AddWithValue("i", individu);
        await using var rd = await k.ExecuteReaderAsync();
        var liste = new List<(long, long, string?, bool)>();
        while (await rd.ReadAsync()) liste.Add((rd.GetInt64(0), rd.GetInt64(1), rd.IsDBNull(2) ? null : rd.GetString(2), rd.GetBoolean(3)));
        return liste;
    }

    [Fact]
    public async Task Sans_agence_rattache_a_la_societe_puis_deplace_a_l_agence_renseignee()
    {
        if (Connexion is null) return;
        await SynchroniserAsync(null);
        var r = Assert.Single(await RattachementsAsync(_individu));
        Assert.Equal((_societe, "Maçon", true), (r.Personne, r.Fonction, r.Actif));
        Assert.True(await IndividusStructure.EstDeLaStructureAsync(_db, _individu, default));

        // Second enregistrement : rien de plus ; agence renseignée : le même rattachement, déplacé ; vidée : il reste.
        await SynchroniserAsync(null);
        Assert.Equal(r, Assert.Single(await RattachementsAsync(_individu)));
        await SynchroniserAsync(_agence);
        Assert.Equal(r with { Personne = _agence }, Assert.Single(await RattachementsAsync(_individu)));
        await SynchroniserAsync(null, "Chef d'équipe");
        Assert.Equal(r with { Personne = _agence, Fonction = "Chef d'équipe" }, Assert.Single(await RattachementsAsync(_individu)));
    }

    [Fact]
    public async Task Deux_rattachements_un_seul_suit_le_salarie()
    {
        if (Connexion is null) return;
        var societe = await RattacherAsync(_individu, _societe);
        var agence = await RattacherAsync(_individu, _agence, principal: true);

        // Agence visée déjà rattachée (violait UNIQUE (rat_ind_id, rat_per_id)) : elle seule est mise à jour.
        await SynchroniserAsync(_societe);
        Assert.Equal([(societe, _societe, "Maçon", true), (agence, _agence, "Avant", true)], await RattachementsAsync(_individu));
        // Autre agence : le principal est déplacé.
        await SynchroniserAsync(_autreAgence, "Grutier");
        Assert.Equal([(societe, _societe, "Maçon", true), (agence, _autreAgence, "Grutier", true)], await RattachementsAsync(_individu));
        // Sans principal : le plus ancien.
        await ScalaireAsync<long>("UPDATE rattachement SET rat_principal = FALSE WHERE rat_id = @r RETURNING rat_id", ("r", agence));
        await SynchroniserAsync(_agence, "Coffreur");
        Assert.Equal([(societe, _agence, "Coffreur", true), (agence, _autreAgence, "Grutier", true)], await RattachementsAsync(_individu));
        // Salarié sorti : tous les rattachements à la structure sont désactivés, sans autre changement.
        await SynchroniserAsync(_agence, "Coffreur", actif: false);
        Assert.Equal([(societe, _agence, "Coffreur", false), (agence, _autreAgence, "Grutier", false)], await RattachementsAsync(_individu));
    }

    [Fact]
    public async Task Rattachement_a_un_depot_sans_agence_pas_de_second_rattachement()
    {
        if (Connexion is null) return;
        var depot = await RattacherAsync(_individu, _depot);
        await SynchroniserAsync(null);
        Assert.Equal((depot, _depot, "Avant", true), Assert.Single(await RattachementsAsync(_individu)));
    }

    private Task<long?> TrouverAsync(string? naissance = null, string nom = "ZZRAT", bool actif = true) =>
        SalariesAnnuaire.TrouverOuCreer(_sp, new Dictionary<string, object?> { ["nom"] = nom, ["prenom"] = "Essai", ["date_naissance"] = naissance, ["actif"] = actif }, default);

    [Fact]
    public async Task Salarie_sans_individu_retrouve_ou_cree()
    {
        if (Connexion is null) return;
        // Homonyme hors de la structure (contact d'un client) : pas repris, un individu est créé.
        var cree = await TrouverAsync("1990-05-04");
        Assert.NotNull(cree);
        Assert.NotEqual(_individu, cree);
        Assert.Equal(new DateOnly(1990, 5, 4), await ScalaireAsync<DateOnly>("SELECT ind_date_naissance FROM individu WHERE ind_id = @i", ("i", cree)));
        // De la structure, sans salarié : repris, casse indifférente ; naissance différente : une autre personne.
        await RattacherAsync(_individu, _agence);
        Assert.Equal(_individu, await TrouverAsync("1990-05-04", "zzrat"));
        await ScalaireAsync<long>("UPDATE individu SET ind_date_naissance = DATE '1970-01-01' WHERE ind_id = @i RETURNING ind_id", ("i", _individu));
        Assert.NotEqual(_individu, await TrouverAsync("1990-05-04"));
        Assert.Equal(_individu, await TrouverAsync());
        // Déjà lié à un salarié : jamais partagé.
        await SalarieAsync("ZZRAT6", _individu, null);
        Assert.NotEqual(_individu, await TrouverAsync());
        Assert.Null(await TrouverAsync(actif: false));
    }

    [Fact]
    public async Task Reprise_rattache_les_salaries_actifs_sans_rattachement_une_seule_fois()
    {
        if (Connexion is null) return;
        var (avecAgence, sorti, inactif) = (await IndividuAsync(), await IndividuAsync(), await IndividuAsync());
        await SalarieAsync("ZZRAT1", _individu, null);
        await SalarieAsync("ZZRAT2", avecAgence, _agence);
        await SalarieAsync("ZZRAT3", sorti, null, actif: false);
        await SalarieAsync("ZZRAT4", inactif, null);
        await SalarieAsync("ZZRAT5", null, null);
        var ancien = await RattacherAsync(inactif, _agence, actif: false);

        var script = await File.ReadAllTextAsync(CasPartages.Chemin("db", "1.10_salaries_rattachement.sql"));
        var messages = new List<string>();
        _c.Notice += (_, e) => messages.Add(e.Notice.MessageText);
        async Task<long> JouerAsync()
        {
            await using (var k = new NpgsqlCommand(script, _c, _tx)) await k.ExecuteNonQueryAsync();
            return await ScalaireAsync<long>("SELECT count(*) FROM rattachement");
        }

        var lignes = await JouerAsync();
        var r = Assert.Single(await RattachementsAsync(_individu));
        Assert.Equal((_societe, "Maçon (intérim)", true), (r.Personne, r.Fonction, r.Actif));
        Assert.Equal(new DateOnly(2026, 1, 5), await ScalaireAsync<DateOnly>("SELECT rat_debut FROM rattachement WHERE rat_id = @r", ("r", r.Id)));
        Assert.Equal(_agence, Assert.Single(await RattachementsAsync(avecAgence)).Personne);
        Assert.Empty(await RattachementsAsync(sorti));
        Assert.Equal((ancien, _agence, "Avant", false), Assert.Single(await RattachementsAsync(inactif)));

        Assert.Equal(lignes, await JouerAsync());
        Assert.Equal(2, messages.Count);
        Assert.StartsWith("Salariés rattachés à la structure : 0 ;", messages[1]);
        Assert.DoesNotContain("(non réactivé) : 0", messages[1]);
    }
}
