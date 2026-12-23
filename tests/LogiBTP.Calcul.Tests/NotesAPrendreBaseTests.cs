using LogiBTP.Api.Btp;
using LogiBTP.Crm;
using LogiBTP.Domaine;
using LogiBTP.Notifications.Web;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Npgsql;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Notification des notes à prendre (campagne T1222a, lot 3) contre la base LOGIBTP_TEST_PG : le déclencheur du module CRM
/// écrit l'historique, la source <see cref="SourceNotesAPrendre"/> le lit, <see cref="ServiceNotification"/> publie. Tout se
/// passe dans une transaction annulée ; sans variable d'environnement, les cas ne font rien.
/// </summary>
public sealed class NotesAPrendreBaseTests : IAsyncLifetime
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");
    private const string Alice = "zznap_alice", Bruno = "zznap_bruno", Chloe = "zznap_chloe";
    private static readonly IServiceProvider Portee = new ServiceCollection().BuildServiceProvider();

    private NpgsqlConnection _c = null!;
    private NpgsqlTransaction _tx = null!;
    private LogiBtpContext _db = null!;
    private NotificationDbContext _notifications = null!;
    private int _service, _autreService;
    private long _alice;

    public async Task InitializeAsync()
    {
        if (Connexion is null) return;
        _c = new NpgsqlConnection(Connexion);
        await _c.OpenAsync();
        _tx = await _c.BeginTransactionAsync();
        _db = new LogiBtpContext(new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(_c).UseSnakeCaseNamingConvention().Options);
        _notifications = new NotificationDbContext(new DbContextOptionsBuilder<NotificationDbContext>().UseNpgsql(_c).UseSnakeCaseNamingConvention().Options);
        await _db.Database.UseTransactionAsync(_tx);
        await _notifications.Database.UseTransactionAsync(_tx);
        // Service 1 : Alice et Bruno ; service 2 : Alice et Chloé.
        _service = await ScalaireAsync<int>("INSERT INTO service (srv_code, srv_libelle) VALUES ('ZZNAP1', 'Essai à prendre') RETURNING srv_id");
        _autreService = await ScalaireAsync<int>("INSERT INTO service (srv_code, srv_libelle) VALUES ('ZZNAP2', 'Autre essai') RETURNING srv_id");
        _alice = await MembreAsync(Alice, _service, _autreService);
        await MembreAsync(Bruno, _service);
        await MembreAsync(Chloe, _autreService);
    }

    public async Task DisposeAsync()
    {
        if (Connexion is null) return;
        await _db.DisposeAsync();
        await _notifications.DisposeAsync();
        await _tx.RollbackAsync();
        await _c.DisposeAsync();
    }

    private async Task<T> ScalaireAsync<T>(string sql, params (string Nom, object Valeur)[] p)
    {
        await using var k = new NpgsqlCommand(sql, _c, _tx);
        foreach (var (n, v) in p) k.Parameters.AddWithValue(n, v);
        return (T)(await k.ExecuteScalarAsync())!;
    }

    private async Task ExecuterAsync(string sql, params (string Nom, object Valeur)[] p)
    {
        await using var k = new NpgsqlCommand(sql, _c, _tx);
        foreach (var (n, v) in p) k.Parameters.AddWithValue(n, v);
        await k.ExecuteNonQueryAsync();
    }

    private async Task<long> MembreAsync(string compte, params int[] services)
    {
        var id = await ScalaireAsync<long>("INSERT INTO individu (ind_nom, ind_utilisateur) VALUES (@u, @u) RETURNING ind_id", ("u", compte));
        foreach (var s in services) await ExecuterAsync("INSERT INTO service_membre (sme_srv_id, sme_ind_id) VALUES (@s, @i)", ("s", s), ("i", id));
        return id;
    }

    /// <summary>Note du premier service, sans responsable, créée par Alice (code en majuscules : comparaison sans casse).</summary>
    private Task<long> NoteAsync(string objet = "Rappeler le client", string etat = EtatNote.AFaire, bool prive = false, bool rgpd = false, int ageJours = 0, long? parent = null) =>
        ScalaireAsync<long>("""
            INSERT INTO crm_note (not_nature, not_etat, not_srv_id, not_objet, not_prive, not_rgpd, not_parent_id, not_cree_par, not_cree_le)
            VALUES ('ACTION', @e, @s, @o, @p, @r, nullif(@parent, 0), @a, now() - make_interval(days => @j)) RETURNING not_id
            """, ("e", etat), ("s", _service), ("o", objet), ("p", prive), ("r", rgpd), ("parent", parent ?? 0L),
            ("a", Alice.ToUpperInvariant()), ("j", ageJours));

    private Task ResponsableAsync(long note, long? individu, string par) =>
        ExecuterAsync("UPDATE crm_note SET not_responsable_id = nullif(@i, 0), not_maj_par = @p WHERE not_id = @n", ("i", individu ?? 0L), ("p", par), ("n", note));

    /// <summary>Un passage de la source : notifications produites pour la note, puis publiées (nombre de nouvelles).</summary>
    private async Task<(List<NouvelleNotification> Produites, int Publiees)> PasserAsync(long note, string? connexion = null)
    {
        // Autre chaîne de connexion : autre entrée du cache des modules actifs, partagé par les tests.
        var source = new SourceNotesAPrendre(_db, new ModulesSociete(new SocieteCourante(null, "Essai", connexion ?? Connexion!), _db));
        var produites = (await source.ProduireAsync(Portee, DateTimeOffset.UtcNow, default)).Where(n => n.IdElement == note.ToString()).ToList();
        var service = new ServiceNotification(_notifications, [source], [], NullLogger<ServiceNotification>.Instance);
        return (produites, await service.PublierAsync(produites, default));
    }

    private static string[] Comptes(IEnumerable<NouvelleNotification> n) => [.. n.Select(x => x.Utilisateur).Order()];

    [Fact]
    public async Task Creation_changement_de_service_et_rendu_notifient_les_membres_sauf_l_auteur_une_seule_fois()
    {
        if (Connexion is null) return;
        var note = await NoteAsync();

        // Création par Alice : Bruno seul ; second passage : rien de nouveau.
        var (creation, publiees) = await PasserAsync(note);
        var n = Assert.Single(creation);
        Assert.Equal((Bruno, "crm", "A_PRENDRE", NiveauNotification.Info, $"/crm/note/{note}"), (n.Utilisateur, n.Module, n.Type, n.Niveau, n.Url));
        Assert.Contains("Rappeler le client", n.Titre);
        Assert.Equal(1, publiees);
        Assert.Equal(0, (await PasserAsync(note)).Publiees);

        // Changement de service par Bruno (pas membre du nouveau) : ses deux membres.
        await ExecuterAsync("UPDATE crm_note SET not_srv_id = @s, not_maj_par = @p WHERE not_id = @n", ("s", _autreService), ("p", Bruno), ("n", note));
        var (transfert, transferees) = await PasserAsync(note);
        Assert.Equal([Alice, Chloe], Comptes(transfert));
        Assert.Equal(2, transferees);
        Assert.Equal(0, (await PasserAsync(note)).Publiees);

        // Prise par Alice : plus à prendre ; rendue par Alice : Chloé de nouveau.
        await ResponsableAsync(note, _alice, Alice);
        Assert.Empty((await PasserAsync(note)).Produites);
        await ResponsableAsync(note, null, Alice);
        var (rendu, rendues) = await PasserAsync(note);
        Assert.Equal([Chloe], Comptes(rendu));
        Assert.Equal(1, rendues);
        Assert.Equal(0, (await PasserAsync(note)).Publiees);

        // Autre modification (échéance) : pas un événement.
        await ExecuterAsync("UPDATE crm_note SET not_echeance = now(), not_maj_par = @p WHERE not_id = @n", ("p", Bruno), ("n", note));
        Assert.Equal(0, (await PasserAsync(note)).Publiees);
    }

    [Fact]
    public async Task Evenement_ancien_note_reprise_reponse_close_ou_archivee_ne_notifient_pas()
    {
        if (Connexion is null) return;
        // Plus de 7 jours : note et historique anciens.
        var ancienne = await NoteAsync(ageJours: 8);
        await ExecuterAsync("UPDATE crm_note_historique SET nhi_le = now() - interval '8 days' WHERE nhi_not_id = @n", ("n", ancienne));
        Assert.Empty((await PasserAsync(ancienne)).Produites);
        // Note reprise : ancienne, historique daté du jour.
        var reprise = await NoteAsync(ageJours: 400);
        Assert.Empty((await PasserAsync(reprise)).Produites);
        // Transférée aujourd'hui, elle redevient un événement récent.
        await ExecuterAsync("UPDATE crm_note SET not_srv_id = @s, not_maj_par = @p WHERE not_id = @n", ("s", _autreService), ("p", Alice), ("n", reprise));
        Assert.Equal([Chloe], Comptes((await PasserAsync(reprise)).Produites));

        var mere = await NoteAsync();
        Assert.Empty((await PasserAsync(await NoteAsync(parent: mere))).Produites);
        foreach (var etat in ReglesNote.EtatsClos) Assert.Empty((await PasserAsync(await NoteAsync(etat: etat))).Produites);
        await ExecuterAsync("UPDATE crm_note SET not_archivee_le = now() WHERE not_id = @n", ("n", mere));
        Assert.Empty((await PasserAsync(mere)).Produites);
    }

    [Fact]
    public async Task Note_prise_notifications_a_prendre_traitees_au_passage_suivant()
    {
        if (Connexion is null) return;
        var (prise, libre) = (await NoteAsync(), await NoteAsync());
        await PasserAsync(prise);
        await PasserAsync(libre);
        var service = new ServiceNotification(_notifications, [], [], NullLogger<ServiceNotification>.Instance);
        await service.PublierAsync([new(Bruno, "crm", "CONFIEE", "Essai", TypeElement: "crm_note", IdElement: prise.ToString())], default);
        await ResponsableAsync(prise, _alice, Alice);

        var source = new SourceNotesAPrendre(_db, new ModulesSociete(new SocieteCourante(null, "Essai", Connexion!), _db));
        await source.ProduireAsync(new ServiceCollection().AddSingleton(service).BuildServiceProvider(), DateTimeOffset.UtcNow, default);

        Task<long> ATraiterAsync(long note, string type) => ScalaireAsync<long>(
            "SELECT count(*) FROM notification WHERE ntf_id_element = @n AND ntf_type = @t AND ntf_traitee_le IS NULL", ("n", note.ToString()), ("t", type));
        Assert.Equal(0L, await ATraiterAsync(prise, "A_PRENDRE"));
        Assert.Equal(1L, await ATraiterAsync(prise, "CONFIEE"));
        Assert.Equal(1L, await ATraiterAsync(libre, "A_PRENDRE"));
    }

    [Fact]
    public async Task Note_protegee_notifiee_sans_son_objet()
    {
        if (Connexion is null) return;
        foreach (var note in new[] { await NoteAsync("Objet secret", prive: true), await NoteAsync("Objet secret", rgpd: true) })
        {
            var n = Assert.Single((await PasserAsync(note)).Produites);
            Assert.DoesNotContain("Objet secret", $"{n.Titre} {n.Texte}");
        }
    }

    [Fact]
    public async Task Module_crm_inactif_ne_produit_rien()
    {
        if (Connexion is null) return;
        var note = await NoteAsync();
        await ExecuterAsync("INSERT INTO module_societe (mod_code, mod_libelle, mod_actif) VALUES (@c, @c, FALSE) ON CONFLICT (mod_code) DO UPDATE SET mod_actif = FALSE",
            ("c", ModulesFacultatifs.Crm));
        Assert.Empty((await PasserAsync(note, Connexion + ";Application Name=zznap")).Produites);
    }
}
