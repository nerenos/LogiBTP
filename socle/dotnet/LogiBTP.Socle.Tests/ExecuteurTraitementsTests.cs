using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Socle.Web;
using LogiBTP.Socle.Web.Traitements;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Xunit;

namespace LogiBTP.Socle.Tests;

/// <summary>Exécuteur des traitements longs (magasin en mémoire) : files par base, plafonds, module, droits, arrêt, erreurs, annonce.</summary>
public class ExecuteurTraitementsTests
{
    private static readonly SocieteCourante A = new(null, "A", "Host=h;Database=logibtp_a");
    private static readonly SocieteCourante B = new("b", "B", "Host=h;Database=logibtp_b");
    private static readonly CancellationToken Ct = CancellationToken.None;

    private sealed class TraitementTest(string code, Func<ContexteTraitement, CancellationToken, Task<JsonNode?>> corps, bool arretable = false, string? module = null) : ITraitementLong
    {
        public string Code => code;
        public bool Arretable => arretable;
        public string? ModuleFacultatif => module;
        public string CleDePerimetre(JsonElement p) => p.ValueKind == JsonValueKind.Object && p.TryGetProperty("cle", out var c) ? c.GetString()! : "k";
        public Task<JsonNode?> ExecuterAsync(ContexteTraitement c, CancellationToken ct) => corps(c, ct);
    }

    private sealed class DroitsTest(Func<string, string, bool> autorise) : IDroits
    {
        public Task<string?> PorteeAsync(Utilisateur u, string noeud, string action, CancellationToken ct) => Task.FromResult<string?>(autorise(noeud, action) ? "TOUT" : null);
        public Task<IReadOnlyList<ProfilDroits>> ProfilsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<ProfilDroits>>([]);
    }

    private sealed class ModulesTest(bool actif) : IModulesActifs
    {
        public Task<bool> EstActifAsync(string code, CancellationToken ct) => Task.FromResult(actif);
    }

    private sealed class ReevaluationTest : IReevaluationDroitsTraitement
    {
        public Task<Utilisateur> ReevaluerAsync(Utilisateur u, CancellationToken ct) => Task.FromResult(new Utilisateur(u.Code, u.Profil, u.Groupe) { PeutModifierParametres = true });
    }

    private sealed class ReevaluationRefus : IReevaluationDroitsTraitement
    {
        public Task<Utilisateur> ReevaluerAsync(Utilisateur u, CancellationToken ct) => throw ExceptionMetier.AccesRefuse("COMPTE_INACTIF");
    }

    private sealed class Horloge : TimeProvider
    {
        public DateTimeOffset Maintenant { get; set; } = new(2026, 11, 28, 8, 0, 0, TimeSpan.Zero);
        public override DateTimeOffset GetUtcNow() => Maintenant;
    }

    private sealed class Banc
    {
        public MagasinTachesMemoire Magasin = new();
        public Diffuseur Diffuseur = new();
        public OptionsTraitements Options = new() { IntervalleBattement = TimeSpan.FromMilliseconds(20), IntervalleDiffusion = TimeSpan.Zero };
        public ExecuteurTraitements Executeur = null!;
        public ServiceTraitements Service = null!;

        public Banc(IEnumerable<ITraitementLong> traitements, Action<IServiceCollection>? plus = null, bool deuxBases = false, Action<OptionsTraitements>? reglages = null)
        {
            reglages?.Invoke(Options);
            var services = new ServiceCollection();
            services.AddScoped<PorteeSociete>();
            plus?.Invoke(services);
            var sp = services.BuildServiceProvider();
            var societes = new OptionsSocietes { Principale = A.Connexion };
            if (deuxBases) societes.Liste["b"] = new SocieteConfiguree { Libelle = "B", Connexion = B.Connexion };
            var registre = new RegistreTraitements(traitements);
            var diffusion = new DiffusionTraitements(Diffuseur, Microsoft.Extensions.Options.Options.Create(Options), TimeProvider.System);
            Executeur = new ExecuteurTraitements(sp, Magasin, registre, diffusion, Microsoft.Extensions.Options.Options.Create(Options),
                Microsoft.Extensions.Options.Options.Create(societes), NullLogger<ExecuteurTraitements>.Instance, TimeProvider.System);
            Service = new ServiceTraitements(registre, Magasin, diffusion, Executeur);
        }

        public Task<(Tache Tache, bool Rattachee)> Soumettre(string code, string cle = "k", SocieteCourante? societe = null, string noeud = "n/x", string compte = "alice") =>
            Service.SoumettreAsync(societe ?? A, new Utilisateur(compte, Profils.Admin), code, JsonDocument.Parse($"{{\"cle\":\"{cle}\"}}").RootElement, noeud, "MODIFIER", Ct);

        public async Task<Tache> Lire(Tache t, SocieteCourante? societe = null) => (await Magasin.LireAsync(societe ?? A, t.Id, Ct))!;

        public async Task<Tache> AttendreEtat(Tache t, string etat, SocieteCourante? societe = null)
        {
            for (var i = 0; i < 300; i++)
            {
                var l = await Lire(t, societe);
                if (l.Etat == etat) return l;
                await Task.Delay(10);
            }
            throw new Xunit.Sdk.XunitException($"Tâche non passée à {etat} : {(await Lire(t, societe)).Etat}");
        }
    }

    private static Task<JsonNode?> Vite(ContexteTraitement c, CancellationToken ct) => Task.FromResult<JsonNode?>(new JsonObject { ["ok"] = true });

    [Fact]
    public async Task File_d_une_base_videe_dans_l_ordre_avec_resultat()
    {
        var ordre = new List<string>();
        var b = new Banc([new TraitementTest("t.un", (c, ct) => { lock (ordre) ordre.Add("un"); return Vite(c, ct); }),
                          new TraitementTest("t.deux", (c, ct) => { lock (ordre) ordre.Add("deux"); return Vite(c, ct); })],
            reglages: o => o.PlafondParBase = 1);
        var (t1, _) = await b.Soumettre("t.un");
        var (t2, _) = await b.Soumettre("t.deux");
        await b.Executeur.PasserAsync(Ct);
        await b.AttendreEtat(t1, EtatsTraitement.Termine);
        await b.Executeur.PasserAsync(Ct);
        var fin = await b.AttendreEtat(t2, EtatsTraitement.Termine);
        await b.Executeur.AttendreFinAsync();
        Assert.Equal(["un", "deux"], ordre);
        Assert.Equal("{\"ok\":true}", fin.Resultat);
        Assert.NotNull(fin.FiniLe);
    }

    [Fact]
    public async Task Deux_identiques_ne_tournent_jamais_ensemble()
    {
        var libre = new TaskCompletionSource();
        var simultanes = 0;
        var maxi = 0;
        var b = new Banc([new TraitementTest("t.un", async (c, ct) =>
        {
            var n = Interlocked.Increment(ref simultanes);
            maxi = Math.Max(maxi, n);
            await libre.Task;
            Interlocked.Decrement(ref simultanes);
            return null;
        })]);
        var (t1, _) = await b.Soumettre("t.un");
        await b.Executeur.PasserAsync(Ct);
        await b.AttendreEtat(t1, EtatsTraitement.EnCours);
        var (t2, rattachee) = await b.Soumettre("t.un"); // identique en cours : nouvelle tâche en file, jamais refusée (D3)
        Assert.False(rattachee);
        await b.Executeur.PasserAsync(Ct);
        Assert.Equal(EtatsTraitement.EnAttente, (await b.Lire(t2)).Etat);
        libre.SetResult();
        await b.AttendreEtat(t1, EtatsTraitement.Termine);
        await b.Executeur.AttendreFinAsync();
        await b.Executeur.PasserAsync(Ct);
        await b.AttendreEtat(t2, EtatsTraitement.Termine);
        Assert.Equal(1, maxi);
    }

    [Fact]
    public async Task Demande_identique_a_une_attente_est_rattachee()
    {
        var b = new Banc([new TraitementTest("t.un", Vite)]);
        var (t1, r1) = await b.Soumettre("t.un", compte: "alice");
        var (t2, r2) = await b.Soumettre("t.un", compte: "bob");
        Assert.False(r1);
        Assert.True(r2);
        Assert.Equal(t1.Id, t2.Id);
    }

    [Fact]
    public async Task Plafonds_par_base_et_global()
    {
        var libre = new TaskCompletionSource();
        var b = new Banc([new TraitementTest("t.a", async (c, ct) => { await libre.Task; return null; }),
                          new TraitementTest("t.b", async (c, ct) => { await libre.Task; return null; }),
                          new TraitementTest("t.c", async (c, ct) => { await libre.Task; return null; })],
            deuxBases: true, reglages: o => { o.PlafondParBase = 2; o.PlafondGlobal = 3; });
        foreach (var code in new[] { "t.a", "t.b", "t.c" }) await b.Soumettre(code, societe: A);
        foreach (var code in new[] { "t.a", "t.b" }) await b.Soumettre(code, societe: B);
        await b.Executeur.PasserAsync(Ct);
        // Base A : 2 (plafond par base) ; base B : 1 seule place globale restante.
        Assert.Equal(3, b.Executeur.Actives);
        Assert.Equal(2, (await b.Magasin.ListerAsync(A, new FiltreTaches(Etats: [EtatsTraitement.EnCours]), Ct)).Count);
        Assert.Single(await b.Magasin.ListerAsync(B, new FiltreTaches(Etats: [EtatsTraitement.EnCours]), Ct));
        libre.SetResult();
        await b.Executeur.AttendreFinAsync();
        Assert.Equal(0, b.Executeur.Actives);
    }

    [Fact]
    public async Task Module_inactif_met_la_tache_en_erreur_sans_executer()
    {
        var executee = false;
        var b = new Banc([new TraitementTest("t.un", (c, ct) => { executee = true; return Vite(c, ct); }, module: "facultatif")],
            s => s.AddScoped<IModulesActifs>(_ => new ModulesTest(false)));
        var (t, _) = await b.Soumettre("t.un");
        await b.Executeur.PasserAsync(Ct);
        var fin = await b.AttendreEtat(t, EtatsTraitement.Erreur);
        Assert.Equal(ErreursTraitement.ModuleInactif, fin.ErreurCode);
        Assert.False(executee);
    }

    [Fact]
    public async Task Droit_retire_pendant_l_attente_met_la_tache_en_erreur()
    {
        var droit = true;
        var executee = false;
        var b = new Banc([new TraitementTest("t.un", (c, ct) => { executee = true; return Vite(c, ct); })],
            s => s.AddScoped<IDroits>(_ => new DroitsTest((n, a) => droit && n == "n/x" && a == "MODIFIER")));
        var (t, _) = await b.Soumettre("t.un");
        droit = false;
        await b.Executeur.PasserAsync(Ct);
        var fin = await b.AttendreEtat(t, EtatsTraitement.Erreur);
        Assert.Equal(ErreursTraitement.AccesRefuse, fin.ErreurCode);
        Assert.False(executee);
    }

    [Fact]
    public async Task Droits_du_parametrage_reevalues_par_le_point_d_extension()
    {
        bool? vu = null;
        var b = new Banc([new TraitementTest("t.un", (c, ct) => { vu = c.Utilisateur.PeutModifierParametres; return Vite(c, ct); })],
            s => s.AddScoped<IReevaluationDroitsTraitement, ReevaluationTest>());
        var (t, _) = await b.Soumettre("t.un");
        await b.Executeur.PasserAsync(Ct);
        await b.AttendreEtat(t, EtatsTraitement.Termine);
        Assert.True(vu);
    }

    [Fact]
    public async Task Compte_refuse_a_la_reevaluation_met_la_tache_en_erreur_acces_refuse()
    {
        var executee = false;
        var b = new Banc([new TraitementTest("t.un", (c, ct) => { executee = true; return Vite(c, ct); })],
            s => s.AddScoped<IReevaluationDroitsTraitement, ReevaluationRefus>());
        var (t, _) = await b.Soumettre("t.un");
        await b.Executeur.PasserAsync(Ct);
        var fin = await b.AttendreEtat(t, EtatsTraitement.Erreur);
        Assert.Equal(ErreursTraitement.AccesRefuse, fin.ErreurCode);
        Assert.False(executee);
    }

    [Fact]
    public async Task Arret_d_une_tache_en_attente_et_d_une_tache_arretable_en_cours()
    {
        var b = new Banc([new TraitementTest("t.un", async (c, ct) => { await Task.Delay(Timeout.Infinite, ct); return null; }, arretable: true)],
            reglages: o => o.PlafondParBase = 1);
        var (enCours, _) = await b.Soumettre("t.un", "k1");
        var (attente, _) = await b.Soumettre("t.un", "k2");
        await b.Executeur.PasserAsync(Ct);
        await b.AttendreEtat(enCours, EtatsTraitement.EnCours);
        Assert.Equal(EtatsTraitement.Arrete, (await b.Magasin.DemanderArretAsync(A, attente.Id, Ct)).Etat);
        await b.Magasin.DemanderArretAsync(A, enCours.Id, Ct);
        var fin = await b.AttendreEtat(enCours, EtatsTraitement.Arrete);
        Assert.True(fin.ArretDemande);
        await b.Executeur.AttendreFinAsync();
    }

    [Fact]
    public async Task Arret_refuse_pour_un_traitement_non_arretable()
    {
        var libre = new TaskCompletionSource();
        var b = new Banc([new TraitementTest("t.un", async (c, ct) => { await libre.Task; return null; })]);
        var (t, _) = await b.Soumettre("t.un");
        await b.Executeur.PasserAsync(Ct);
        await b.AttendreEtat(t, EtatsTraitement.EnCours);
        var e = await Assert.ThrowsAsync<ExceptionMetier>(() => b.Magasin.DemanderArretAsync(A, t.Id, Ct));
        Assert.Equal(ErreursTraitement.TraitementNonArretable, e.Code);
        libre.SetResult();
        await b.AttendreEtat(t, EtatsTraitement.Termine);
    }

    [Fact]
    public async Task Exception_du_traitement_donne_erreur_au_message_masque()
    {
        var b = new Banc([new TraitementTest("t.un", (c, ct) => throw new InvalidOperationException("échec password=hunter2"))]);
        var (t, _) = await b.Soumettre("t.un");
        await b.Executeur.PasserAsync(Ct);
        var fin = await b.AttendreEtat(t, EtatsTraitement.Erreur);
        Assert.Equal(ErreursTraitement.TraitementEchec, fin.ErreurCode);
        Assert.DoesNotContain("hunter2", fin.ErreurMessage);
    }

    [Fact]
    public async Task Resultat_trop_gros_donne_erreur()
    {
        var b = new Banc([new TraitementTest("t.un", (c, ct) => Task.FromResult<JsonNode?>(new JsonObject { ["rapport"] = new string('x', LimitesTraitement.TailleMaxResultat) }))]);
        var (t, _) = await b.Soumettre("t.un");
        await b.Executeur.PasserAsync(Ct);
        var fin = await b.AttendreEtat(t, EtatsTraitement.Erreur);
        Assert.Equal(ErreursTraitement.ResultatTropGros, fin.ErreurCode);
    }

    [Fact]
    public async Task Avancement_ecrit_au_battement_et_annonce_sans_contenu_metier()
    {
        var libre = new TaskCompletionSource();
        var b = new Banc([new TraitementTest("t.un", async (c, ct) => { c.Rapporter("Pièces", 5, 10); await libre.Task; return null; })]);
        var (_, lecteur) = b.Diffuseur.Abonner(A, [SujetsDiffusion.Traitements]);
        var (t, _) = await b.Soumettre("t.un");
        await b.Executeur.PasserAsync(Ct);
        for (var i = 0; i < 300 && (await b.Lire(t)).Faits != 5; i++) await Task.Delay(10);
        var l = await b.Lire(t);
        Assert.Equal(5, l.Faits);
        Assert.Equal("Pièces", l.Etape);
        libre.SetResult();
        await b.AttendreEtat(t, EtatsTraitement.Termine);
        var evenements = new List<JsonElement>();
        while (lecteur.TryRead(out var e)) evenements.Add(JsonDocument.Parse(e).RootElement.GetProperty("donnees").Clone());
        Assert.Contains(evenements, e => e.GetProperty("etat").GetString() == EtatsTraitement.EnAttente);
        Assert.Contains(evenements, e => e.GetProperty("etat").GetString() == EtatsTraitement.EnCours && e.GetProperty("pourcentage").ValueKind == JsonValueKind.Number);
        Assert.Contains(evenements, e => e.GetProperty("etat").GetString() == EtatsTraitement.Termine);
        Assert.All(evenements, e => Assert.Equal(["code", "etat", "id", "pourcentage"], e.EnumerateObject().Select(p => p.Name).Order().ToArray()));
    }

    [Fact]
    public void Avancement_diffuse_au_plus_une_fois_par_seconde()
    {
        var horloge = new Horloge();
        var diffuseur = new Diffuseur();
        var d = new DiffusionTraitements(diffuseur, Microsoft.Extensions.Options.Options.Create(new OptionsTraitements()), horloge);
        var (_, lecteur) = diffuseur.Abonner(A, [SujetsDiffusion.Traitements]);
        var t = new Tache { Id = Guid.NewGuid(), Code = "t.un", Etat = EtatsTraitement.EnCours, Total = 10 };
        Assert.True(d.Publier(A, t, avancementSeul: true));
        horloge.Maintenant = horloge.Maintenant.AddMilliseconds(400);
        Assert.False(d.Publier(A, t with { Faits = 2 }, avancementSeul: true));
        horloge.Maintenant = horloge.Maintenant.AddMilliseconds(700);
        Assert.True(d.Publier(A, t with { Faits = 3 }, avancementSeul: true));
        Assert.True(d.Publier(A, t with { Etat = EtatsTraitement.Termine })); // un changement d'état part toujours
        var n = 0;
        while (lecteur.TryRead(out _)) n++;
        Assert.Equal(3, n);
    }

    [Fact]
    public async Task Code_inconnu_refuse_a_la_soumission()
    {
        var b = new Banc([]);
        var e = await Assert.ThrowsAsync<ExceptionMetier>(() => b.Soumettre("t.inconnu"));
        Assert.Equal(ErreursTraitement.TraitementInconnu, e.Code);
        Assert.Equal(404, e.Statut);
    }

    [Fact]
    public async Task Soumission_rend_202_et_l_utilisateur_est_enregistre()
    {
        var b = new Banc([new TraitementTest("t.un", Vite)]);
        var (t, _) = await b.Soumettre("t.un", compte: "carole");
        Assert.Equal("carole", t.Demandeur.Code);
        Assert.Equal("n/x", t.Noeud);
        var resultat = await b.Service.SoumettreEtAccepterAsync(A, new Utilisateur("carole", Profils.Admin), "t.un", JsonDocument.Parse("{}").RootElement, "n/x", "MODIFIER", Ct);
        Assert.IsAssignableFrom<Microsoft.AspNetCore.Http.IStatusCodeHttpResult>(resultat);
        Assert.Equal(202, ((Microsoft.AspNetCore.Http.IStatusCodeHttpResult)resultat).StatusCode);
    }
}
