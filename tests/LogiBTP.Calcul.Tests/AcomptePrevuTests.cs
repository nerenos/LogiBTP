using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Acompte prévu sur le devis et la commande (campagne B1226B, Q5) ; mêmes cas que acompte-prevu.test.js.</summary>
public sealed class AcomptePrevuTests
{
    [Theory]
    [InlineData("P", 30, 10000, 3000)]
    [InlineData("P", 12.5, 100.20, 12.53)]
    [InlineData("M", 500, 100, 500)]
    public void Montant(string saisie, double valeur, double total, double attendu) =>
        Assert.Equal((decimal)attendu, Acomptes.MontantPrevu(saisie, (decimal)valeur, (decimal)total));

    [Fact]
    public void Sans_acompte() => Assert.Null(Acomptes.MontantPrevu(null, null, 100));

    /// <summary>Devis à 30 % : repris sur la commande, proposé par le marché, absent d'une facture ; hors bornes refusé.</summary>
    [Fact]
    public async Task Repris_du_devis_a_la_commande_puis_au_marche()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");
        var devis = await s.CreerAsync(TypesDocument.VDevis, tiers, 10m, 100m);
        async Task<(int Statut, JsonNode? Corps)> Saisir(long id, string? saisie, decimal? valeur)
        {
            var d = await s.LireAsync(id);
            d["document"]!["ent_acompte_saisie"] = saisie;
            d["document"]!["ent_acompte_valeur"] = valeur;
            return await s.EnvoyerAsync(HttpMethod.Put, $"/api/documents/{id}", d);
        }
        Assert.Equal(422, (await Saisir(devis, "P", 120m)).Statut);
        Assert.Equal(200, (await Saisir(devis, "P", 30m)).Statut);
        await s.ValiderAsync(devis);
        var commande = await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{devis}/transformer", new { cible_tyd_id = await ServeurDocumentsEssai.TypeAsync(TypesDocument.VCommande) });
        var id = s.Suivre(commande);
        Assert.Equal("P", commande["document"]!["ent_acompte_saisie"]!.GetValue<string>());
        Assert.Equal(30m, commande["document"]!["ent_acompte_valeur"]!.GetValue<decimal>());

        var facture = await s.CreerAsync(TypesDocument.VFacture, tiers, 1m, 100m);
        Assert.Equal(200, (await Saisir(facture, "P", 30m)).Statut);
        Assert.Null((await s.LireAsync(facture))["document"]!["ent_acompte_saisie"]);

        var marche = await ServeurDocumentsEssai.ScalaireAsync<int>("""
            INSERT INTO marche (mar_code, mar_libelle, mar_cha_id, mar_tiers_id, mar_montant_ht)
            SELECT 'ZZPREVU', 'Essai acompte prévu', (SELECT cha_id FROM chantier WHERE NOT cha_depot ORDER BY cha_id LIMIT 1), @t::int, 1000 RETURNING mar_id
            """, ("t", tiers));
        try
        {
            await using var db = ServeurDocumentsEssai.Contexte<LogiBtpContext>();
            Assert.Null(await Acomptes.PrevuMarche(db, marche, default));
            await ServeurDocumentsEssai.ExecuterAsync("INSERT INTO marche_document (mdo_mar_id, mdo_ent_id, mdo_role, mdo_rang) VALUES (@m, @e, 'BASE', 0)", ("m", marche), ("e", id));
            var prevu = await Acomptes.PrevuMarche(db, marche, default);
            Assert.Equal(("P", 30m, id), (prevu!.Saisie, prevu.Valeur, prevu.EntId));
        }
        finally { await ServeurDocumentsEssai.ExecuterAsync("DELETE FROM marche_document WHERE mdo_mar_id = @m; DELETE FROM marche WHERE mar_id = @m", ("m", marche)); }
    }
}
