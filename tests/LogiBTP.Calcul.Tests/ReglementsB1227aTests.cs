using LogiBTP.Api.Btp;
using LogiBTP.Domaine;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>Règlements, campagne B1227A contre la base LOGIBTP_TEST_PG : « Payé » avec un reste dû, argent reçu non pointé, situations à facturer.</summary>
public class ReglementsB1227aTests
{
    private static Task<string> EtatAsync(long id) => ServeurDocumentsEssai.ScalaireAsync<string>("SELECT etat FROM v_liste_documents WHERE id = @e", ("e", id));

    private static Task<long> TiersAsync() => ServeurDocumentsEssai.ScalaireAsync<long>("SELECT per_id::bigint FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1");

    private static Task<int> PayerAsync(long tiers, long piece, decimal montant) => ServeurDocumentsEssai.ScalaireAsync<int>("""
        WITH r AS (INSERT INTO reglement (reg_tiers_id, reg_sens, reg_date, reg_mode, reg_montant) VALUES (@t, 'E', current_date, 'VIREMENT', @m) RETURNING reg_id)
        INSERT INTO pointage (poi_reg_id, poi_echeance_id, poi_montant)
        SELECT r.reg_id, (SELECT min(ech_id) FROM document_echeance WHERE ech_ent_id = @e), @m FROM r RETURNING poi_reg_id::int
        """, ("t", tiers), ("e", piece), ("m", montant));

    [Fact]
    public async Task Echeancier_modifie_le_statut_paye_suit()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var tiers = await TiersAsync();
        var id = await s.CreerAsync(TypesDocument.VFacture, tiers);
        await s.ValiderAsync(id);
        var total = await ServeurDocumentsEssai.ScalaireAsync<decimal>("SELECT sum(ech_montant) FROM document_echeance WHERE ech_ent_id = @e", ("e", id));
        var ech = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT min(ech_id) FROM document_echeance WHERE ech_ent_id = @e", ("e", id));
        var reglement = await PayerAsync(tiers, id, total);
        try
        {
            await using var db = ServeurDocumentsEssai.Contexte<LogiBtpContext>();
            await SpecialisationReglementBtp.EtatPaiementAsync(db, [ech], default);
            Assert.Equal("PAYE", await EtatAsync(id));

            // Une échéance ajoutée après le paiement : la première est trop réglée, la seconde est due.
            await s.ReussirAsync(HttpMethod.Put, $"/api/documents/{id}/echeances", new object[]
            {
                new { id = ech, date = "2026-12-01", montant = total - 10m, mode = "VIREMENT", nature = "NORMALE" },
                new { id = (long?)null, date = "2026-12-31", montant = 10m, mode = "VIREMENT", nature = "NORMALE" },
            });
            Assert.Equal("PAYE_PARTIEL", await EtatAsync(id));

            // Retenue de garantie seule restante : payé, la liste dit que la retenue est due.
            await s.ReussirAsync(HttpMethod.Put, $"/api/documents/{id}/echeances", new object[]
            {
                new { id = ech, date = "2026-12-01", montant = total - 10m, mode = "VIREMENT", nature = "NORMALE" },
                new { id = (long?)null, date = (string?)null, montant = 10m, mode = "VIREMENT", nature = "RETENUE" },
            });
            await ServeurDocumentsEssai.ExecuterAsync("UPDATE pointage SET poi_montant = @m WHERE poi_reg_id = @r", ("m", total - 10m), ("r", reglement));
            await SpecialisationReglementBtp.EtatPaiementAsync(db, [ech], default);
            Assert.Equal("PAYE_RETENUE", await EtatAsync(id));

            // Argent reçu, rattaché à rien : la part non pointée est signalée aux relances.
            await using var relances = ServeurDocumentsEssai.Contexte<LogiBTP.Relances.Web.RelanceDbContext>();
            var encaisse = await new SpecialisationRelanceBtp(new HttpContextAccessor(), Microsoft.Extensions.Logging.Abstractions.NullLogger<SpecialisationRelanceBtp>.Instance)
                .EncaisseNonPointeAsync(relances, [tiers], default);
            Assert.True(encaisse[tiers] >= 10m);
        }
        finally
        {
            await ServeurDocumentsEssai.ExecuterAsync("DELETE FROM pointage WHERE poi_reg_id = @r; DELETE FROM reglement WHERE reg_id = @r", ("r", reglement));
        }
    }

    [Fact]
    public async Task Situation_validee_sans_facture_reste_a_facturer()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync(api =>
            api.MapGet("/structure/essai-a-facturer", (DateOnly mois, LogiBtpContext db, CancellationToken ct) => MarchesAFacturer.ListeAsync(db, mois, ct)));
        if (s is null) return;
        var marche = await ServeurDocumentsEssai.ScalaireAsync<int>("""
            SELECT coalesce((SELECT m.mar_id FROM marche m WHERE m.mar_sens = 'V' AND m.mar_statut = 'EN_COURS'
                AND EXISTS (SELECT 1 FROM marche_document x WHERE x.mdo_mar_id = m.mar_id AND f_document_valable(x.mdo_ent_id, FALSE))
                AND (m.mar_montant_ht IS NULL OR (SELECT coalesce(sum(f.facture_ht), 0) FROM v_facturation_document f WHERE f.ent_marche_id = m.mar_id) < m.mar_montant_ht)
                ORDER BY m.mar_id LIMIT 1), 0)
            """);
        if (marche == 0) return;
        var id = await s.CreerAsync(TypesDocument.VSituation, await TiersAsync());
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_marche_id = @m, ent_verrouille = TRUE, ent_is_reference = TRUE, ent_date = '2031-03-10' WHERE ent_id = @e", ("m", marche), ("e", id));
        var ligne = (await s.ReussirAsync(HttpMethod.Get, "/api/structure/essai-a-facturer?mois=2031-03-01")).AsArray().Single(x => x!["mar_id"]!.GetValue<int>() == marche)!;
        Assert.Equal(id, ligne["situation"]!["ent_id"]!.GetValue<long>());
        Assert.True(ligne["avancee"]!.GetValue<bool>());
        // Facture d'avancement plus récente : la situation est prise en compte, le mois est fait.
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_tyd_id = @t WHERE ent_id = @e", ("t", await ServeurDocumentsEssai.TypeAsync(TypesDocument.VFactureAvt)), ("e", id));
        Assert.DoesNotContain((await s.ReussirAsync(HttpMethod.Get, "/api/structure/essai-a-facturer?mois=2031-03-01")).AsArray(), x => x!["mar_id"]!.GetValue<int>() == marche);
        await ServeurDocumentsEssai.ExecuterAsync("UPDATE document SET ent_marche_id = NULL, ent_verrouille = FALSE WHERE ent_id = @e", ("e", id));
    }

    [Fact]
    public async Task Recu_d_acompte_pointe_avec_le_seul_reglement_du_meme_montant()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var tiers = await TiersAsync();
        Task<long> Encaisser(decimal montant) => ServeurDocumentsEssai.ScalaireAsync<long>(
            "INSERT INTO reglement (reg_tiers_id, reg_sens, reg_date, reg_mode, reg_montant) VALUES (@t, 'E', current_date, 'VIREMENT', @m) RETURNING reg_id", ("t", tiers), ("m", montant));
        Task<decimal> Pointe(long reglement) => ServeurDocumentsEssai.ScalaireAsync<decimal>("SELECT coalesce(sum(poi_montant), 0) FROM pointage WHERE poi_reg_id = @r", ("r", reglement));
        List<long> reglements = [];
        try
        {
            // Montant inhabituel, connu par un premier reçu validé sans encaissement : aucun règlement de la base ne lui correspond.
            async Task<long> Recu() => await s.CreerAsync(TypesDocument.VRecuAcompte, tiers, 1m, 7313.57m);
            var total = (await s.ValiderAsync(await Recu()))["document"]!["document"]!["ent_net_a_payer"]!.GetValue<decimal>();
            Assert.True(total >= 7313.57m);

            reglements.Add(await Encaisser(total));
            var seul = await Recu();
            await s.ValiderAsync(seul);
            Assert.Equal(total, await Pointe(reglements[0]));
            Assert.Equal("T", await ServeurDocumentsEssai.ScalaireAsync<string>("SELECT coalesce(ent_etat_paiement, '') FROM document WHERE ent_id = @e", ("e", seul)));

            // Deux encaissements du même montant : le choix reste à l'utilisateur.
            reglements.Add(await Encaisser(total));
            reglements.Add(await Encaisser(total));
            await s.ValiderAsync(await Recu());
            Assert.Equal(0m, await Pointe(reglements[1]) + await Pointe(reglements[2]));
        }
        finally
        {
            foreach (var r in reglements) await ServeurDocumentsEssai.ExecuterAsync("DELETE FROM pointage WHERE poi_reg_id = @r; DELETE FROM reglement WHERE reg_id = @r", ("r", r));
        }
    }

    [Fact]
    public async Task Condition_du_client_lue_avant_l_enregistrement()
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var tiers = await TiersAsync();
        var type = await ServeurDocumentsEssai.TypeAsync(TypesDocument.VDevis);
        var attendu = await ServeurDocumentsEssai.ScalaireAsync<string>("SELECT coalesce(per_cli_delai_paiement, per_delai_paiement, '') FROM personne WHERE per_id = @t", ("t", tiers));
        var lu = await s.ReussirAsync(HttpMethod.Get, $"/api/documents/reglement-tiers?tiers={tiers}&type={type}");
        Assert.Equal(attendu, lu["condition"]?.GetValue<string>() ?? "");
    }

    [Theory]
    [InlineData("<p>Bon pour accord</p>", "<p>Bon pour accord</p>", "<p>Merci</p>", "<p>Merci</p>")]
    [InlineData(" <p>Bon pour accord</p>\n", "<p>Bon pour accord</p>", null, null)]
    [InlineData("<p>Texte du chantier</p>", "<p>Bon pour accord</p>", "<p>Merci</p>", "<p>Texte du chantier</p>")]
    [InlineData(null, "<p>Bon pour accord</p>", "<p>Merci</p>", "<p>Merci</p>")]
    public void Texte_de_conclusion_apres_transformation(string? texte, string? modeleSource, string? modeleCible, string? attendu) =>
        Assert.Equal(attendu, LogiBTP.Documents.Web.TransformationService<DocumentBtp, DocumentLigneBtp, DocumentCompletBtp>.TexteRepris(texte, modeleSource, modeleCible));
}
