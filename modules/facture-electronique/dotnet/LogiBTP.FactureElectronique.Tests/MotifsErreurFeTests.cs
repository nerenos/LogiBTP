using System.Text.Json;
using LogiBTP.Socle.Testing;
using Xunit;

namespace LogiBTP.FactureElectronique.Tests;

/// <summary>Motif lisible d'un flux en erreur (T1223d, S16-6) et parité des libellés avec le dictionnaire de l'interface.</summary>
public class MotifsErreurFeTests
{
    [Theory]
    [InlineData(MotifAccuse.SchemaInvalide, "BT-1 absent", "Schéma invalide : BT-1 absent")]
    [InlineData(ErreurFe.RequeteRefusee, "Bad Request", "Demande refusée par la plateforme : Bad Request")]
    [InlineData(MotifAccuse.FluxVide, null, "Flux vide")]
    [InlineData(MotifAccuse.FluxVide, "flux vide", "Flux vide")]
    [InlineData("CODE_DE_LA_PA", "Refus propre", "CODE_DE_LA_PA : Refus propre")]
    public void Motif_lisible(string code, string? message, string attendu) => Assert.Equal(attendu, MotifsErreurFe.Lisible(code, message));

    [Fact]
    public void Memes_libelles_que_le_dictionnaire()
    {
        using var json = JsonDocument.Parse(File.ReadAllText(CasPartages.Chemin("modules", "facture-electronique", "js", "personnalisation", "fr.json")));
        var textes = json.RootElement.GetProperty("facture_electronique");
        Dictionary<string, string> Lus(string cle) => textes.GetProperty(cle).EnumerateObject().ToDictionary(p => p.Name, p => p.Value.GetString()!);
        Assert.Equal(Lus("motifs_accuse").OrderBy(x => x.Key), MotifsErreurFe.Accuse.OrderBy(x => x.Key));
        Assert.Equal(Lus("motifs_erreur").OrderBy(x => x.Key), MotifsErreurFe.Erreurs.OrderBy(x => x.Key));
    }
}
