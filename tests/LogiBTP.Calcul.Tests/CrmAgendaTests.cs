using LogiBTP.Api.Btp;
using LogiBTP.Crm;
using LogiBTP.Crm.Web;
using LogiBTP.Socle.Web;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// CRM (campagne B1227A) : une action ouverte sans responsable ni service est dans « Mes tâches » de son auteur ;
/// agenda des rendez-vous (début, fin). Sur une vraie base (LOGIBTP_TEST_PG), notes supprimées à la fin.
/// </summary>
public sealed class CrmAgendaTests
{
    private static readonly string Compte = $"essai-{Guid.NewGuid():N}"[..20];

    [Fact]
    public async Task Mes_taches_et_agenda_de_l_auteur()
    {
        if (ServeurDocumentsEssai.Connexion is null) return;
        await using var db = ServeurDocumentsEssai.Contexte<CrmDbContext>();
        var s = new ServiceCrm(db, new SpecialisationCrmBtp(null!), new NettoyageHtmlCrm());
        var (moi, autre) = (new Utilisateur(Compte, "BUREAU"), new Utilisateur($"{Compte[..17]}-b", "BUREAU"));
        var debut = new DateTimeOffset(2031, 3, 4, 9, 0, 0, TimeSpan.Zero);
        NoteSaisie Note(string objet, string nature, DateTimeOffset? echeance = null, DateTimeOffset? fin = null, string etat = EtatNote.AFaire) =>
            new(nature, etat, null, null, objet, null, null, echeance, null, false, false, false, null, nature == NatureNote.Message ? [1] : null, null, fin);
        try
        {
            var appel = (await s.Enregistrer(null, Note("Appel", NatureNote.Action), moi, default)).Note.Id;
            await s.Enregistrer(null, Note("Message", NatureNote.Message), moi, default);
            await s.Enregistrer(null, Note("Mémo", NatureNote.Action, etat: EtatNote.Memo), moi, default);
            var rdv = (await s.Enregistrer(null, Note("Visite", NatureNote.Action, debut, debut.AddHours(20)), moi, default)).Note;
            Assert.Equal(debut.AddHours(20), rdv.Fin);
            await s.Enregistrer(null, Note("Annulé", NatureNote.Action, debut, etat: EtatNote.Annulee), moi, default);

            async Task<List<long>> Mes(Utilisateur u) => (await s.Notes(new FiltreNotes("mes", Taille: 200), u, default)).Notes.Select(n => n.Id).Order().ToList();
            Assert.Equal([appel, rdv.Id], await Mes(moi));
            Assert.DoesNotContain(appel, await Mes(autre));

            async Task<List<long>> Agenda(DateTimeOffset du, DateTimeOffset au, Utilisateur u) => (await s.Agenda(du, au, u, default)).Select(n => n.Id).ToList();
            var minuit = new DateTimeOffset(2031, 3, 4, 0, 0, 0, TimeSpan.Zero);
            Assert.Equal([rdv.Id], await Agenda(minuit, minuit.AddDays(1), moi));
            // Commencé la veille, fini à 5 h : encore dans la journée suivante, plus dans celle d'après.
            Assert.Equal([rdv.Id], await Agenda(minuit.AddDays(1), minuit.AddDays(2), moi));
            Assert.Empty(await Agenda(minuit.AddDays(2), minuit.AddDays(3), moi));
            Assert.DoesNotContain(rdv.Id, await Agenda(minuit, minuit.AddDays(1), autre));

            await Assert.ThrowsAsync<ExceptionMetier>(() => s.Agenda(minuit, minuit.AddDays(100), moi, default));
            await Assert.ThrowsAsync<ExceptionMetier>(() => s.Enregistrer(null, Note("Fin avant", NatureNote.Action, debut, debut), moi, default));
        }
        finally { await db.Notes.Where(n => n.NotCreePar == Compte).ExecuteDeleteAsync(); }
    }

    /// <summary>Type réservé à un service (B1228A-M14) : refusé à la saisie hors du service, gardé sur une note qui le porte déjà.</summary>
    [Fact]
    public async Task Type_reserve_a_un_service_a_la_saisie_seulement()
    {
        if (ServeurDocumentsEssai.Connexion is null) return;
        await using var db = ServeurDocumentsEssai.Contexte<CrmDbContext>();
        await using var tx = await db.Database.BeginTransactionAsync();
        var type = (await db.Database.SqlQueryRaw<int>("""
            INSERT INTO crm_type_note (tno_code, tno_libelle, tno_srv_id) SELECT 'ZZRES', 'Essai réservé', min(srv_id) FROM service RETURNING tno_id AS "Value"
            """).ToListAsync())[0];
        var s = new ServiceCrm(db, new SpecialisationCrmBtp(null!), new NettoyageHtmlCrm());
        var (bureau, admin) = (new Utilisateur($"{Compte[..17]}-c", "BUREAU"), new Utilisateur($"{Compte[..17]}-d", "ADMIN"));
        NoteSaisie Note(string objet, DateTimeOffset? maj = null) => new(NatureNote.Action, EtatNote.AFaire, type, null, objet, null, null, null, null, false, false, false, null, null, maj);

        var refus = await Assert.ThrowsAsync<ExceptionMetier>(() => s.Enregistrer(null, Note("Refusée"), bureau, default));
        Assert.Equal("TYPE_NOTE_RESERVE", refus.Code);
        var note = (await s.Enregistrer(null, Note("Admise"), admin, default)).Note.Id;
        await db.Database.ExecuteSqlAsync($"UPDATE crm_note SET not_cree_par = {bureau.Code} WHERE not_id = {note}");
        db.ChangeTracker.Clear();
        Assert.Equal("Reprise", (await s.Enregistrer(note, Note("Reprise"), bureau, default)).Note.Objet);
        Assert.Contains((await s.Notes(new FiltreNotes("creees", TypeNote: type), bureau, default)).Notes, n => n.Id == note);
    }
}
