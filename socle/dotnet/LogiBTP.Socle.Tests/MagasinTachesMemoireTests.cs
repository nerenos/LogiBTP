using LogiBTP.Socle.Web;
using LogiBTP.Socle.Web.Traitements;
using Xunit;

namespace LogiBTP.Socle.Tests;

/// <summary>Magasin des tâches en mémoire : rattachement (Q2), identiques (D3), plafond (Q3), bases indépendantes (D2), arrêt (Q8), résultat borné (Q14).</summary>
public class MagasinTachesMemoireTests
{
    private static readonly SocieteCourante A = new("a", "A", "Host=h;Database=logibtp_a");
    private static readonly SocieteCourante B = new("b", "B", "Host=h;Database=logibtp_b");
    private static readonly CancellationToken Ct = CancellationToken.None;

    private static DemandeTache Demande(string code = "t.un", string cle = "k", string compte = "alice", bool arretable = true) =>
        new(code, cle, "{}", new DemandeurTraitement(compte, "ADMIN"), "noeud/x", "MODIFIER", arretable);

    [Fact]
    public async Task Demande_identique_a_une_attente_rattache_au_lieu_de_creer()
    {
        var m = new MagasinTachesMemoire();
        var (t1, r1) = await m.CreerOuRattacherAsync(A, Demande(), Ct);
        var (t2, r2) = await m.CreerOuRattacherAsync(A, Demande(compte: "bob"), Ct);
        Assert.False(r1);
        Assert.True(r2);
        Assert.Equal(t1.Id, t2.Id);
        Assert.Equal(["bob"], t2.Rattaches);
        Assert.True(t2.Concerne("bob"));
        Assert.Single(await m.ListerAsync(A, new FiltreTaches(), Ct));
    }

    [Fact]
    public async Task Demande_identique_a_une_tache_en_cours_cree_une_attente_non_prise_tant_que_la_premiere_tourne()
    {
        var m = new MagasinTachesMemoire();
        var (t1, _) = await m.CreerOuRattacherAsync(A, Demande(), Ct);
        var prise = await m.PrendreAsync(A, "i1", 5, Ct);
        Assert.Equal(t1.Id, prise!.Id);
        var (t2, rattachee) = await m.CreerOuRattacherAsync(A, Demande(), Ct);
        Assert.False(rattachee);
        Assert.NotEqual(t1.Id, t2.Id);
        Assert.Null(await m.PrendreAsync(A, "i1", 5, Ct));
        await m.TerminerAsync(A, t1.Id, "{}", EtatsTraitement.Termine, Ct);
        Assert.Equal(t2.Id, (await m.PrendreAsync(A, "i1", 5, Ct))!.Id);
    }

    [Fact]
    public async Task Une_tache_bloquee_par_son_identique_laisse_passer_la_suivante_et_l_ordre_est_respecte()
    {
        var m = new MagasinTachesMemoire();
        var (a1, _) = await m.CreerOuRattacherAsync(A, Demande("t.un"), Ct);
        await m.PrendreAsync(A, "i", 5, Ct);
        await m.CreerOuRattacherAsync(A, Demande("t.un"), Ct);
        var (autre, _) = await m.CreerOuRattacherAsync(A, Demande("t.deux"), Ct);
        Assert.Equal(autre.Id, (await m.PrendreAsync(A, "i", 5, Ct))!.Id);
        Assert.NotEqual(a1.Id, autre.Id);
    }

    [Fact]
    public async Task Plafond_de_taches_en_cours_par_base()
    {
        var m = new MagasinTachesMemoire();
        for (var i = 0; i < 3; i++) await m.CreerOuRattacherAsync(A, Demande(cle: $"k{i}"), Ct);
        Assert.NotNull(await m.PrendreAsync(A, "i", 2, Ct));
        Assert.NotNull(await m.PrendreAsync(A, "i", 2, Ct));
        Assert.Null(await m.PrendreAsync(A, "i", 2, Ct));
    }

    [Fact]
    public async Task Deux_bases_sont_independantes()
    {
        var m = new MagasinTachesMemoire();
        var (ta, _) = await m.CreerOuRattacherAsync(A, Demande(), Ct);
        var (tb, rattachee) = await m.CreerOuRattacherAsync(B, Demande(), Ct);
        Assert.False(rattachee);
        Assert.NotEqual(ta.Id, tb.Id);
        Assert.NotNull(await m.PrendreAsync(A, "i", 1, Ct));
        Assert.NotNull(await m.PrendreAsync(B, "i", 1, Ct));
        Assert.Null(await m.LireAsync(B, ta.Id, Ct));
    }

    [Fact]
    public async Task Resultat_trop_gros_refuse()
    {
        var m = new MagasinTachesMemoire();
        var (t, _) = await m.CreerOuRattacherAsync(A, Demande(), Ct);
        await m.PrendreAsync(A, "i", 1, Ct);
        var gros = "\"" + new string('x', LimitesTraitement.TailleMaxResultat) + "\"";
        await Assert.ThrowsAsync<ArgumentException>(() => m.TerminerAsync(A, t.Id, gros, EtatsTraitement.Termine, Ct));
        var fin = await m.TerminerAsync(A, t.Id, "{\"n\":1}", EtatsTraitement.Termine, Ct);
        Assert.Equal(EtatsTraitement.Termine, fin.Etat);
        Assert.NotNull(fin.FiniLe);
    }

    [Fact]
    public async Task Avancement_battement_et_arret_lu_au_battement()
    {
        var m = new MagasinTachesMemoire();
        var (t, _) = await m.CreerOuRattacherAsync(A, Demande(), Ct);
        await m.PrendreAsync(A, "i", 1, Ct);
        Assert.False(await m.AvancerAsync(A, t.Id, new AvancementTraitement("pièces", 3, 12), Ct));
        var lue = await m.LireAsync(A, t.Id, Ct);
        Assert.Equal(25, lue!.Pourcentage);
        Assert.Equal("i", lue.Instance);
        await m.DemanderArretAsync(A, t.Id, Ct);
        Assert.True(await m.AvancerAsync(A, t.Id, new AvancementTraitement("pièces", 4, 12), Ct));
    }

    [Fact]
    public async Task Arret_d_une_attente_d_une_arretable_et_refus_d_une_non_arretable()
    {
        var m = new MagasinTachesMemoire();
        var (attente, _) = await m.CreerOuRattacherAsync(A, Demande(cle: "a"), Ct);
        Assert.Equal(EtatsTraitement.Arrete, (await m.DemanderArretAsync(A, attente.Id, Ct)).Etat);
        var (non, _) = await m.CreerOuRattacherAsync(A, Demande(cle: "n", arretable: false), Ct);
        await m.PrendreAsync(A, "i", 5, Ct);
        var e = await Assert.ThrowsAsync<ExceptionMetier>(() => m.DemanderArretAsync(A, non.Id, Ct));
        Assert.Equal(ErreursTraitement.TraitementNonArretable, e.Code);
        var inconnu = await Assert.ThrowsAsync<ExceptionMetier>(() => m.DemanderArretAsync(A, Guid.NewGuid(), Ct));
        Assert.Equal(ErreursTraitement.TraitementIntrouvable, inconnu.Code);
    }

    [Fact]
    public async Task Erreur_masquee_et_tronquee()
    {
        var m = new MagasinTachesMemoire();
        var (t, _) = await m.CreerOuRattacherAsync(A, Demande(), Ct);
        var fin = await m.EchouerAsync(A, t.Id, "ECHEC", "contact jean@exemple.fr " + new string('y', 3000), Ct);
        Assert.Equal(EtatsTraitement.Erreur, fin.Etat);
        Assert.DoesNotContain("jean@exemple.fr", fin.ErreurMessage);
        Assert.True(fin.ErreurMessage!.Length <= LimitesTraitement.LongueurMaxMessage);
    }

    [Fact]
    public async Task Interruption_des_battements_perimes_liste_et_purge()
    {
        var m = new MagasinTachesMemoire();
        var (t, _) = await m.CreerOuRattacherAsync(A, Demande(compte: "alice"), Ct);
        await m.CreerOuRattacherAsync(A, Demande(cle: "autre", compte: "bob"), Ct);
        await m.PrendreAsync(A, "i", 5, Ct);
        Assert.Equal(0, await m.InterrompreAsync(A, DateTimeOffset.UtcNow.AddMinutes(-5), Ct));
        Assert.Equal(1, await m.InterrompreAsync(A, DateTimeOffset.UtcNow.AddMinutes(5), Ct));
        Assert.Equal(EtatsTraitement.Interrompu, (await m.LireAsync(A, t.Id, Ct))!.Etat);
        Assert.Single(await m.ListerAsync(A, new FiltreTaches(Compte: "bob"), Ct));
        Assert.Equal(1, await m.PurgerAsync(A, DateTimeOffset.UtcNow.AddDays(1), Ct));
    }

    [Fact]
    public void Demandeur_refait_l_utilisateur_avec_usurpation_et_agent()
    {
        var u = new Utilisateur("alice", "ADMIN", "G") { Usurpateur = "root", Agent = new AgentRequete("d1", "c1") };
        var v = DemandeurTraitement.Depuis(u).Vers();
        Assert.Equal(u, v);
    }
}
