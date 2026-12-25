using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using LogiBTP.Reglements;
using LogiBTP.Reglements.Web;
using LogiBTP.Socle.Donnees;
using LogiBTP.SousTraitance.Web;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Sous-traitant non conforme (T1223d, plan 3, lot 2, S9-1), contre la base LOGIBTP_TEST_PG : règlement refusé tant que le
/// Kbis ou l'URSSAF manquent, forcé avec un motif gardé ; avertissement à la validation d'une pièce de sous-traitance.
/// </summary>
[Collection("ServeurDocuments")]
public class SousTraitantNonConformeTests
{
    private static void Base(IServiceProvider sp, DbContextOptionsBuilder o) => o.ConfigurerBase(sp).UseSnakeCaseNamingConvention();

    private static Task<ServeurDocumentsEssai?> DemarrerAsync() => ServeurDocumentsEssai.DemarrerAsync(
        api => api.MapModuleReglement(),
        s => { s.AddModuleReglement<SpecialisationReglementBtp>(Base); s.AddModuleSousTraitance<SpecialisationSousTraitanceBtp>(Base); });

    private static async Task<long> TiersAsync(bool marche)
    {
        var t = await ServeurDocumentsEssai.ScalaireAsync<long>("INSERT INTO personne (per_code, per_niv_code, per_raison_sociale) VALUES ('ZZST' || (random() * 1e9)::bigint, 'SOCIETE', 'ZZ Plomberie') RETURNING per_id");
        if (marche)
        {
            await ServeurDocumentsEssai.ExecuterAsync("""
                INSERT INTO marche (mar_code, mar_libelle, mar_sens, mar_tiers_id, mar_cha_id)
                SELECT 'ZZST' || @t, 'Essai conformité', 'ST', @t, cha_id FROM chantier ORDER BY cha_id LIMIT 1
                """, ("t", t));
        }
        return t;
    }

    private static Task NettoyerAsync(long t) => ServeurDocumentsEssai.ExecuterAsync(
        "DELETE FROM reglement WHERE reg_tiers_id = @t; UPDATE document SET ent_tiers_id = NULL WHERE ent_tiers_id = @t; DELETE FROM marche WHERE mar_tiers_id = @t; DELETE FROM personne WHERE per_id = @t", ("t", t));

    private static object Reglement(long tiers, string sens = "D", string? motif = null) =>
        new { tiers_id = tiers, sens, date = "2026-12-24", mode = "VIREMENT", montant = 100, pointages = Array.Empty<object>(), motif_forcage = motif };

    [Fact]
    public async Task Le_paiement_d_un_sous_traitant_sans_Kbis_est_refuse_puis_force_avec_son_motif()
    {
        await using var s = await DemarrerAsync();
        if (s is null) return;
        var t = await TiersAsync(true);
        try
        {
            var blocage = await s.ReussirAsync(HttpMethod.Get, $"/api/reglements/blocage?tiers={t}");
            Assert.Contains("Kbis", blocage["motifs"]!.ToJsonString());
            Assert.True(blocage["forcable"]!.GetValue<bool>());

            var (statut, corps) = await s.EnvoyerAsync(HttpMethod.Post, "/api/reglements", Reglement(t));
            Assert.Equal(422, statut);
            Assert.Equal(ErreursReglement.PaiementBloque, corps!["code"]!.GetValue<string>());

            var r = await s.ReussirAsync(HttpMethod.Post, "/api/reglements", Reglement(t, motif: "Kbis attendu demain, accord du gérant"));
            Assert.Equal("Kbis attendu demain, accord du gérant", r["force_motif"]!.GetValue<string>());
            Assert.Equal("zzpieces", r["force_par"]!.GetValue<string>());

            // Encaissement du même tiers : jamais bloqué.
            Assert.Null((await s.ReussirAsync(HttpMethod.Post, "/api/reglements", Reglement(t, "E")))["force_motif"]);
        }
        finally { await NettoyerAsync(t); }
    }

    [Fact]
    public async Task Un_fournisseur_qui_n_est_pas_sous_traitant_n_est_pas_bloque()
    {
        await using var s = await DemarrerAsync();
        if (s is null) return;
        var t = await TiersAsync(false);
        try { await s.ReussirAsync(HttpMethod.Post, "/api/reglements", Reglement(t)); }
        finally { await NettoyerAsync(t); }
    }

    [Theory]
    [InlineData(TypesDocument.TAo, true)]
    [InlineData(TypesDocument.TCommande, true)]
    [InlineData(TypesDocument.TFactureAvt, true)]
    [InlineData(TypesDocument.ACommande, false)]
    public async Task La_validation_d_une_piece_de_sous_traitance_avertit(string type, bool averti)
    {
        await using var s = await DemarrerAsync();
        if (s is null) return;
        var t = await TiersAsync(true);
        try
        {
            var id = await s.CreerAsync(type, t);
            var l = (await s.ReussirAsync(HttpMethod.Get, $"/api/documents/{id}/avertissements?action=VALIDER")).AsArray();
            Assert.Equal(averti, l.Any(m => m!["code"]!.GetValue<string>() == AvertissementsGestion.SousTraitantNonConforme && m["message"]!.GetValue<string>().Contains("Kbis")));
        }
        finally { await NettoyerAsync(t); }
    }
}
