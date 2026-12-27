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
        api => { api.MapModuleReglement(); api.MapStructure(); },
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

    /// <summary>B1226B-N8 : la part acceptée en paiement direct sort du reste à payer (retenue servie en dernier), le pointage est plafonné, et l'état de paiement suit.</summary>
    [Fact]
    public async Task La_part_payee_par_le_client_sort_du_reste_a_payer()
    {
        await using var s = await DemarrerAsync();
        if (s is null) return;
        var t = await TiersAsync(true);
        long id = 0;
        try
        {
            id = await s.CreerAsync(TypesDocument.TFactureAvt, t);
            await ServeurDocumentsEssai.ExecuterAsync("""
                UPDATE document SET ent_verrouille = TRUE, ent_total_ttc = 1000, ent_numero = 'ZZN8' || ent_id WHERE ent_id = @d;
                DELETE FROM document_echeance WHERE ech_ent_id = @d;
                INSERT INTO document_echeance (ech_ent_id, ech_rang, ech_nature, ech_date, ech_montant) VALUES (@d, 1, 'NORMALE', current_date, 950), (@d, 2, 'RETENUE', current_date + 365, 50);
                INSERT INTO stt_paiement_direct (spd_facture_id, spd_marche_id, spd_mode, spd_montant_demande, spd_montant_accepte, spd_etat, spd_recue_le, spd_maj_par)
                SELECT @d, mar_id, 'DELEGATION', 950, 600, 'PARTIELLE', current_date, 'zz' FROM marche WHERE mar_tiers_id = @t;
                """, ("d", id), ("t", t));
            var e = (await s.ReussirAsync(HttpMethod.Get, $"/api/reglements/echeances?tiers={t}&sens=D"))!.AsArray();
            decimal De(int i, string cle) => e[i]![cle]!.GetValue<decimal>();
            Assert.Equal([600m, 350m, 0m, 50m], new[] { De(0, "prise_en_charge"), De(0, "reste"), De(1, "prise_en_charge"), De(1, "reste") });

            var (statut, corps) = await s.EnvoyerAsync(HttpMethod.Post, "/api/reglements", new
            {
                tiers_id = t, sens = "D", date = "2026-12-24", mode = "VIREMENT", montant = 950, motif_forcage = "essai",
                pointages = new[] { new { echeance_id = De(0, "id"), montant = 950 } },
            });
            Assert.Equal(422, statut);
            Assert.Contains("payée par le client", corps!.ToJsonString(new() { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping }));

            // Paiement du sous-traitant constaté pour le tout : facture réglée sans règlement de notre part.
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE stt_paiement_direct SET spd_montant_accepte = 1000, spd_etat = 'PAYEE' WHERE spd_facture_id = @d", ("d", id));
            await using var db = new LogiBtpContext(new DbContextOptionsBuilder<LogiBtpContext>().UseNpgsql(ServeurDocumentsEssai.Connexion).UseSnakeCaseNamingConvention().Options);
            await SpecialisationReglementBtp.EtatPaiementAsync(db, [e[0]!["id"]!.GetValue<long>()], default);
            Assert.Equal("T", await ServeurDocumentsEssai.ScalaireAsync<string>("SELECT ent_etat_paiement::text FROM document WHERE ent_id = @d", ("d", id)));
        }
        finally
        {
            await ServeurDocumentsEssai.ExecuterAsync("DELETE FROM stt_paiement_direct WHERE spd_facture_id = @d; DELETE FROM document_echeance WHERE ech_ent_id = @d; UPDATE document SET ent_verrouille = FALSE WHERE ent_id = @d", ("d", id));
            await NettoyerAsync(t);
        }
    }

    /// <summary>B1226B, M30 et M31 : règles du tiers dès son choix, décennale dépassée sur la fiche annoncée « expirée ».</summary>
    [Fact]
    public async Task Les_regles_du_sous_traitant_sont_lues_des_son_choix()
    {
        await using var s = await DemarrerAsync();
        if (s is null) return;
        var t = await TiersAsync(true);
        try
        {
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE personne SET per_casquettes = jsonb_build_array('SOUS_TRAITANT'), per_st_autoliquidation = TRUE, per_st_decennale_fin = current_date - 1 WHERE per_id = @t", ("t", t));
            var r = await s.ReussirAsync(HttpMethod.Get, $"/api/structure/tiers-achat/{t}/regles");
            Assert.True(r["st_autoliquidation"]!.GetValue<bool>());
            Assert.False(r["tva_intracom"]!.GetValue<bool>());
            var pieces = r["pieces"]!.AsArray().Select(p => p!.GetValue<string>()).ToList();
            Assert.Contains(pieces, p => p.Contains("Kbis"));
            Assert.Contains(pieces, p => p.Contains("cennale") && p.Contains("expir"));
        }
        finally { await NettoyerAsync(t); }
    }
}
