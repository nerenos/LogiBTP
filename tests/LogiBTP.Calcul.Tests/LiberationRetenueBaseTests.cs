using LogiBTP.Documents;
using System.Text.Json.Nodes;
using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Libération de la retenue depuis l'onglet Retenue du marché (campagne T1223d, S10-3) contre la base LOGIBTP_TEST_PG :
/// refusée tant que la réception a des réserves, acceptée avec leur levée ; l'échéance est datée et le recalcul de
/// l'échéancier garde sa date.
/// </summary>
public sealed class LiberationRetenueBaseTests
{
    private static Task ExecuterAsync(string sql, params (string, object)[] p) => ServeurDocumentsEssai.ExecuterAsync(sql, p);

    private static Task<DateOnly?> DateRetenueAsync(long facture) => ServeurDocumentsEssai.ScalaireAsync<string>(
        "SELECT coalesce(max(ech_date)::text, '') FROM document_echeance WHERE ech_ent_id = @e AND ech_nature = 'RETENUE'", ("e", facture))
        .ContinueWith(t => t.Result.Length == 0 ? (DateOnly?)null : DateOnly.Parse(t.Result), TaskScheduler.Default);

    [Fact]
    public async Task Reserves_levees_par_la_liberation_echeance_datee()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync(api => api.MapRetenuesMarche());
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");
        var aujourdhui = DateOnly.FromDateTime(DateTime.Today);
        var marche = await ServeurDocumentsEssai.ScalaireAsync<int>("""
            INSERT INTO marche (mar_cha_id, mar_code, mar_libelle, mar_tiers_id, mar_retenue_pct, mar_date_reception, mar_reserves)
            VALUES ((SELECT cha_id FROM chantier ORDER BY cha_id LIMIT 1), 'ZZLIB', 'Essai libération', @t, 5, @r, TRUE) RETURNING mar_id
            """, ("t", tiers), ("r", aujourdhui.AddYears(-2)));
        var facture = await s.CreerAsync(TypesDocument.VFacture, tiers, 10m, 100m);
        await s.ValiderAsync(facture);
        await ExecuterAsync("""
            UPDATE document SET ent_marche_id = @m WHERE ent_id = @e;
            UPDATE document_ligne SET lig_pied_retenue = TRUE, lig_montant_ht = -50 WHERE lig_ent_id = @e AND lig_tyl_id <> @l;
            DELETE FROM document_echeance WHERE ech_ent_id = @e;
            INSERT INTO document_echeance (ech_ent_id, ech_rang, ech_date, ech_montant, ech_nature) VALUES (@e, 1, CURRENT_DATE, 950, 'NORMALE'), (@e, 2, NULL, 50, 'RETENUE')
            """, ("m", marche), ("e", facture), ("l", TL.Element));
        var route = $"/api/structure/marches/{marche}/retenue";
        try
        {
            var lu = await s.ReussirAsync(HttpMethod.Get, route);
            Assert.Equal(5m, lu["retenue_pct"]!.GetValue<decimal>());
            var (statut, refus) = await s.EnvoyerAsync(HttpMethod.Post, $"{route}/liberer", new { le = aujourdhui });
            Assert.Equal((422, "RET_RESERVES"), (statut, refus!["code"]!.GetValue<string>()));
            Assert.Null(await DateRetenueAsync(facture));

            var libere = await s.ReussirAsync(HttpMethod.Post, $"{route}/liberer", new { le = aujourdhui, reserves_levees_le = aujourdhui });
            Assert.Equal(aujourdhui.ToString("yyyy-MM-dd"), libere["levees_le"]!.GetValue<string>());
            Assert.NotNull(libere["liberee_le"]);
            Assert.Equal(aujourdhui, await DateRetenueAsync(facture));

            // Réception de moins d'un an : échéance datée à son terme, retenue pas encore libérée.
            await ExecuterAsync("""
                UPDATE marche SET mar_date_reception = @r, mar_retenue_liberee_le = NULL WHERE mar_id = @m;
                UPDATE document_echeance SET ech_date = NULL WHERE ech_ent_id = @e AND ech_nature = 'RETENUE'
                """, ("m", marche), ("e", facture), ("r", aujourdhui.AddMonths(-3)));
            JsonNode datee = await s.ReussirAsync(HttpMethod.Post, $"{route}/liberer", new { le = aujourdhui });
            Assert.Null(datee["liberee_le"]);
            Assert.Equal(aujourdhui.AddMonths(-3).AddYears(1), await DateRetenueAsync(facture));
        }
        finally
        {
            await ExecuterAsync("UPDATE document SET ent_marche_id = NULL WHERE ent_marche_id = @m; DELETE FROM marche WHERE mar_id = @m", ("m", marche));
        }
    }
}
