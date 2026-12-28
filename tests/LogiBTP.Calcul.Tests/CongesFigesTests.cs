using LogiBTP.Api;
using LogiBTP.Api.Btp;
using LogiBTP.Crm;
using LogiBTP.Crm.Web;
using LogiBTP.Pointage.Web;
using LogiBTP.Socle.Web;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Congés (campagnes B1227B et B1228A) : les jours d'un congé validé restent ceux de sa validation (M10), sa tâche se
/// ferme au traitement (M5), un salarié se trouve par ses mots dans n'importe quel ordre (M6). Sur une vraie base (LOGIBTP_TEST_PG).
/// </summary>
public sealed class CongesFigesTests
{
    /// <summary>Un salarié, un RH, et un calendrier que l'essai change.</summary>
    private sealed class SpecialisationEssai() : SpecialisationPointageBtp(new HttpContextAccessor())
    {
        public HashSet<DateOnly> Fermes { get; } = [];
        public override Task<bool> PeutSaisirAsync(PointageDbContext db, Utilisateur u, int salarie, CancellationToken ct) => Task.FromResult(true);
        public override Task ApresCongeAsync(PointageDbContext db, IServiceProvider services, Utilisateur u, SalariePointage salarie, CongeEntite c, string action, CancellationToken ct) => Task.CompletedTask;
        public override Task<bool> EstRhAsync(PointageDbContext db, Utilisateur u, CancellationToken ct) => Task.FromResult(true);
        public override Task<Dictionary<int, List<DateOnly>>> JoursTravaillesAsync(PointageDbContext db, IReadOnlyCollection<int> salaries, DateOnly lundi, CancellationToken ct) =>
            Task.FromResult(salaries.ToDictionary(s => s, _ => Enumerable.Range(0, 5).Select(lundi.AddDays).Where(j => !Fermes.Contains(j)).ToList()));
    }

    private static decimal Jours(object ligne) => (decimal)ligne.GetType().GetProperty("jours")!.GetValue(ligne)!;
    private static long Id(object ligne) => (long)ligne.GetType().GetProperty("id")!.GetValue(ligne)!;

    [Fact]
    public async Task Jours_figes_a_la_validation_et_recomptes_a_la_demande()
    {
        if (ServeurDocumentsEssai.Connexion is null) return;
        await using var db = ServeurDocumentsEssai.Contexte<PointageDbContext>();
        await using var tx = await db.Database.BeginTransactionAsync();
        var salarie = (await db.Database.SqlQueryRaw<int>("SELECT min(sal_id) AS \"Value\" FROM salarie WHERE sal_actif").ToListAsync())[0];
        var spec = new SpecialisationEssai();
        var service = new ServiceConges(db, spec, new ServicePointage(db, spec), new ServiceCollection().BuildServiceProvider());
        var u = new Utilisateur("essai", "BUREAU");
        var lundi = new DateOnly(2031, 3, 3);
        CongeSaisi Saisie(DateOnly du, DateOnly au) => new(salarie, du, au, false, false, null);
        var nature = await db.NaturesAbsence.Where(n => n.PnaActif).Select(n => n.PnaCode).FirstAsync();

        var valide = await service.DemanderAsync(Saisie(lundi, lundi.AddDays(4)), u, default);
        await service.TraiterAsync(Id(valide), "VALIDER", new TraitementConge(null, nature, null), u, default);
        var demande = await service.DemanderAsync(Saisie(lundi.AddDays(7), lundi.AddDays(11)), u, default);

        // Fermeture d'entreprise posée après coup, un jour dans chaque semaine.
        spec.Fermes.UnionWith([lundi.AddDays(2), lundi.AddDays(9)]);
        var absences = await service.AbsencesAsync([salarie], lundi, lundi.AddDays(13), default);
        Assert.Equal(5m, absences.Where(a => a.Conge == Id(valide)).Sum(a => a.Part));
        Assert.Equal(4m, absences.Where(a => a.Conge == Id(demande)).Sum(a => a.Part));

        // Période d'un congé validé modifiée : comptée à nouveau, au calendrier du jour ; congé annulé : plus rien de figé.
        Assert.Equal(3m, Jours(await service.ModifierAsync(Id(valide), Saisie(lundi, lundi.AddDays(3)), u, default)));
        await service.TraiterAsync(Id(valide), "ANNULER", new TraitementConge(null, null, null), u, default);
        Assert.Null((await db.Conges.AsNoTracking().FirstAsync(c => c.PcoId == Id(valide))).PcoJours);
    }

    [Fact]
    public async Task Tache_fermee_quand_la_demande_est_traitee()
    {
        if (ServeurDocumentsEssai.Connexion is null) return;
        await using var db = ServeurDocumentsEssai.Contexte<PointageDbContext>();
        await using var crm = ServeurDocumentsEssai.Contexte<CrmDbContext>();
        await using var noyau = ServeurDocumentsEssai.Contexte<LogiBtpContext>();
        var u = new Utilisateur($"essai-{Guid.NewGuid():N}"[..20], "BUREAU");
        await using var services = new ServiceCollection().AddLogging()
            .AddSingleton(new ModulesSociete(new SocieteCourante(null, "Essai", ServeurDocumentsEssai.Connexion), noyau)).BuildServiceProvider();
        var spec = new SpecialisationPointageBtp(new HttpContextAccessor { HttpContext = new DefaultHttpContext { RequestServices = services } });
        var salarie = (await spec.SalariesAsync(db, new FiltreSalaries(null, null, null, 1), default)).Single();
        try
        {
            var note = (await new ServiceCrm(crm, new SpecialisationCrmBtp(null!), new NettoyageHtmlCrm())
                .Enregistrer(null, new NoteSaisie(NatureNote.Action, EtatNote.AFaire, null, null, "Congé demandé", null, null, null, null, false, false, false, null, null), u, default)).Note.Id;
            async Task<(string Objet, string Etat)> Lire() => await crm.Notes.AsNoTracking().Where(n => n.NotId == note).Select(n => new ValueTuple<string, string>(n.NotObjet, n.NotEtat)).FirstAsync();
            var conge = new CongeEntite { PcoSalId = salarie.Id, PcoDu = new(2031, 3, 3), PcoAu = new(2031, 3, 7), PcoNotId = note };

            await spec.ApresCongeAsync(db, services, u, salarie, conge, "MODIFIER", default);
            var modifiee = await Lire();
            Assert.Contains("du 03/03/2031 au 07/03/2031", modifiee.Objet);
            Assert.Equal(EtatNote.AFaire, modifiee.Etat);

            conge.PcoEtat = "REFUSE";
            await spec.ApresCongeAsync(db, services, u, salarie, conge, "REFUSER", default);
            Assert.Equal(EtatNote.Termine, (await Lire()).Etat);
        }
        finally { await crm.Notes.Where(n => n.NotCreePar == u.Code).ExecuteDeleteAsync(); }
    }

    [Fact]
    public async Task Salarie_trouve_par_ses_mots_dans_n_importe_quel_ordre()
    {
        if (ServeurDocumentsEssai.Connexion is null) return;
        await using var db = ServeurDocumentsEssai.Contexte<PointageDbContext>();
        var spec = new SpecialisationPointageBtp(new HttpContextAccessor());
        var s = (await spec.SalariesAsync(db, new FiltreSalaries(null, null, null), default)).First(x => !string.IsNullOrWhiteSpace(x.Prenom) && x.Nom.Length > 2);
        async Task<bool> Trouve(string mots) => (await spec.SalariesAsync(db, new FiltreSalaries(null, mots, null), default)).Any(x => x.Id == s.Id);
        Assert.True(await Trouve($"{s.Nom} {s.Prenom}"));
        Assert.True(await Trouve($"  {s.Prenom!.ToUpperInvariant()}   {s.Nom.ToLowerInvariant()} "));
        Assert.False(await Trouve($"{s.Nom} zzintrouvable"));
        Assert.False(await Trouve("%zz%"));
    }
}
