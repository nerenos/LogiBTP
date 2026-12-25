using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using LogiBTP.Reglements;
using LogiBTP.Reglements.Web;
using LogiBTP.Socle.Donnees;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Retenue de garantie non libérée (campagne T1223d, S10-2) contre la base LOGIBTP_TEST_PG : pointage refusé tant que
/// l'échéance de retenue n'a pas de date, accepté une fois libérée ; part cautionnée pointable.
/// </summary>
public sealed class RetenueNonExigibleBaseTests
{
    private static Task ExecuterAsync(string sql, params (string, object)[] p) => ServeurDocumentsEssai.ExecuterAsync(sql, p);

    [Fact]
    public async Task Pointage_refuse_puis_accepte_a_la_liberation()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync(
            api => api.MapModuleReglement(),
            services => services.AddModuleReglement<SpecialisationReglementBtp>((sp, o) => o.ConfigurerBase(sp).UseSnakeCaseNamingConvention()));
        if (s is null) return;
        var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");
        var facture = await s.CreerAsync(TypesDocument.VFacture, tiers, 10m, 100m);
        await s.ValiderAsync(facture);
        await ExecuterAsync("""
            DELETE FROM document_echeance WHERE ech_ent_id = @e;
            INSERT INTO document_echeance (ech_ent_id, ech_rang, ech_date, ech_montant, ech_nature) VALUES (@e, 1, CURRENT_DATE, 950, 'NORMALE'), (@e, 2, NULL, 50, 'RETENUE')
            """, ("e", facture));
        var retenue = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT ech_id FROM document_echeance WHERE ech_ent_id = @e AND ech_rang = 2", ("e", facture));
        object Reglement(decimal montant) => new { tiers_id = tiers, sens = "E", date = "2026-12-24", mode = "VIR", montant, pointages = new[] { new { echeance_id = retenue, montant } } };
        try
        {
            var (statut, refus) = await s.EnvoyerAsync(HttpMethod.Post, "/api/reglements", Reglement(50));
            Assert.Equal(422, statut);
            Assert.Equal(ErreursReglement.RetenueNonExigible, refus!["code"]!.GetValue<string>());

            // Caution de 20 : cette part est exigible avec la pièce, pas davantage.
            await s.ReussirAsync(HttpMethod.Post, "/api/reglements/cautions", new { tiers_id = tiers, organisme = "ZZRET", montant = 20, date = "2026-01-01" });
            Assert.Equal(422, (await s.EnvoyerAsync(HttpMethod.Post, "/api/reglements", Reglement(30))).Statut);
            await s.ReussirAsync(HttpMethod.Post, "/api/reglements", Reglement(20));

            await ExecuterAsync("UPDATE document_echeance SET ech_date = CURRENT_DATE WHERE ech_id = @r", ("r", retenue));
            await s.ReussirAsync(HttpMethod.Post, "/api/reglements", Reglement(30));
        }
        finally
        {
            await ExecuterAsync("""
                DELETE FROM reglement WHERE reg_id IN (SELECT poi_reg_id FROM pointage WHERE poi_echeance_id = @r);
                DELETE FROM caution WHERE cau_organisme = 'ZZRET'
                """, ("r", retenue));
        }
    }
}
