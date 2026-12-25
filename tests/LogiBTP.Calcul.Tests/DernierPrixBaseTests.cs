using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Dernier prix négocié d'un article avec un fournisseur (campagne T1223d, Q11), base LOGIBTP_TEST_PG.</summary>
public class DernierPrixBaseTests
{
    [Fact]
    public async Task Derniere_commande_valable_du_fournisseur()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync(routes: g => g.MapSousTraitanceAssistant());
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE per_casquettes ? 'FOURNISSEUR' ORDER BY per_id LIMIT 1");
        var element = await ServeurDocumentsEssai.ScalaireAsync<long>("INSERT INTO element (ele_bib_id, ele_code, ele_type, ele_libelle_html, ele_unt_stock) SELECT bib_id, 'ZZDP' || left(md5(random()::text), 8), 'ARTICLE', 'Essai', 'u' FROM bibliotheque ORDER BY bib_id LIMIT 1 RETURNING ele_id");
        var chemin = $"/api/structure/achats/dernier-prix?tiers={tiers}&element={element}";
        async Task<JsonNode> LireAsync() => await s.ReussirAsync(HttpMethod.Get, chemin);
        try
        {
            Assert.Null((await LireAsync())["prix"]);
            // Deux commandes : seule la validée compte, le brouillon plus récent est ignoré.
            foreach (var (prix, verrouille) in new[] { (12.5m, true), (9m, false) })
            {
                var id = await s.CreerAsync(TypesDocument.ACommande, tiers, 4m, prix);
                await ServeurDocumentsEssai.ExecuterAsync("UPDATE document_ligne SET lig_art_id = @a, lig_montant_ht = @p * 4 WHERE lig_ent_id = @e; UPDATE document SET ent_verrouille = @v WHERE ent_id = @e",
                    ("a", element), ("p", prix), ("e", id), ("v", verrouille));
            }
            var lu = (await LireAsync())["prix"]!;
            Assert.Equal(12.5m, lu["prix"]!.GetValue<decimal>());
        }
        finally { await ServeurDocumentsEssai.ExecuterAsync("UPDATE document_ligne SET lig_art_id = NULL WHERE lig_art_id = @a; DELETE FROM element WHERE ele_id = @a", ("a", element)); }
    }
}
