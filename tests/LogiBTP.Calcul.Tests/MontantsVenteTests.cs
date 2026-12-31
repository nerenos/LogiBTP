using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using LogiBTP.Listes.Web;
using LogiBTP.Socle;
using Microsoft.AspNetCore.Builder;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Droit « montants de vente » (B1228A-M3) : champs masqués, routes, et pièces lues par un profil sans le droit (LOGIBTP_TEST_PG).</summary>
public class MontantsVenteTests
{
    [Theory]
    [InlineData("lig_pv", true), InlineData("lig_coef_benef", true), InlineData("lig_coef_fg", true), InlineData("lig_montant_ht", true), InlineData("ent_total_ttc", true)]
    [InlineData("ent_net_a_payer", true), InlineData("pv_net", true), InlineData("montant_marches", true), InlineData("reste_a_facturer", true), InlineData("lig_avt_montant_cumul", true)]
    [InlineData("lig_pa", false), InlineData("lig_montant_pa", false), InlineData("lig_montant_pr", false), InlineData("lig_coef_perte", false), InlineData("ent_precision_montant", false)]
    [InlineData("lig_qte_totale", false), InlineData("lig_taux_tva", false), InlineData("ent_version", false), InlineData("lig_avt_pct_cumul", false)]
    public void Champs_de_montants(string cle, bool masque) => Assert.Equal(masque, MontantsVente.EstMontant(cle));

    [Theory]
    [InlineData("/api/documents/{id:long}", "GET", MontantsVente.Mode.PieceVente)]
    [InlineData("/api/structure/marches/{id:int}/gestion", "GET", MontantsVente.Mode.Masquer)]
    [InlineData("/api/structure/{type}/{id:int}/echeances", "GET", MontantsVente.Mode.Encaissements)]
    [InlineData("/api/bibliotheque/familles", "GET", MontantsVente.Mode.Masquer)]
    [InlineData("/api/bibliotheque/familles", "PUT", MontantsVente.Mode.Refuser)]
    [InlineData("/api/relances/lots", "GET", MontantsVente.Mode.Refuser)]
    public void Routes(string gabarit, string methode, MontantsVente.Mode mode) => Assert.Equal(mode, MontantsVente.Trouver(gabarit, methode)?.Mode);

    [Fact]
    public void Encaissements_seuls_et_valeurs_chiffrees_seules()
    {
        var n = JsonNode.Parse("""[{"sens":"E","montant":10,"pointages":[{"montant":4}],"facture":"FA-1"},{"sens":"D","montant":"20.5"}]""")!;
        MontantsVente.Masquer(n, MontantsVente.Mode.Encaissements);
        Assert.Equal("""[{"sens":"E","montant":null,"pointages":[{"montant":null}],"facture":"FA-1"},{"sens":"D","montant":"20.5"}]""", n.ToJsonString());
    }

    [Fact]
    public void Fiche_champs_masques_et_marche_de_sous_traitance_garde()
    {
        var element = JsonNode.Parse("""{"valeurs":{"code":"BA13","pa":2.5,"pv":4,"coef_benef":1.2,"pv_fixe":true},"masques":[]}""")!;
        MontantsVente.MasquerFiche(element, TypesFiche.Element);
        Assert.Equal("""{"valeurs":{"code":"BA13","pa":2.5,"pv":null,"coef_benef":null,"pv_fixe":true},"masques":["pv","coef_benef"]}""", element.ToJsonString());
        var st = JsonNode.Parse("""{"valeurs":{"sens":"ST","montant_ht":100},"masques":[]}""")!;
        MontantsVente.MasquerFiche(st, TypesFiche.Marche);
        Assert.Equal(100, st["valeurs"]!["montant_ht"]!.GetValue<int>());
        var synthese = JsonNode.Parse("""{"indicateurs":[{"code":"montant"},{"code":"avenants"}]}""")!;
        MontantsVente.MasquerFiche(synthese, TypesFiche.Marche);
        Assert.Single(synthese["indicateurs"]!.AsArray());
    }

    /// <summary>Détail de l'historique (T1231a, M18) : aucun montant ne passe le masquage, aucun coût n'y entre.</summary>
    [Fact]
    public void Detail_de_l_historique_sans_montant_ni_cout()
    {
        static System.Text.Json.JsonElement Version(int pv) => System.Text.Json.JsonDocument.Parse(
            $$$"""{"document":{"ent_total_ht":{{{pv}}},"ent_total_tva":{{{pv}}},"ent_total_ttc":{{{pv}}},"ent_net_a_payer":{{{pv}}}},"lignes":[{"lig_id":1,"lig_tyl_id":3,"lig_qte":{{{pv}}},"lig_pv":{{{pv}}},"lig_coef_remise":0.{{{pv}}},"lig_montant_ht":{{{pv}}},"lig_pa":{{{pv}}},"lig_pr":{{{pv}}},"lig_coef_benef":{{{pv}}}}]}""").RootElement;
        var json = System.Text.Json.JsonSerializer.SerializeToNode(ComparaisonVersions.Comparer(Version(71), Version(83)), JsonCalcul.Options)!;
        Assert.DoesNotContain("\"pa\"", json.ToJsonString());
        Assert.DoesNotContain("coef_benef", json.ToJsonString());

        MontantsVente.Masquer(json);

        foreach (var cote in new[] { "avant", "apres" })
        {
            Assert.All(json[cote]!.AsObject(), c => Assert.Null(c.Value));
            var ligne = json["lignes"]![0]![cote]!;
            Assert.Null(ligne["prix"]);
            Assert.Null(ligne["montant_ht"]);
            Assert.Null(ligne["coef_remise"]);
            Assert.NotNull(ligne["quantite"]);
        }
        Assert.Equal(4, json["champs"]!.AsArray().Count);
        Assert.Equal(MontantsVente.Mode.PieceVente, MontantsVente.Trouver("/api/documents/{id:long}/historique/{hisId:long}/detail", "GET")?.Mode);
    }

    [Fact]
    public async Task Profil_sans_le_droit_piece_de_vente_masquee_et_en_lecture_seule()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");
        var devis = await s.CreerAsync(TypesDocument.VDevis, tiers);
        var achat = await s.CreerAsync(TypesDocument.ACommande, tiers);

        s.Profil = "SAISIE";
        var visible = await s.LireAsync(devis);
        Assert.Equal(5m, visible["lignes"]![0]!["lig_pv"]!.GetValue<decimal>());
        Assert.Null(visible["montants_masques"]);

        s.Profil = "MAGASINIER";
        var masque = await s.LireAsync(devis);
        Assert.Null(masque["lignes"]![0]!["lig_pv"]);
        Assert.NotNull(masque["lignes"]![0]!["lig_qte"]);
        Assert.True(masque["montants_masques"]!.GetValue<bool>());
        Assert.Equal(5m, (await s.LireAsync(achat))["lignes"]![0]!["lig_pv"]!.GetValue<decimal>());
        // Enregistrer une pièce masquée la viderait : refusé, comme une création.
        Assert.Equal(403, (await s.EnvoyerAsync(HttpMethod.Post, $"/api/documents/{devis}/valider", new { ent_version = masque["document"]!["ent_version"]!.GetValue<long>() })).Statut);
        Assert.Equal(403, (await s.EnvoyerAsync(HttpMethod.Post, "/api/documents", new { ent_tyd_id = await ServeurDocumentsEssai.TypeAsync(TypesDocument.VDevis) })).Statut);
    }
}
