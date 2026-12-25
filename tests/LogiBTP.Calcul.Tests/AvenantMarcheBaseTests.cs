using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Avenant créé depuis le marché (campagne T1223d, S10-10) contre la base LOGIBTP_TEST_PG : même client, objet numéroté,
/// compté dans le récapitulatif et repris par la situation suivante une fois validé ; la commande d'un marché ne se
/// transforme pas seule en situation.
/// </summary>
public sealed class AvenantMarcheBaseTests
{
    [Fact]
    public async Task Avenant_de_520_compte_dans_le_recapitulatif_et_la_situation()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync(api => api.MapStructure());
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");
        var commande = await s.CreerAsync(TypesDocument.VCommande, tiers, 10m, 100m);
        var chantier = await ServeurDocumentsEssai.ScalaireAsync<int>("INSERT INTO chantier (cha_code, cha_libelle, cha_tiers_id) VALUES ('ZZAVEN', 'Essai avenant', @t) RETURNING cha_id", ("t", tiers));
        var marche = await ServeurDocumentsEssai.ScalaireAsync<int>("""
            INSERT INTO marche (mar_code, mar_libelle, mar_cha_id, mar_tiers_id, mar_ent_id) VALUES ('ZZAVEN-1', 'Essai avenant', @c, @t, @e) RETURNING mar_id
            """, ("c", chantier), ("t", tiers), ("e", commande));
        try
        {
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_marche_id = @m, ent_chantier_id = @c WHERE ent_id = @e", ("m", marche), ("c", chantier), ("e", commande));
            Assert.Equal(422, (await s.EnvoyerAsync(HttpMethod.Post, $"/api/structure/marches/{marche}/avenants")).Statut);
            await s.ValiderAsync(commande);

            var cree = await s.ReussirAsync(HttpMethod.Post, $"/api/structure/marches/{marche}/avenants");
            var avenant = s.Suivre(cree);
            var d = cree["document"]!;
            Assert.Equal(("Avenant n° 1", tiers, marche, chantier), (d["ent_objet"]!.GetValue<string>(), d["ent_tiers_id"]!.GetValue<long>(), d["ent_marche_id"]!.GetValue<int>(), d["ent_chantier_id"]!.GetValue<int>()));
            Task<JsonNode> Gestion() => s.ReussirAsync(HttpMethod.Get, $"/api/structure/marches/{marche}/gestion");
            Assert.Equal(avenant, Assert.Single((await Gestion())["avenants_brouillon"]!.AsArray())!["ent_id"]!.GetValue<long>());
            // Deux brouillons ne portent pas le même numéro.
            var second = await s.ReussirAsync(HttpMethod.Post, $"/api/structure/marches/{marche}/avenants");
            s.Suivre(second);
            Assert.Equal("Avenant n° 2", second["document"]!["ent_objet"]!.GetValue<string>());

            await ServeurDocumentsEssai.ExecuterAsync("""
                INSERT INTO document_ligne (lig_ent_id, lig_ordre, lig_tyl_id, lig_code, lig_libelle_html, lig_qte, lig_qte_vendue, lig_unt_code, lig_pa, lig_pv, lig_pv_fixe, lig_nat_id, lig_tva_id, lig_type_prix)
                SELECT @a, 1, lig_tyl_id, 'ZZAVEN', 'Avenant', 1, 1, lig_unt_code, 520, 520, TRUE, lig_nat_id, lig_tva_id, 'V' FROM document_ligne WHERE lig_ent_id = @e AND lig_code = 'ZZPIECE'
                """, ("a", avenant), ("e", commande));
            await s.ValiderAsync(avenant);
            var g = await Gestion();
            Assert.Equal([("BASE", 1000m), ("AVENANT", 520m)], g["commandes"]!.AsArray().Select(c => (c!["role"]!.GetValue<string>(), c["prevu_ht"]!.GetValue<decimal>())));
            Assert.Equal(1520m, g["montant_ht"]!.GetValue<decimal>());

            var situation = await s.ReussirAsync(HttpMethod.Post, $"/api/structure/marches/{marche}/documents", new { type = TypesDocument.VSituation });
            s.Suivre(situation);
            Assert.Contains(situation["lignes"]!.AsArray(), l => l!["lig_code"]?.GetValue<string>() == "ZZAVEN");

            var (statut, refus) = await s.EnvoyerAsync(HttpMethod.Post, $"/api/documents/{commande}/transformer",
                new { cible_tyd_id = await ServeurDocumentsEssai.TypeAsync(TypesDocument.VSituation), lignes = Array.Empty<object>() });
            Assert.Equal((422, "MARCHE_CREATION"), (statut, refus!["code"]!.GetValue<string>()));
        }
        finally
        {
            await ServeurDocumentsEssai.ExecuterAsync("""
                UPDATE marche SET mar_ent_id = NULL WHERE mar_id = @m;
                UPDATE document SET ent_marche_id = NULL, ent_chantier_id = NULL WHERE ent_marche_id = @m;
                DELETE FROM marche_document WHERE mdo_mar_id = @m;
                DELETE FROM marche WHERE mar_id = @m;
                DELETE FROM chantier WHERE cha_id = @c
                """, ("m", marche), ("c", chantier));
        }
    }
}
