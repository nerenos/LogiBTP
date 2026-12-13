using LogiBTP.Documents.Web;
using LogiBTP.Socle;
using LogiBTP.Socle.Web;
using Xunit;

namespace LogiBTP.Documents.Tests;

/// <summary>Accroche avant suppression (lot 3 du plan des compléments MCP) : sans effet par défaut, refus possible.</summary>
public class AvantSuppressionTests
{
    private sealed class Defaut : SpecialisationDocument<Document, DocumentLigne, DocumentComplet<Document, DocumentLigne>>;

    private sealed class Refuse : SpecialisationDocument<Document, DocumentLigne, DocumentComplet<Document, DocumentLigne>>
    {
        public override Task AvantSuppressionAsync(DocumentDbContext<Document, DocumentLigne> db, Document document, Utilisateur u, CancellationToken ct) =>
            throw ExceptionMetier.Conflit("SUPPRESSION_REFUSEE", "refus");
    }

    private static readonly Utilisateur U = new("jean", "SAISIE");

    [Fact]
    public async Task Par_defaut_sans_effet() =>
        await new Defaut().AvantSuppressionAsync(null!, new Document(), U, CancellationToken.None);

    [Fact]
    public async Task Accroche_qui_refuse_leve_un_conflit()
    {
        var e = await Assert.ThrowsAsync<ExceptionMetier>(() => new Refuse().AvantSuppressionAsync(null!, new Document(), U, CancellationToken.None));
        Assert.Equal(409, e.Statut);
    }
}
