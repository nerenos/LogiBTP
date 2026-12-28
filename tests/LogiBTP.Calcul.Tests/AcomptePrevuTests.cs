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

    /// <summary>
    /// Condition « 40 % à la commande, 50 % à 30 jours, 10 % à la réception » du client (B1228A, M8 et M9) : acompte repris
    /// sur le devis créé pour lui ; facture : part à la réception datée de la réception du marché.
    /// </summary>
    [Fact]
    public async Task Acompte_et_echeances_de_la_condition_du_client()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");
        var avant = await ServeurDocumentsEssai.ScalaireAsync<string>("SELECT coalesce(per_cli_delai_paiement, '') FROM personne WHERE per_id = @t", ("t", tiers));
        var reception = DateOnly.FromDateTime(DateTime.Today).AddDays(20);
        var marche = await ServeurDocumentsEssai.ScalaireAsync<int>("""
            INSERT INTO marche (mar_code, mar_libelle, mar_cha_id, mar_tiers_id, mar_montant_ht, mar_date_reception)
            SELECT 'ZZCOND', 'Essai condition', (SELECT cha_id FROM chantier WHERE NOT cha_depot ORDER BY cha_id LIMIT 1), @t::int, 1000, current_date + 20 RETURNING mar_id
            """, ("t", tiers));
        var facture = 0L;
        try
        {
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE personne SET per_cli_delai_paiement = '40CDE_REC' WHERE per_id = @t", ("t", tiers));
            var devis = (await s.LireAsync(s.Suivre(await s.ReussirAsync(HttpMethod.Post, "/api/documents",
                new { ent_tyd_id = await ServeurDocumentsEssai.TypeAsync(TypesDocument.VDevis), ent_tiers_id = tiers }))))["document"]!;
            Assert.Equal(("P", 40m), (devis["ent_acompte_saisie"]!.GetValue<string>(), devis["ent_acompte_valeur"]!.GetValue<decimal>()));

            facture = await s.CreerAsync(TypesDocument.VFacture, tiers, 1m, 100m);
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_marche_id = @m WHERE ent_id = @e", ("m", marche), ("e", facture));
            await s.ValiderAsync(facture);
            var echeances = (await s.LireAsync(facture))["echeances"]!.AsArray();
            Assert.Equal(3, echeances.Count);
            Assert.Equal(reception.ToString("yyyy-MM-dd"), echeances[2]!["ech_date"]!.GetValue<string>());
        }
        finally
        {
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE personne SET per_cli_delai_paiement = nullif(@d, '') WHERE per_id = @t", ("d", avant), ("t", tiers));
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_marche_id = NULL WHERE ent_marche_id = @m; DELETE FROM marche WHERE mar_id = @m", ("m", marche));
        }
    }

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
