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
/// Tâches confiées et demandes de validation (campagne T1223a, lot 7) contre la base LOGIBTP_TEST_PG, dans une transaction
/// annulée : <see cref="SourceTachesConfiees"/> notifie le responsable et les destinataires sauf l'auteur, une fois par
/// événement ; <see cref="SpecialisationBtp.CloreDemandesValidationAsync"/> termine les demandes liées à la pièce validée.
/// Sans variable d'environnement, les cas ne font rien.
/// </summary>
public sealed class TachesConfieesBaseTests : IAsyncLifetime
{
    private static readonly string? Connexion = Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG");
    private const string Alice = "zztc_alice", Bruno = "zztc_bruno", Chloe = "zztc_chloe";
    private static readonly IServiceProvider Portee = new ServiceCollection().BuildServiceProvider();

    private NpgsqlConnection _c = null!;
    private NpgsqlTransaction _tx = null!;
    private LogiBtpContext _db = null!;
    private NotificationDbContext _notifications = null!;
    private long _alice, _bruno, _chloe;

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
        _alice = await IndividuAsync(Alice);
        _bruno = await IndividuAsync(Bruno);
        _chloe = await IndividuAsync(Chloe);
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

    private Task<long> IndividuAsync(string compte) =>
        ScalaireAsync<long>("INSERT INTO individu (ind_nom, ind_utilisateur) VALUES (@u, @u) RETURNING ind_id", ("u", compte));

    /// <summary>Tâche créée par Alice (code en majuscules : comparaison sans casse), confiée à un responsable.</summary>
    private Task<long> NoteAsync(long responsable, string objet = "Chiffrer la variante") =>
        ScalaireAsync<long>("""
            INSERT INTO crm_note (not_nature, not_etat, not_responsable_id, not_objet, not_cree_par)
            VALUES ('TACHE', 'A_FAIRE', @r, @o, @a) RETURNING not_id
            """, ("r", responsable), ("o", objet), ("a", Alice.ToUpperInvariant()));

    private async Task<(List<NouvelleNotification> Produites, int Publiees)> PasserAsync(long note)
    {
        var source = new SourceTachesConfiees(_db, new ModulesSociete(new SocieteCourante(null, "Essai", Connexion!), _db));
        var produites = (await source.ProduireAsync(Portee, DateTimeOffset.UtcNow, default)).Where(n => n.IdElement == note.ToString()).ToList();
        var service = new ServiceNotification(_notifications, [source], [], NullLogger<ServiceNotification>.Instance);
        return (produites, await service.PublierAsync(produites, default));
    }

    private static string[] Comptes(IEnumerable<NouvelleNotification> n) => [.. n.Select(x => x.Utilisateur).Order()];

    [Fact]
    public async Task Responsable_et_destinataire_notifies_sauf_l_auteur_une_fois_par_evenement()
    {
        if (Connexion is null) return;
        if (!await ScalaireAsync<bool>("SELECT f_module_actif('crm')")) return;

        // Confiée à Bruno par Alice : Bruno ; second passage : rien.
        var note = await NoteAsync(_bruno);
        var (creation, publiees) = await PasserAsync(note);
        var n = Assert.Single(creation);
        Assert.Equal((Bruno, "crm", "CONFIEE", $"/crm/note/{note}"), (n.Utilisateur, n.Module, n.Type, n.Url));
        Assert.Contains("Chiffrer la variante", n.Titre);
        Assert.Equal(1, publiees);
        Assert.Equal(0, (await PasserAsync(note)).Publiees);

        // Réassignée à Chloé par Bruno : Chloé, une seule fois ; reprise par Alice elle-même : personne.
        await ExecuterAsync("UPDATE crm_note SET not_responsable_id = @i, not_maj_par = @p WHERE not_id = @n", ("i", _chloe), ("p", Bruno), ("n", note));
        var (reassignee, reassignees) = await PasserAsync(note);
        Assert.Equal([Chloe], Comptes(reassignee));
        Assert.Equal(1, reassignees);
        Assert.Equal(0, (await PasserAsync(note)).Publiees);
        await ExecuterAsync("UPDATE crm_note SET not_responsable_id = @i, not_maj_par = @p WHERE not_id = @n", ("i", _alice), ("p", Alice), ("n", note));
        Assert.Empty((await PasserAsync(note)).Produites);

        // Destinataire ajouté (Bruno, par Alice) : Bruno ; lu : plus rien.
        await ExecuterAsync("INSERT INTO crm_note_destinataire (nde_not_id, nde_ind_id) VALUES (@n, @i)", ("n", note), ("i", _bruno));
        var (dest, destPubliees) = await PasserAsync(note);
        Assert.Equal([Bruno], Comptes(dest));
        Assert.Equal(1, destPubliees);
        await ExecuterAsync("UPDATE crm_note_destinataire SET nde_lu_le = now() WHERE nde_not_id = @n", ("n", note));
        Assert.Empty((await PasserAsync(note)).Produites);
    }

    [Fact]
    public async Task Demande_de_validation_terminee_a_la_validation_de_la_piece()
    {
        if (Connexion is null) return;
        if (!await ScalaireAsync<bool>("SELECT f_module_actif('crm')")) return;
        var doc = await ScalaireAsync<long>("""
            INSERT INTO document (ent_tyd_id, ent_date, ent_std_id, ent_cree_par, ent_verrouille)
            SELECT t.tyd_id, DATE '2026-12-01', (SELECT std_id FROM statut_document ORDER BY std_id LIMIT 1), 'test', FALSE
            FROM type_document t WHERE t.tyd_code = 'V_DEVIS' RETURNING ent_id
            """);
        var demande = await ScalaireAsync<long>("""
            INSERT INTO crm_note (not_nature, not_etat, not_tno_id, not_objet, not_cree_par)
            SELECT 'TACHE', 'A_FAIRE', tno_id, 'Valider le devis', 'zztc' FROM crm_type_note WHERE tno_code = @t RETURNING not_id
            """, ("t", TypesNote.Validation));
        var autre = await NoteAsync(_bruno, "Tâche ordinaire liée");
        foreach (var x in new[] { demande, autre })
            await ExecuterAsync("INSERT INTO crm_note_lien (nli_not_id, nli_type_element, nli_id_element, nli_principal) VALUES (@n, 'document', @d, TRUE)", ("n", x), ("d", doc.ToString()));

        // Demandes notifiées à deux comptes, la tâche ordinaire à un : seules les premières sont marquées traitées.
        var service = new ServiceNotification(_notifications, [], [], NullLogger<ServiceNotification>.Instance);
        NouvelleNotification Pour(string u, long n) => new(u, "crm", "A_PRENDRE", "Essai", TypeElement: "crm_note", IdElement: n.ToString());
        await service.PublierAsync([Pour(Alice, demande), Pour(Chloe, demande), Pour(Chloe, autre)], default);

        Assert.Equal(1, await SpecialisationBtp.CloreDemandesValidationAsync(_db, doc, Bruno, default, service));
        Assert.Equal(0L, await ScalaireAsync<long>("SELECT count(*) FROM notification WHERE ntf_id_element = @n AND ntf_traitee_le IS NULL", ("n", demande.ToString())));
        Assert.Equal(1L, await ScalaireAsync<long>("SELECT count(*) FROM notification WHERE ntf_id_element = @n AND ntf_traitee_le IS NULL", ("n", autre.ToString())));
        Assert.Equal(EtatNote.Termine, await ScalaireAsync<string>("SELECT not_etat FROM crm_note WHERE not_id = @n", ("n", demande)));
        Assert.Equal(EtatNote.AFaire, await ScalaireAsync<string>("SELECT not_etat FROM crm_note WHERE not_id = @n", ("n", autre)));
        Assert.Equal(Bruno, await ScalaireAsync<string>("SELECT nhi_par FROM crm_note_historique WHERE nhi_not_id = @n AND nhi_quoi = 'ETAT' ORDER BY nhi_id DESC LIMIT 1", ("n", demande)));
        Assert.Equal(0, await SpecialisationBtp.CloreDemandesValidationAsync(_db, doc, Bruno, default));
    }
}
