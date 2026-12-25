using System.Text.Json.Nodes;
using LogiBTP.Domaine;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Tiers d'une pièce née d'une autre (campagne T1223d, S7-1) contre la base LOGIBTP_TEST_PG : la copie et son indice n'ont
/// pas de ligne parente et changent de client ; la transformation garde ses lignes parentes et son client.
/// </summary>
public sealed class CopieTiersBaseTests
{
    private static async Task<(long Premier, long Second)> TiersAsync()
    {
        async Task<long> Tiers(int rang) => await ServeurDocumentsEssai.ScalaireAsync<long>(
            "SELECT per_id::bigint FROM personne WHERE NOT per_societe_base ORDER BY per_id OFFSET @r LIMIT 1", ("r", rang));
        return (await Tiers(0), await Tiers(1));
    }

    private static List<JsonNode?> Origines(JsonNode d) => [.. d["lignes"]!.AsArray().Select(l => l!["lig_origine_id"])];

    /// <summary>Enregistrement avec un autre client : statut HTTP et code d'erreur.</summary>
    private static async Task<(int Statut, string? Code)> ChangerTiersAsync(ServeurDocumentsEssai s, long id, long tiers)
    {
        var d = await s.LireAsync(id);
        d["document"]!["ent_tiers_id"] = tiers;
        var (statut, r) = await s.EnvoyerAsync(HttpMethod.Put, $"/api/documents/{id}", d);
        return (statut, statut == 200 ? null : r?["code"]?.GetValue<string>());
    }

    [Fact]
    public async Task Copie_et_indice_changent_de_client_la_transformation_garde_le_sien()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var (client, autre) = await TiersAsync();
        var devis = await s.CreerAsync(TypesDocument.VDevis, client);
        await s.ValiderAsync(devis);
        var commande = await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{devis}/transformer", new { cible_tyd_id = await ServeurDocumentsEssai.TypeAsync(TypesDocument.VCommande) });
        var transformee = s.Suivre(commande);
        Assert.Contains(Origines(commande), o => o is not null);
        Assert.Equal((422, "TIERS_FIGE"), await ChangerTiersAsync(s, transformee, autre));

        // Copie du devis déjà transformé, puis nouvel indice de cette copie.
        var copie = await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{devis}/copie");
        var id = s.Suivre(copie);
        Assert.Equal(devis, copie["document"]!["ent_copie_de_id"]!.GetValue<long>());
        Assert.All(Origines(copie), Assert.Null);
        var indice = await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{id}/indices");
        var suivant = s.Suivre(indice);
        Assert.All(Origines(indice), Assert.Null);
        Assert.Equal((200, null), await ChangerTiersAsync(s, suivant, autre));
        Assert.Equal((200, null), await ChangerTiersAsync(s, id, autre));

        // Copie de la pièce transformée : libre elle aussi ; son indice garde les parents de la pièce.
        var copieCommande = await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{transformee}/copie");
        Assert.Equal((200, null), await ChangerTiersAsync(s, s.Suivre(copieCommande), autre));
    }
}
