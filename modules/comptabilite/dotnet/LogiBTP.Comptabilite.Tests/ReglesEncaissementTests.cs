using System.Text.Json.Nodes;
using LogiBTP.Socle.Testing;
using Xunit;

namespace LogiBTP.Comptabilite.Tests;

/// <summary>Jeu modules/comptabilite/tests/cas/06_encaissements.json : acompte encaissé et TVA à l'encaissement (règle du serveur seul).</summary>
public class ReglesEncaissementTests
{
    private static decimal Nombre(JsonNode? n) => n?.GetValue<decimal>() ?? 0;
    private static PartReglee Part(JsonNode c) => new(Nombre(c["part"]![0]), Nombre(c["part"]![1]), Nombre(c["part"]![2]));

    private static PieceComptable Piece(JsonNode c, List<LigneOd>? od = null) => new(1, "OD", new DateOnly(2027, 1, 15), "FA1", null, "Client", "VENTE",
        c["signe"]?.GetValue<int>() ?? 1, "411000", "C0001", [], [],
        c["acompte_ttc"] is { } a ? [new PostePiece("Acompte", "419100", Nombre(a), Acompte: true)] : [],
        c["tva"]?.AsArray().Select(t => new TvaPiece("T20", 20, Nombre(t!["base"]), Nombre(t["montant"]), "N", c["exigibilite"]?.GetValue<string>() ?? "E", "445710", "445740", null, null)).ToList() ?? [],
        [], 0, null, null, null, null, null, od);

    private static void Verifier(JsonNode c, List<LigneOd> od)
    {
        var attendu = c["attendu"]!.AsArray().Select(l => $"{l![0]}|{l[1]}|{Nombre(l[2]):0.00}").ToList();
        Assert.True(attendu.SequenceEqual(od.Select(l => $"{l.Compte}|{l.Auxiliaire}|{l.Montant:0.00}")), $"{c["nom"]} :\n{string.Join("\n", od)}");
        Assert.Equal(0, od.Sum(l => l.Montant));
        var e = ReglesEcritures.Ecrire(Piece(c, od) with { Signe = 1 });
        Assert.Equal(c["erreurs"]?.AsArray().Select(x => x!.GetValue<string>()).ToList() ?? [], e.Erreurs);
        Assert.All(e.Erreurs, x => Assert.True(ReglesEcritures.Messages.ContainsKey(x), x));
        Assert.Equal(od.Select(l => l.Auxiliaire), e.Lignes.Select(l => l.Auxiliaire));
    }

    [Fact]
    public void Encaissements_du_jeu()
    {
        var j = CasPartages.Lire(CasPartages.Chemin("modules", "comptabilite", "tests", "cas", "06_encaissements.json"));
        var comptes = new ComptesAcompte("411000", "C0001", "419100");
        foreach (var c in j["acomptes"]!.AsArray())
            Verifier(c!, ReglesEncaissement.AcompteEncaisse("Acompte", comptes, c!["taux"]!.AsArray().Select(t => new TauxAcompte(t!["taux"]!.GetValue<string>(), Nombre(t["base"]),
                Nombre(t["tva"]), t["compte"]?.GetValue<string>())).ToList(), Part(c), c["tva_manquante"]?.GetValue<bool>() ?? false));
        foreach (var c in j["tva"]!.AsArray()) Verifier(c!, ReglesEncaissement.TvaEncaissee(Piece(c!), Part(c!)));
    }

    [Fact]
    public void Client_sans_compte_signale() =>
        Assert.Equal("TIERS_SANS_COMPTE", ReglesEncaissement.AcompteEncaisse("Acompte", new(null, null, "419100"), [new("T20", 100, 20, "445710")], new(0, 120, 120))
            .Single(l => l.Compte is null).Erreur);
}
