using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Une facture fournisseur pour plusieurs réceptions d'une commande (B1226B-M25), base LOGIBTP_TEST_PG.</summary>
public sealed class ReceptionsFactureesTests
{
    [Fact]
    public void Repartition_dans_l_ordre_et_excedent_sur_la_premiere()
    {
        ReceptionsFactureesBtp.Reception[] r = [new(1, 6), new(2, 4)];
        Assert.Equal([(1L, 6m), (2L, 2m)], ReceptionsFactureesBtp.Repartir(8, r));
        Assert.Equal([(1L, 5m), (2L, 0m)], ReceptionsFactureesBtp.Repartir(5, r));
        Assert.Equal([(1L, 8m), (2L, 4m)], ReceptionsFactureesBtp.Repartir(12, r));
        Assert.Equal([(1L, 3m), (2L, 0m)], ReceptionsFactureesBtp.Repartir(3, [new(1, -2), new(2, 0)]));
    }

    private static Task<int> TypeAsync(string code) => ServeurDocumentsEssai.TypeAsync(code);

    private static async Task<JsonNode> TransformerAsync(ServeurDocumentsEssai s, long source, string type, decimal? qte = null)
    {
        var ligne = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT lig_id FROM document_ligne WHERE lig_ent_id = @e AND lig_tyl_id = 3 ORDER BY lig_ordre LIMIT 1", ("e", source));
        var r = await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{source}/transformer", qte is null ? new { cible_tyd_id = await TypeAsync(type) }
            : new { cible_tyd_id = await TypeAsync(type), lignes = new[] { new { lig_id = ligne, qte } } });
        s.Suivre(r);
        return r;
    }

    private static async Task EnregistrerAsync(ServeurDocumentsEssai s, long id, Action<JsonArray> modifier)
    {
        var lu = await s.LireAsync(id);
        modifier(lu["lignes"]!.AsArray());
        await s.ReussirAsync(HttpMethod.Put, $"/api/documents/{id}", lu);
    }

    private static Task<decimal> FactureAsync(long reception) => ServeurDocumentsEssai.ScalaireAsync<decimal>(
        "SELECT coalesce(sum(x.lil_qte), 0) FROM document_ligne_lien x JOIN document_ligne l ON l.lig_id = x.lil_source_lig_id WHERE l.lig_ent_id = @e AND x.lil_etape = 'FACTURATION'", ("e", reception));

    [Fact]
    public async Task La_facture_des_deux_receptions_solde_la_seconde()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE per_casquettes ? 'FOURNISSEUR' ORDER BY per_id LIMIT 1");
        long Id(JsonNode n) => n["document"]!["ent_id"]!.GetValue<long>();
        var commande = await s.CreerAsync(TypesDocument.ACommande, tiers, 10m);
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_verrouille = TRUE WHERE ent_id = @e", ("e", commande));
        async Task<long> RecevoirAsync(decimal qte)
        {
            var id = Id(await TransformerAsync(s, commande, TypesDocument.AReception, qte));
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_verrouille = TRUE WHERE ent_id = @e", ("e", id));
            return id;
        }
        var premiere = await RecevoirAsync(6);
        var seconde = await RecevoirAsync(4);
        var facture = Id(await TransformerAsync(s, premiere, TypesDocument.AFacture));
        Assert.Equal((6m, 0m), (await FactureAsync(premiere), await FactureAsync(seconde)));

        // Quantité des deux réceptions saisie sur la facture de la première : la seconde est soldée, plus rien à y facturer.
        void Quantite(JsonArray l, decimal q) => l.First(x => x!["lig_tyl_id"]!.GetValue<int>() == 3)!["lig_qte"] = q;
        for (var i = 0; i < 2; i++)
        {
            await EnregistrerAsync(s, facture, l => Quantite(l, 10));
            Assert.Equal((6m, 4m, 10m), (await FactureAsync(premiere), await FactureAsync(seconde), await FactureAsync(commande)));
        }
        var (statut, _) = await s.EnvoyerAsync(HttpMethod.Post, $"/api/documents/{seconde}/transformer", new { cible_tyd_id = await TypeAsync(TypesDocument.AFacture) });
        Assert.Equal(422, statut);

        // Quantité ramenée à la première : la seconde redevient à facturer.
        await EnregistrerAsync(s, facture, l => Quantite(l, 6));
        Assert.Equal((6m, 0m), (await FactureAsync(premiere), await FactureAsync(seconde)));

        // Avoir de 5 sur la facture de 10 : 4 rouverts sur la seconde réception, 1 sur la première, 5 sur la commande.
        await EnregistrerAsync(s, facture, l => Quantite(l, 10));
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_verrouille = TRUE WHERE ent_id = @e", ("e", facture));
        var avoir = Id(await TransformerAsync(s, facture, TypesDocument.AAvoir, 5));
        Assert.Equal((5m, 0m, 5m), (await FactureAsync(premiere), await FactureAsync(seconde), await FactureAsync(commande)));
        await EnregistrerAsync(s, avoir, l => Quantite(l, 2));
        Assert.Equal((6m, 2m, 8m), (await FactureAsync(premiere), await FactureAsync(seconde), await FactureAsync(commande)));
    }

    [Fact]
    public async Task Une_ligne_ajoutee_a_la_main_solde_la_reception_de_la_meme_commande()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE per_casquettes ? 'FOURNISSEUR' ORDER BY per_id LIMIT 1");
        long Id(JsonNode n) => n["document"]!["ent_id"]!.GetValue<long>();
        var commande = await s.CreerAsync(TypesDocument.ACommande, tiers, 10m);
        await ServeurDocumentsEssai.ExecuterAsync("""
            UPDATE document SET ent_verrouille = TRUE WHERE ent_id = @e;
            UPDATE document_ligne SET lig_art_id = (SELECT ele_id FROM element WHERE ele_unt_stock IS NOT NULL ORDER BY ele_id LIMIT 1) WHERE lig_ent_id = @e;
            """, ("e", commande));
        var premiere = Id(await TransformerAsync(s, commande, TypesDocument.AReception, 6));
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_verrouille = TRUE WHERE ent_id = @e", ("e", premiere));
        var seconde = Id(await TransformerAsync(s, commande, TypesDocument.AReception, 4));
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_verrouille = TRUE WHERE ent_id = @e", ("e", seconde));
        var facture = Id(await TransformerAsync(s, premiere, TypesDocument.AFacture));
        await EnregistrerAsync(s, facture, l =>
        {
            var copie = l.First(x => x!["lig_tyl_id"]!.GetValue<int>() == 3)!.DeepClone();
            (copie["lig_id"], copie["lig_origine_id"], copie["lig_qte"]) = (-1, null, 4m);
            l.Add(copie);
        });
        Assert.Equal((6m, 4m), (await FactureAsync(premiere), await FactureAsync(seconde)));
        Assert.Equal(1L, await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT count(*) FROM document_lien WHERE lie_source_ent_id = @s AND lie_cible_ent_id = @c", ("s", seconde), ("c", facture)));
    }
}
