using LogiBTP.Documents.Web;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Xunit;

namespace LogiBTP.Documents.Tests;

/// <summary>Actions accordées hors profil par la spécialisation (<c>ActionsAccordeesAsync</c>) : module Droits branché, sans base.</summary>
public class ActionsAccordeesTests
{
    private sealed class DroitsFixes(params string[] actions) : IDroits
    {
        public Task<string?> PorteeAsync(Utilisateur u, string noeud, string action, CancellationToken ct) =>
            Task.FromResult(actions.Contains(action) ? PorteesDroits.Tout : null);
        public Task<IReadOnlyList<ProfilDroits>> ProfilsAsync(CancellationToken ct) => Task.FromResult<IReadOnlyList<ProfilDroits>>([]);
    }

    private sealed class Accorde(params string[] actions) : SpecialisationDocument<Document, DocumentLigne, DocumentComplet<Document, DocumentLigne>>
    {
        public override Task<IReadOnlyCollection<string>> ActionsAccordeesAsync(Utilisateur u, TypeDocument type, CancellationToken ct) =>
            Task.FromResult<IReadOnlyCollection<string>>(actions);
    }

    private sealed class Service(SpecialisationDocument<Document, DocumentLigne, DocumentComplet<Document, DocumentLigne>> specialisation, IDroits droits)
        : DocumentService<Document, DocumentLigne, DocumentComplet<Document, DocumentLigne>>(null!, null!, null!, specialisation, null!, droits)
    {
        public Task Verifier(Utilisateur u, string action) => VerifierDroit(u, Type, action, CancellationToken.None);
        public Task<List<string>> Actions(Utilisateur u) => ActionsAsync(u, Type, CancellationToken.None);
        private static new readonly TypeDocument Type = new() { TydId = 1, TydCode = "S_SORTIE", TydFamille = "S" };
    }

    private static readonly Utilisateur Humain = new("jean", "SAISIE");
    private static readonly Utilisateur Agent = Humain with { Agent = new AgentRequete("D1", "client") };

    private static async Task Refuse(Service s, Utilisateur u, string action)
    {
        var e = await Assert.ThrowsAsync<ExceptionMetier>(() => s.Verifier(u, action));
        Assert.Equal("ACCES_REFUSE", e.Code);
        Assert.Equal(403, e.Statut);
    }

    [Fact]
    public async Task Action_accordee_permise_et_annoncee()
    {
        var s = new Service(new Accorde(ActionsDroits.Consulter, ActionsDroits.Valider), new DroitsFixes(ActionsDroits.Consulter));
        await s.Verifier(Humain, ActionsDroits.Valider);
        Assert.Equal([ActionsDroits.Consulter, ActionsDroits.Valider], await s.Actions(Humain));
    }

    [Fact]
    public async Task Action_non_accordee_refusee()
    {
        var s = new Service(new Accorde(ActionsDroits.Valider), new DroitsFixes());
        await Refuse(s, Humain, ActionsDroits.Creer);
        await Refuse(new Service(new SpecialisationDocument<Document, DocumentLigne, DocumentComplet<Document, DocumentLigne>>(), new DroitsFixes()), Humain, ActionsDroits.Valider);
    }

    [Fact]
    public async Task Forcer_et_supprimer_jamais_accordes()
    {
        var s = new Service(new Accorde(ActionsDroits.Forcer, ActionsDroits.Supprimer), new DroitsFixes());
        await Refuse(s, Humain, ActionsDroits.Forcer);
        await Refuse(s, Humain, ActionsDroits.Supprimer);
        Assert.Empty(await s.Actions(Humain));
    }

    [Fact]
    public async Task Agent_non_elargi()
    {
        var s = new Service(new Accorde(ActionsDroits.Valider), new DroitsFixes());
        await Refuse(s, Agent, ActionsDroits.Valider);
        Assert.Empty(await s.Actions(Agent));
    }
}
