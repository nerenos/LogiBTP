using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using LogiBTP.Reglements.Web;
using LogiBTP.Socle.Donnees;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Montants signés et reste dû des listes (campagne T1223d, S10-4, S10-6, S16-4) contre la base LOGIBTP_TEST_PG :
/// un avoir se soustrait dans v_liste_documents ; reste_du suit les règlements et reste vide sur un brouillon.
/// </summary>
public sealed class ListeAvoirsBaseTests
{
    private static Task<decimal> SommeAsync(string colonne, params long[] ids) =>
        ServeurDocumentsEssai.ScalaireAsync<decimal>($"SELECT coalesce(sum({colonne}), 0) FROM v_liste_documents WHERE id = ANY(@i)", ("i", ids));

    [Theory]
    [InlineData(TypesDocument.AFacture, TypesDocument.AAvoir)]
    [InlineData(TypesDocument.VFacture, TypesDocument.VAvoir)]
    public async Task Un_avoir_se_soustrait_dans_la_liste(string facture, string avoir)
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        // CH-2026-003 : 687,30 de facture, 12,60 d'avoir ; le total des pièces d'achat est 674,70 et non 699,90.
        var f = await s.CreerAsync(facture, null, 1m, 687.30m);
        var a = await s.CreerAsync(avoir, null, 1m, 12.60m);
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_total_ht = CASE ent_id WHEN @f THEN 687.30 ELSE 12.60 END WHERE ent_id IN (@f, @a)", ("f", f), ("a", a));
        Assert.Equal(674.70m, await SommeAsync("total_ht", f, a));
        Assert.Equal(-12.60m, await SommeAsync("total_ht", a));
        // La pièce garde ses montants positifs ; un avoir déjà négatif n'est pas retourné.
        Assert.Equal(12.60m, await ServeurDocumentsEssai.ScalaireAsync<decimal>("SELECT ent_total_ht FROM document WHERE ent_id = @a", ("a", a)));
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_total_ht = -12.60, ent_net_a_payer = -12.60 WHERE ent_id = @a", ("a", a));
        Assert.Equal(-12.60m, await SommeAsync("total_ht", a));
    }

    /// <summary>Un retour se soustrait des livraisons, comme un avoir des factures (B1227A-M5).</summary>
    [Theory]
    [InlineData(TypesDocument.AReception, TypesDocument.ARetour)]
    [InlineData(TypesDocument.VReception, TypesDocument.VRetour)]
    public async Task Un_retour_se_soustrait_des_livraisons(string livraison, string retour)
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var l = await s.CreerAsync(livraison, null, 1m, 100m);
        var r = await s.CreerAsync(retour, null, 1m, 30m);
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_total_ht = CASE ent_id WHEN @l THEN 100 ELSE 30 END WHERE ent_id IN (@l, @r)", ("l", l), ("r", r));
        Assert.Equal(70m, await SommeAsync("total_ht", l, r));
    }

    /// <summary>Échu (B1227A-M6) : échéances dépassées non réglées seules, plus ancienne d'abord ; rien sur une pièce à échoir.</summary>
    [Fact]
    public async Task Echu_et_retard_des_echeances_depassees()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");
        var facture = await s.CreerAsync(TypesDocument.VFacture, tiers, 10m, 100m);
        await s.ValiderAsync(facture);
        await ServeurDocumentsEssai.ExecuterAsync("""
            DELETE FROM document_echeance WHERE ech_ent_id = @e;
            INSERT INTO document_echeance (ech_ent_id, ech_rang, ech_date, ech_montant, ech_nature)
              VALUES (@e, 1, CURRENT_DATE - 40, 600, 'NORMALE'), (@e, 2, CURRENT_DATE + 20, 350, 'NORMALE'), (@e, 3, NULL, 50, 'RETENUE')
            """, ("e", facture));
        Assert.Equal((600m, 40m, 1000m), (await SommeAsync("echu", facture), await SommeAsync("retard_jours::numeric", facture), await SommeAsync("reste_du", facture)));
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document_echeance SET ech_date = CURRENT_DATE + 5 WHERE ech_ent_id = @e AND ech_rang = 1", ("e", facture));
        Assert.Equal((0m, 0m), (await SommeAsync("echu", facture), await SommeAsync("retard_jours::numeric", facture)));
    }

    [Fact]
    public async Task Reste_du_suit_les_reglements()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync(
            api => api.MapModuleReglement(),
            services => services.AddModuleReglement<SpecialisationReglementBtp>((sp, o) => o.ConfigurerBase(sp).UseSnakeCaseNamingConvention()));
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");
        var facture = await s.CreerAsync(TypesDocument.VFacture, tiers, 10m, 100m);
        Assert.True(await ServeurDocumentsEssai.ScalaireAsync<bool>("SELECT reste_du IS NULL FROM v_liste_documents WHERE id = @e", ("e", facture)));
        await s.ValiderAsync(facture);
        await ServeurDocumentsEssai.ExecuterAsync("""
            DELETE FROM document_echeance WHERE ech_ent_id = @e;
            INSERT INTO document_echeance (ech_ent_id, ech_rang, ech_date, ech_montant, ech_nature) VALUES (@e, 1, CURRENT_DATE, 950, 'NORMALE'), (@e, 2, NULL, 50, 'RETENUE')
            """, ("e", facture));
        Assert.Equal(1000m, await SommeAsync("reste_du", facture));
        var echeance = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT ech_id FROM document_echeance WHERE ech_ent_id = @e AND ech_rang = 1", ("e", facture));
        try
        {
            await s.ReussirAsync(HttpMethod.Post, "/api/reglements", new { tiers_id = tiers, sens = "E", date = "2026-12-24", mode = "VIR", montant = 400, pointages = new[] { new { echeance_id = echeance, montant = 400 } } });
            Assert.Equal(600m, await SommeAsync("reste_du", facture));
        }
        finally
        {
            await ServeurDocumentsEssai.ExecuterAsync("DELETE FROM reglement WHERE reg_id IN (SELECT poi_reg_id FROM pointage WHERE poi_echeance_id = @r)", ("r", echeance));
        }
    }
}
