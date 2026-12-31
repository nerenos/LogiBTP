using System.Text.Json;
using LogiBTP.Documents.Web;
using LogiBTP.Socle;
using Xunit;

namespace LogiBTP.Documents.Tests;

/// <summary>Alerte de quantité au-delà du reste à la réouverture d'un brouillon (T1231a, M15).</summary>
public class SignalementDepassementsTests
{
    private static readonly DocumentLigne[] Transformee = [new() { LigOrigineId = 12 }];

    [Theory]
    [InlineData(true, false, true)]
    [InlineData(true, true, false)]
    [InlineData(false, false, false)]
    public void Ouverture_d_une_piece_modifiable_seulement(bool modifiable, bool verrouille, bool attendu) =>
        Assert.Equal(attendu, SignalementDepassements.AOuverture(modifiable, verrouille, Transformee));

    [Fact]
    public void Ouverture_sans_ligne_reprise_rien_a_comparer() =>
        Assert.False(SignalementDepassements.AOuverture(true, false, [new DocumentLigne()]));

    [Theory]
    [InlineData("AVERTISSEMENT", true)]
    [InlineData("REFUS", true)]
    [InlineData("PERMIS", false)]
    public void Signalee_quand_la_regle_avertit_ou_refuse(string regle, bool attendu) =>
        Assert.Equal(attendu, SignalementDepassements.Regle(regle));

    [Fact]
    public void Champ_d_ouverture_ecrit_seulement_quand_il_est_renseigne()
    {
        var d = new DocumentComplet<Document, DocumentLigne>();
        Assert.DoesNotContain("avertissements_ouverture", JsonSerializer.Serialize(d, JsonCalcul.Web));
        d.AvertissementsOuverture = [new MessageCalcul(3, AvertissementsDocument.QuantiteDepassee, "au-delà du reste")];
        Assert.Contains("\"avertissements_ouverture\":[{", JsonSerializer.Serialize(d, JsonCalcul.Web));
    }
}
