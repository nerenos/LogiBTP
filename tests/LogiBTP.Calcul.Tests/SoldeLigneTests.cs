using System.Text.Json.Nodes;
using LogiBTP.Domaine;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Solde à la main d'une ligne ou d'une commande fournisseur validée (T1223d, plan 3, lots 4 et 5), contre la base
/// LOGIBTP_TEST_PG : reliquat, réception proposée, annulation, statut Soldée, refus.
/// </summary>
public class SoldeLigneTests
{
    private static async Task<List<long>> CommandeAsync(ServeurDocumentsEssai s, long id, int lignes, bool valider = true)
    {
        await ServeurDocumentsEssai.ExecuterAsync("""
            INSERT INTO document_ligne (lig_ent_id, lig_ordre, lig_tyl_id, lig_code, lig_libelle_html, lig_qte, lig_qte_vendue, lig_unt_code, lig_pa, lig_pv, lig_pv_fixe, lig_nat_id, lig_tva_id, lig_type_prix)
            SELECT lig_ent_id, 1 + n, lig_tyl_id, lig_code || n, lig_libelle_html, lig_qte, lig_qte_vendue, lig_unt_code, lig_pa, lig_pv, lig_pv_fixe, lig_nat_id, lig_tva_id, lig_type_prix
            FROM document_ligne, generate_series(1, @n) n WHERE lig_ent_id = @e
            """, ("e", id), ("n", lignes - 1));
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_tiers_id = @t, ent_chantier_id = (SELECT min(cha_id) FROM chantier) WHERE ent_id = @e", ("t", tiers), ("e", id));
        if (valider) await s.ValiderAsync(id);
        return [.. (await s.LireAsync(id))["lignes"]!.AsArray().Select(l => l!["lig_id"]!.GetValue<long>())];
    }

    private static JsonNode Etape(JsonNode suivi, long ligne, string etape) => suivi.AsArray().First(l => l!["lig_id"]!.GetValue<long>() == ligne)!["etapes"]!
        .AsArray().First(e => e!["etape"]!.GetValue<string>() == etape)!;

    private static Task<JsonNode> ReceptionnerAsync(ServeurDocumentsEssai s, long id, object[]? lignes = null) =>
        TransformerAsync(s, id, TypesDocument.AReception, lignes);

    private static async Task<JsonNode> TransformerAsync(ServeurDocumentsEssai s, long id, string cible, object[]? lignes = null)
    {
        var r = await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{id}/transformer",
            new { cible_tyd_id = await ServeurDocumentsEssai.TypeAsync(cible), lignes = lignes ?? [], choix = Array.Empty<object>() });
        s.Suivre(r);
        return r;
    }

    private static Task<string> StatutAsync(long id) =>
        ServeurDocumentsEssai.ScalaireAsync<string>("SELECT std_code::text FROM document JOIN statut_document ON std_id = ent_std_id WHERE ent_id = @e", ("e", id));

    private static Task<string> EtatAsync(long id) => ServeurDocumentsEssai.ScalaireAsync<string>("SELECT etat FROM v_liste_documents WHERE id = @e", ("e", id));

    private static Task<decimal> TotalSoldeAsync(long id) => ServeurDocumentsEssai.ScalaireAsync<decimal>("SELECT total_solde FROM v_liste_documents WHERE id = @e", ("e", id));

    /// <summary>Demande du chantier commandée : le marché de la demande suit la commande, pas la facture d'avancement (B1225B-M20).</summary>
    [Fact]
    public void Le_marche_de_la_demande_suit_la_commande_fournisseur()
    {
        static LogiBTP.Documents.TypeDocument Type(string code, string famille, string? avancement = null) => new() { TydCode = code, TydFamille = famille, TydAvancement = avancement };
        int? Marche(LogiBTP.Documents.TypeDocument source, LogiBTP.Documents.TypeDocument cible)
        {
            var d = new DocumentBtp { EntMarcheId = 7, EntTiersId = 3 };
            new LogiBTP.Api.Btp.SpecialisationBtp().PreparerEnteteTransformee(d, source, cible);
            return d.EntMarcheId;
        }
        var (demande, commande) = (Type("E_DAP", "E"), Type(TypesDocument.ACommande, "A"));
        Assert.Equal(7, Marche(demande, commande));
        Assert.Equal(7, Marche(commande, Type(TypesDocument.AReception, "A")));
        Assert.Null(Marche(commande, Type(TypesDocument.AFactureAvt, "A", "F")));
        Assert.Null(Marche(demande, Type(TypesDocument.TCommande, "T")));
        Assert.Null(Marche(Type(TypesDocument.VCommande, "V"), commande));
    }

    [Fact]
    public async Task Une_ligne_soldee_sort_du_reste_puis_le_solde_s_annule()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var id = await s.CreerAsync(TypesDocument.ACommande);
        Assert.Equal(422, (await s.EnvoyerAsync(HttpMethod.Post, $"/api/documents/{id}/clore", new { motif = "Brouillon" })).Statut);
        var l = await CommandeAsync(s, id, 3);
        var url = $"/api/documents/{id}/lignes/{l[2]}/solder";

        Assert.Equal(422, (await s.EnvoyerAsync(HttpMethod.Post, url, new { motif = " " })).Statut);
        var suivi = await s.ReussirAsync(HttpMethod.Post, url, new { motif = "Article arrêté par le fournisseur" });
        Assert.Equal(0m, Etape(suivi, l[2], "RECEPTION")["reliquat"]!.GetValue<decimal>());
        Assert.Equal(0m, Etape(suivi, l[2], "FACTURATION")["reliquat"]!.GetValue<decimal>());
        Assert.Equal(10m, Etape(suivi, l[1], "RECEPTION")["reliquat"]!.GetValue<decimal>());
        var solde = suivi.AsArray().First(x => x!["lig_id"]!.GetValue<long>() == l[2])!["solde_manuel"]!;
        Assert.Equal("Article arrêté par le fournisseur", solde["motif"]!.GetValue<string>());
        // La réception reprend les deux autres lignes ; la ligne soldée est à 0. Ni nouvel indice ni dévalidation.
        var reception = await ReceptionnerAsync(s, id);
        Assert.Equal(2, reception["lignes"]!.AsArray().Count(x => x!["lig_qte_vendue"]?.GetValue<decimal>() is > 0));
        Assert.True((await s.LireAsync(id))["document"]!["ent_verrouille"]!.GetValue<bool>());

        suivi = await s.ReussirAsync(HttpMethod.Delete, url);
        Assert.Equal(10m, Etape(suivi, l[2], "RECEPTION")["reliquat"]!.GetValue<decimal>());
    }

    [Fact]
    public async Task Clore_solde_ce_qui_ne_viendra_pas_et_laisse_le_recu_a_facturer()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var id = await s.CreerAsync(TypesDocument.ACommande);
        var l = await CommandeAsync(s, id, 2);
        var bl = await ReceptionnerAsync(s, id, [new { lig_id = l[0], qte = 6 }]);
        Assert.Equal("ACCEPTE", await EtatAsync(id));
        await s.ValiderAsync(bl["document"]!["ent_id"]!.GetValue<long>());
        Assert.Equal("LIVREE_PARTIEL", await EtatAsync(id));
        Assert.Equal(100m, await TotalSoldeAsync(id));

        var suivi = await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{id}/clore", new { motif = "Complément non livré" });
        // Reçu 6 sur 20 à 5 € : 30 € restent dans le total de la commande soldée.
        Assert.Equal("SOLDE", await EtatAsync(id));
        Assert.Equal(30m, await TotalSoldeAsync(id));
        Assert.Equal(0m, Etape(suivi, l[0], "RECEPTION")["reliquat"]!.GetValue<decimal>());
        Assert.Equal(6m, Etape(suivi, l[0], "FACTURATION")["reliquat"]!.GetValue<decimal>());
        Assert.Equal(0m, Etape(suivi, l[1], "FACTURATION")["reliquat"]!.GetValue<decimal>());
        Assert.Equal("SOLDE", await StatutAsync(id));
        Assert.Equal(422, (await s.EnvoyerAsync(HttpMethod.Post, $"/api/documents/{id}/clore", new { motif = "Encore" })).Statut);
    }

    /// <summary>Bon de retour validé → avoir (S8-6) : prix de la commande, reliquats de la commande rouverts une seule fois.</summary>
    [Fact]
    public async Task Un_retour_se_transforme_en_avoir_au_prix_de_la_commande()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var id = await s.CreerAsync(TypesDocument.ACommande);
        var l = await CommandeAsync(s, id, 1);
        var bl = await ReceptionnerAsync(s, id);
        var blId = bl["document"]!["ent_id"]!.GetValue<long>();
        await s.ValiderAsync(blId);
        await s.ValiderAsync((await TransformerAsync(s, blId, TypesDocument.AFacture))["document"]!["ent_id"]!.GetValue<long>());
        var ligneBl = bl["lignes"]!.AsArray().First(x => x!["lig_origine_id"]?.GetValue<long>() == l[0])!["lig_id"]!.GetValue<long>();
        var retour = await TransformerAsync(s, blId, TypesDocument.ARetour, [new { lig_id = ligneBl, qte = 2 }]);
        var retourId = retour["document"]!["ent_id"]!.GetValue<long>();
        await s.ValiderAsync(retourId);
        var suivi = await SuiviAsync(s, id);
        Assert.Equal(2m, Etape(suivi, l[0], "RECEPTION")["reliquat"]!.GetValue<decimal>());

        var avoir = await TransformerAsync(s, retourId, TypesDocument.AAvoir);
        var commande = (await s.LireAsync(id))["lignes"]!.AsArray().First(x => x!["lig_id"]!.GetValue<long>() == l[0])!;
        var ligne = Assert.Single(avoir["lignes"]!.AsArray(), x => x!["lig_qte_vendue"]?.GetValue<decimal>() is > 0)!;
        Assert.Equal(2m, ligne["lig_qte_vendue"]!.GetValue<decimal>());
        Assert.Equal(commande["lig_pv"]!.GetValue<decimal>(), ligne["lig_pv"]!.GetValue<decimal>());
        suivi = await SuiviAsync(s, id);
        Assert.Equal(2m, Etape(suivi, l[0], "RECEPTION")["reliquat"]!.GetValue<decimal>());
        Assert.Equal(2m, Etape(suivi, l[0], "FACTURATION")["reliquat"]!.GetValue<decimal>());
    }

    /// <summary>Demande de prix de deux chantiers (S8-3) : la commande des lignes d'un chantier porte ce chantier.</summary>
    [Fact]
    public async Task Une_demande_de_prix_de_deux_chantiers_donne_une_commande_par_chantier()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var chantiers = await ServeurDocumentsEssai.ScalaireAsync<int[]>("SELECT array_agg(cha_id ORDER BY cha_id) FROM (SELECT cha_id FROM chantier ORDER BY cha_id LIMIT 2) x");
        if (chantiers.Length < 2) return;
        var id = await s.CreerAsync(TypesDocument.ADevis);
        var l = await CommandeAsync(s, id, 2, valider: false);
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document_ligne SET lig_cha_id = @c WHERE lig_id = @l", ("c", chantiers[1]), ("l", l[1]));
        await s.ValiderAsync(id);
        foreach (var (ligne, chantier) in new[] { (l[0], chantiers[0]), (l[1], chantiers[1]) })
        {
            var commande = await TransformerAsync(s, id, TypesDocument.ACommande, [new { lig_id = ligne, qte = 10 }]);
            Assert.Equal(chantier, commande["document"]!["ent_chantier_id"]!.GetValue<int>());
            Assert.Single(commande["lignes"]!.AsArray(), x => x!["lig_qte_vendue"]?.GetValue<decimal>() is > 0);
        }
    }

    private static async Task<JsonNode> SuiviAsync(ServeurDocumentsEssai s, long id) => await s.ReussirAsync(HttpMethod.Get, $"/api/documents/{id}/suivi");
}
