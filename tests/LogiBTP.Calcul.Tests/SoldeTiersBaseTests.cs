using System.Globalization;
using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using LogiBTP.Relances.Web;
using LogiBTP.Reglements.Web;
using LogiBTP.Socle.Donnees;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Routes de l'onglet « Solde » de la fiche tiers (campagne T1223d, S10-4) contre la base LOGIBTP_TEST_PG : échéances
/// ouvertes du tiers seulement, prochaine relance quinze jours après la première échéance.
/// </summary>
public sealed class SoldeTiersBaseTests
{
    [Fact]
    public async Task Echeances_ouvertes_et_prochaine_relance_du_tiers()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync(
            api => { api.MapModuleReglement(); api.MapModuleRelance(); },
            services =>
            {
                services.AddModuleReglement<SpecialisationReglementBtp>((sp, o) => o.ConfigurerBase(sp).UseSnakeCaseNamingConvention());
                services.AddModuleRelance<SpecialisationRelanceBtp>((sp, o) => o.ConfigurerBase(sp).UseSnakeCaseNamingConvention());
            });
        if (s is null) return;
        // Tiers sans aucune pièce ni règle propre : seules celles du test comptent.
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("""
            INSERT INTO personne (per_code, per_raison_sociale, per_niv_code) SELECT 'ZZSOLDE', 'ZZ Solde', per_niv_code FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1 RETURNING per_id::bigint
            """);
        try
        {
            var facture = await s.CreerAsync(TypesDocument.VFacture, tiers, 10m, 100m);
            await s.ValiderAsync(facture);
            await ServeurDocumentsEssai.ExecuterAsync("""
                DELETE FROM document_echeance WHERE ech_ent_id = @e;
                INSERT INTO document_echeance (ech_ent_id, ech_rang, ech_date, ech_montant, ech_nature) VALUES (@e, 1, CURRENT_DATE + 30, 950, 'NORMALE'), (@e, 2, NULL, 50, 'RETENUE')
                """, ("e", facture));
            var ouvertes = (await s.ReussirAsync(HttpMethod.Get, $"/api/reglements/echeances?tiers={tiers}&ouvertes=true")).AsArray();
            Assert.Equal([950m, 50m], ouvertes.Select(e => e!["reste"]!.GetValue<decimal>()));
            Assert.All(ouvertes, e => Assert.Equal(facture, e!["piece_id"]!.GetValue<long>()));

            var prochaine = await s.ReussirAsync(HttpMethod.Get, $"/api/relances/prochaine?tiers={tiers}");
            Assert.Equal(0, prochaine["dues"]!.GetValue<int>());
            Assert.Equal(DateOnly.FromDateTime(DateTime.Today).AddDays(45).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), prochaine["date"]!.GetValue<string>());
        }
        finally
        {
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_tiers_id = NULL WHERE ent_tiers_id = @t; DELETE FROM personne WHERE per_id = @t", ("t", tiers));
        }
    }
}
