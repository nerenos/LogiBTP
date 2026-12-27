using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Indices d'une pièce (motif, lignes changées, statut « Remplacé » dans la liste) et numéro d'engagement complété après
/// la validation (campagne B1226B, lot 6), base LOGIBTP_TEST_PG.
/// </summary>
public sealed class ValidationIndicesB1226BTests
{
    private static LigneComparee L(string numero, string libelle, decimal qte, decimal pu) => new(numero, null, libelle, qte, pu, qte * pu);

    [Fact]
    public void Lignes_changees_entre_deux_indices()
    {
        LigneComparee[] a = [L("1", "Béton", 10, 5), L("2", "Acier", 4, 2), L("3", "Coffrage", 1, 7)];
        Assert.Empty(ComparaisonIndices.Comparer(a, a));
        // Ligne insérée en tête : les autres, renumérotées, ne sont pas dites changées.
        var insere = ComparaisonIndices.Comparer(a, [L("1", "Terrassement", 1, 9), L("2", "Béton", 10, 5), L("3", "Acier", 4, 2), L("4", "Coffrage", 1, 7)]);
        Assert.Equal(("Terrassement", true), (Assert.Single(insere).Apres!.Libelle, insere[0].Avant is null));
        // Quantité changée, ligne retirée, libellé corrigé (retrouvé par le numéro).
        var change = ComparaisonIndices.Comparer(a, [L("1", "Béton", 12, 5), L("2", "Acier HA", 4, 2)]);
        Assert.Equal([(10m, 12m), (4m, 4m)], change.Where(c => c.Avant is not null && c.Apres is not null).Select(c => (c.Avant!.Qte!.Value, c.Apres!.Qte!.Value)));
        Assert.Equal("Coffrage", change.Single(c => c.Apres is null).Avant!.Libelle);
    }

    [Fact]
    public async Task Piece_devalidee_motif_lignes_changees_et_ancien_indice_remplace()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE per_casquettes ? 'CLIENT' ORDER BY per_id LIMIT 1");
        var ancien = await s.CreerAsync(TypesDocument.VDevis, tiers);
        await s.ValiderAsync(ancien);
        var nouveau = s.Suivre(await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{ancien}/devalider", new { motif = "Quantité fausse" }));
        var lu = await s.LireAsync(nouveau);
        lu["lignes"]!.AsArray().First(l => l!["lig_tyl_id"]!.GetValue<int>() == 3)!["lig_qte"] = 12;
        await s.ReussirAsync(HttpMethod.Put, $"/api/documents/{nouveau}", lu);

        var indices = (await s.ReussirAsync(HttpMethod.Get, $"/api/documents/{ancien}/tracabilite"))["indices"]!.AsArray();
        Assert.Equal([ancien, nouveau], indices.Select(i => i!["ent_id"]!.GetValue<long>()));
        Assert.Null(indices[0]!["motif"]);
        Assert.Equal("Quantité fausse", indices[1]!["motif"]!.GetValue<string>());
        var ligne = Assert.Single(indices[1]!["lignes"]!.AsArray())!;
        Assert.Equal((10m, 12m), (ligne["avant"]!["qte"]!.GetValue<decimal>(), ligne["apres"]!["qte"]!.GetValue<decimal>()));

        // Révision d'une situation : l'ancien indice reste « Validé » en base, la liste le dit remplacé (M45).
        async Task<string> EtatAsync(long id) => await ServeurDocumentsEssai.ScalaireAsync<string>("SELECT etat || ' ' || statut_code || ' ' || statut FROM v_liste_documents WHERE id = @e", ("e", id));
        Assert.Equal("REMPLACE REMPLACE Remplacé", await EtatAsync(ancien));
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_std_id = (SELECT std_id FROM statut_document WHERE std_tyd_id = ent_tyd_id AND std_code = 'VALIDE') WHERE ent_id = @e", ("e", ancien));
        Assert.Equal("REMPLACE REMPLACE Remplacé", await EtatAsync(ancien));
        Assert.StartsWith("BROUILLON", await EtatAsync(nouveau));
    }

    [Fact]
    public async Task Avoir_d_annulation_affiche_son_propre_etat()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var avoir = await s.CreerAsync(TypesDocument.VAvoir, null);
        await ServeurDocumentsEssai.ExecuterAsync("""
            UPDATE document SET ent_verrouille = TRUE, ent_nature_avoir = 'ANNULATION',
                   ent_std_id = (SELECT std_id FROM statut_document WHERE std_tyd_id = ent_tyd_id AND std_code = 'ANNULE') WHERE ent_id = @e
            """, ("e", avoir));
        Assert.Equal("AVOIR_ANNULATION ANNULE", await ServeurDocumentsEssai.ScalaireAsync<string>("SELECT etat || ' ' || statut_code FROM v_liste_documents WHERE id = @e", ("e", avoir)));
    }

    [Fact]
    public async Task Numero_d_engagement_complete_tant_que_la_facture_n_est_pas_partie()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync(g => g.MapEnvoiFe());
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE per_casquettes ? 'CLIENT' AND NOT per_fe_engagement ORDER BY per_id LIMIT 1");
        var facture = await s.CreerAsync(TypesDocument.VFacture, tiers);
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_verrouille = TRUE, ent_reference_externe = NULL WHERE ent_id = @e", ("e", facture));
        await ServeurDocumentsEssai.ExecuterAsync("INSERT INTO document_fe_emission (dfe_ent_id, dfe_etat, dfe_motif, dfe_erreur) VALUES (@e, 'ECHEC', 'INCOMPLETE', 'ENGAGEMENT_ABSENT')", ("e", facture));
        var url = $"/api/facture-electronique/documents/{facture}";
        // Client qui n'exige pas de numéro : rien à compléter.
        Assert.False((await s.ReussirAsync(HttpMethod.Get, $"{url}/envoi"))["engagement_modifiable"]!.GetValue<bool>());
        Assert.Equal(409, (await s.EnvoyerAsync(HttpMethod.Put, $"{url}/engagement", new { numero = "EJ-1" })).Statut);

        await ServeurDocumentsEssai.ExecuterAsync("UPDATE personne SET per_fe_engagement = TRUE WHERE per_id = @p", ("p", tiers));
        try
        {
            var avant = await s.ReussirAsync(HttpMethod.Get, $"{url}/envoi");
            Assert.True(avant["engagement_modifiable"]!.GetValue<bool>() && avant["engagement_manquant"]!.GetValue<bool>());
            Assert.Equal(422, (await s.EnvoyerAsync(HttpMethod.Put, $"{url}/engagement", new { numero = " " })).Statut);
            var apres = await s.ReussirAsync(HttpMethod.Put, $"{url}/engagement", new { numero = " EJ-1 " });
            Assert.Equal(("EJ-1", false), (apres["reference"]!.GetValue<string>(), apres["engagement_manquant"]!.GetValue<bool>()));
            // L'envoi en échec faute de données repart, le changement est à l'historique.
            Assert.Contains(apres["etat"]!.GetValue<string>(), new[] { EtatsEmissionFe.AEmettre, EtatsEmissionFe.Differee });
            Assert.Equal(1L, await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT count(*) FROM document_historique WHERE his_ent_id = @e AND his_motif LIKE '%engagement%EJ-1'", ("e", facture)));
        }
        finally
        {
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE personne SET per_fe_engagement = FALSE WHERE per_id = @p", ("p", tiers));
        }
    }
}
