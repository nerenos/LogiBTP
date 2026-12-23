using System.Text.Json;
using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using LogiBTP.Socle;
using LogiBTP.Socle.Testing;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Marge nette : jeu partagé avec client/src/calcul/marge.js (client/test/marge.test.js).</summary>
public class MargeNetteTests
{
    private static readonly JsonObject J = CasPartages.Lire(CasPartages.Chemin("tests", "controles", "02_marge_nette.json"));

    public static TheoryData<string> Noms => new(J["cas"]!.AsArray().Select(c => c!["nom"]!.GetValue<string>()));

    private static JsonNode Cas(string nom) => J["cas"]!.AsArray().Single(c => c!["nom"]!.GetValue<string>() == nom)!;

    private static ResultatCalcul Calculer(string nom) => MoteurDevisBtp.Calculer(Cas(nom)["entree"].Deserialize<EntreeCalcul>(JsonCalcul.Options)!);

    [Theory]
    [MemberData(nameof(Noms))]
    public void Marge_identique_au_js(string nom)
    {
        var resultat = Calculer(nom);
        Assert.Empty(resultat.Erreurs);
        var m = MargeNette.Calculer(resultat.Lignes);
        var a = Cas(nom)["attendu"]!;
        decimal? Attendu(string cle) => a[cle]?.GetValue<decimal>();
        static decimal? Dix(decimal? v) => v is decimal d ? ArrondiCalcul.Arrondir(d, 10) : null;
        Assert.Equal(Attendu("vente"), Dix(m.Vente));
        Assert.Equal(Attendu("revient"), Dix(m.Revient));
        Assert.Equal(Attendu("marge"), Dix(m.Marge));
        Assert.Equal(Attendu("taux"), Dix(m.Taux));
        Assert.Equal(a["sansPa"]!.GetValue<int>(), m.SansPa);
    }

    [Fact]
    public void Valeurs_non_arrondies()
    {
        var m = MargeNette.Calculer([new DocumentLigneBtp { LigId = 1, LigTylId = TL.Element, LigMontantHt = 100, LigMontantPr = 80, LigCoefFa = 1.05m, LigCoefProrata = 1.1m }]);
        Assert.Equal(86.580086580087m, ArrondiCalcul.Arrondir(m.Vente, 12));
        Assert.Equal(0.076m, ArrondiCalcul.Arrondir(m.Taux!.Value, 12));
    }

    [Fact]
    public void Type_de_prix_absent_compte_comme_vendu()
    {
        Assert.Equal(20m, MargeNette.Calculer([new DocumentLigneBtp { LigId = 1, LigTylId = TL.Element, LigTypePrix = null!, LigMontantHt = 100, LigMontantPr = 80, LigCoefFa = 1, LigCoefProrata = 1 }]).Marge);
    }

    /// <summary>MARGE_MIN à la validation contre la base LOGIBTP_TEST_PG (transaction annulée ; sans variable : rien).</summary>
    [Fact]
    public async Task Validation_avertit_sous_la_marge_minimale_hors_tranche_en_option()
    {
        if (Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG") is not { } connexion) return;
        await using var c = new NpgsqlConnection(connexion);
        await c.OpenAsync();
        await using var tx = await c.BeginTransactionAsync();
        await using var db = new LogiBtpContext(new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(c).UseSnakeCaseNamingConvention().Options);
        await db.Database.UseTransactionAsync(tx);
        var type = await db.TypesDocument.AsNoTracking().SingleAsync(t => t.TydCode == TypesDocument.VDevis);

        async Task<List<string>> Avertir(string nom, int minimum)
        {
            var r = new List<MessageCalcul>();
            var document = new DocumentCompletBtp { Document = new DocumentBtp { EntId = -1, EntTydId = type.TydId }, Lignes = Calculer(nom).Lignes };
            await new SpecialisationBtp().AvertissementsAsync(db, document, type,
                new Dictionary<string, JsonNode?> { ["MARGE_MIN"] = JsonValue.Create((decimal)minimum) }, "VALIDER", r, CancellationToken.None);
            return r.Where(m => m.Code == "MARGE_MIN").Select(m => m.Message).ToList();
        }

        // Marge de 16,67 % : la tranche en option, vendue à perte, ne compte pas.
        const string option = "tranche en option : ses lignes vendues exclues";
        Assert.Empty(await Avertir(option, 16));
        Assert.Equal("Marge nette de 16,67 % sous le minimum de 17 %", Assert.Single(await Avertir(option, 17)));
        Assert.Empty(await Avertir("vente nulle : taux nul", 17));
    }
}
