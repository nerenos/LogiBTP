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

/// <summary>Client du document : jeu partagé avec client/src/calcul/controles-btp.js (client/test/controles-btp.test.js).</summary>
public class ControlesEnteteTests
{
    private static readonly JsonObject J = CasPartages.Lire(CasPartages.Chemin("tests", "controles", "01_client_chantier.json"));

    public static TheoryData<string> Noms => new(J["cas"]!.AsArray().Select(c => c!["nom"]!.GetValue<string>()));

    private static string Texte(JsonNode n, string cle) => n[cle]!.GetValue<string>();

    [Theory]
    [MemberData(nameof(Noms))]
    public void Client_identique_au_js(string nom)
    {
        var c = J["cas"]!.AsArray().Single(x => Texte(x!, "nom") == nom)!;
        var marche = c["marche"] is { } m ? new MarcheEntete(Texte(m, "code"), Texte(m, "libelle"), Texte(m, "sens"), m["tiers_id"]?.GetValue<long>()) : null;
        var chantier = c["chantier"] is { } h ? new ChantierEntete(Texte(h, "code"), Texte(h, "libelle"), h["tiers_id"]?.GetValue<long>()) : null;
        var r = ControlesEntete.ClientDifferent(Texte(c, "famille"), c["tiers"]?.GetValue<long>(), marche, chantier);
        if (c["attendu"] is not { } a) { Assert.Null(r); return; }
        Assert.Equal(new EcartClient(Texte(a, "code"), Texte(a, "origine"), Texte(a, "fiche"), Texte(a, "libelle")), r);
        Assert.Equal(Texte(a, "message"), r!.Message);
    }

    /// <summary>Avertissements de la validation contre la base LOGIBTP_TEST_PG (transaction annulée ; sans variable : rien).</summary>
    [Fact]
    public async Task Validation_signale_le_client_du_marche_puis_du_chantier()
    {
        if (Environment.GetEnvironmentVariable("LOGIBTP_TEST_PG") is not { } connexion) return;
        await using var c = new NpgsqlConnection(connexion);
        await c.OpenAsync();
        await using var tx = await c.BeginTransactionAsync();
        await using var db = new LogiBtpContext(new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(c).UseSnakeCaseNamingConvention().Options);
        await db.Database.UseTransactionAsync(tx);

        async Task<T> Scalaire<T>(string sql, params (string Nom, object Valeur)[] p)
        {
            await using var k = new NpgsqlCommand(sql, c, tx);
            foreach (var (n, v) in p) k.Parameters.AddWithValue(n, v);
            return (T)(await k.ExecuteScalarAsync())!;
        }
        Task<long> Tiers(string nom) => Scalaire<long>(
            "INSERT INTO personne (per_niv_code, per_raison_sociale) SELECT per_niv_code, @n FROM personne LIMIT 1 RETURNING per_id", ("n", nom));
        var client = await Tiers("ZZ client du chantier");
        var autre = await Tiers("ZZ client du marché");
        var chantier = await Scalaire<int>("INSERT INTO chantier (cha_code, cha_libelle, cha_tiers_id) VALUES ('ZZCH', 'Essai', @t) RETURNING cha_id", ("t", client));
        Task<int> Marche(string code, string sens) => Scalaire<int>(
            "INSERT INTO marche (mar_code, mar_libelle, mar_cha_id, mar_tiers_id, mar_sens) VALUES (@c, 'Essai', @h, @t, @s) RETURNING mar_id",
            ("c", code), ("h", chantier), ("t", autre), ("s", sens));
        var vente = await Marche("ZZMV", SensMarche.Vente);
        var sousTraitance = await Marche("ZZMST", SensMarche.SousTraitance);

        async Task<List<string>> Avertir(string typeCode, long? tiers, int? marche, string action = "VALIDER")
        {
            var type = await db.TypesDocument.AsNoTracking().SingleAsync(t => t.TydCode == typeCode);
            var r = new List<MessageCalcul>();
            var document = new DocumentCompletBtp
            {
                Document = new DocumentBtp { EntId = -1, EntTydId = type.TydId, EntTiersId = tiers, EntChantierId = chantier, EntMarcheId = marche },
            };
            await new SpecialisationBtp().AvertissementsAsync(db, document, type, new Dictionary<string, JsonNode?>(), action, r, CancellationToken.None);
            return r.Where(m => m.Code == AvertissementsGestion.ClientChantier).Select(m => m.Message).ToList();
        }

        Assert.Empty(await Avertir(TypesDocument.VDevis, client, null));
        Assert.Contains("chantier ZZCH", Assert.Single(await Avertir(TypesDocument.VDevis, autre, null)));
        Assert.Contains("marché ZZMV", Assert.Single(await Avertir(TypesDocument.VDevis, client, vente)));
        Assert.Empty(await Avertir(TypesDocument.VDevis, autre, vente));
        Assert.Contains("chantier ZZCH", Assert.Single(await Avertir(TypesDocument.VDevis, autre, sousTraitance)));
        Assert.Empty(await Avertir(TypesDocument.VDevis, null, vente));
        Assert.Empty(await Avertir(TypesDocument.ACommande, autre, null));
        Assert.Empty(await Avertir(TypesDocument.VDevis, autre, null, "TRANSFORMER"));
    }
}
