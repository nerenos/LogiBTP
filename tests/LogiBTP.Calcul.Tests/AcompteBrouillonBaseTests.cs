using System.Text.Json.Nodes;
using LogiBTP.Documents;
using LogiBTP.Domaine;
using Xunit;

namespace LogiBTP.Calcul.Tests;

/// <summary>
/// Acompte déduit dès le brouillon d'une facture d'avancement (campagne T1223d, S10-1) contre la base LOGIBTP_TEST_PG :
/// marché de 10 000 € HT, acompte de 20 % en déduction linéaire, retenue de 5 % ; le net du brouillon est celui de la
/// pièce validée et l'enregistrement ne signale aucun écart de calcul.
/// </summary>
public sealed class AcompteBrouillonBaseTests
{
    private static Task ExecuterAsync(string sql, params (string, object)[] p) => ServeurDocumentsEssai.ExecuterAsync(sql, p);
    private static decimal N(JsonNode? n) => n!.GetValue<decimal>();
    private static List<JsonNode> Deductions(JsonNode d) =>
        [.. d["lignes"]!.AsArray().Where(l => l!["lig_proprietes"]?["poste_marche"]?.GetValue<string>().StartsWith('A') == true).Select(l => l!)];

    [Theory]
    [InlineData("TRESORERIE", 3760.00, true)] // ancien reçu exonéré : 4 800 TTC, retenue 240, acompte 40 % de 2 000 = 800 déduit du TTC
    [InlineData("TRESORERIE", 3600.00, false)] // reçu soumis à la TVA (B1226A, Q10) : déduit du HT ; retenue sur les travaux avant déduction (B1226B, Q1)
    [InlineData("CA", 3600.00, false)] // déduit du HT : 3 200 HT, 3 840 TTC, retenue 240 (5 % de 4 800)
    public async Task Net_du_brouillon_egal_au_net_valide(string mode, double attendu, bool exonere)
    {
        await using var s = await ServeurDocumentsEssai.DemarrerAsync();
        if (s is null) return;
        var marche = await ServeurDocumentsEssai.ScalaireAsync<int>("""
            INSERT INTO marche (mar_code, mar_libelle, mar_cha_id, mar_tiers_id, mar_retenue_pct, mar_montant_ht)
            SELECT 'ZZACO', 'Essai acompte', (SELECT cha_id FROM chantier WHERE NOT cha_depot ORDER BY cha_id LIMIT 1),
                   (SELECT per_id FROM personne WHERE NOT per_societe_base ORDER BY per_id LIMIT 1), 5, 10000
            RETURNING mar_id
            """);
        try
        {
            var tiers = await ServeurDocumentsEssai.ScalaireAsync<long>("SELECT mar_tiers_id::bigint FROM marche WHERE mar_id = @m", ("m", marche));
            var piece = await s.CreerAsync(mode == "CA" ? TypesDocument.VFacture : TypesDocument.VDevis, tiers, 1m, 2000m);
            await s.ValiderAsync(piece);
            if (exonere) await ExecuterAsync("UPDATE document SET ent_total_ttc = ent_total_ht WHERE ent_id = @p", ("p", piece));
            await ExecuterAsync("""
                INSERT INTO marche_acompte (mac_mar_id, mac_rang, mac_libelle, mac_mode, mac_saisie, mac_valeur, mac_montant, mac_deduction, mac_piece_ent_id)
                VALUES (@m, 1, 'Acompte', @o, 'P', 20, 2000, 'LINEAIRE', @p)
                """, ("m", marche), ("o", mode), ("p", piece));
            var situation = s.Suivre(await s.ReussirAsync(HttpMethod.Post, "/api/documents", new { ent_tyd_id = await ServeurDocumentsEssai.TypeAsync(TypesDocument.VSituation) }));
            await ExecuterAsync("""
                UPDATE document d SET ent_marche_id = m.mar_id, ent_tiers_id = m.mar_tiers_id, ent_chantier_id = m.mar_cha_id, ent_avt_presentation = 'C'
                  FROM marche m WHERE d.ent_id = @s AND m.mar_id = @m;
                INSERT INTO document_ligne (lig_ent_id, lig_ordre, lig_tyl_id, lig_code, lig_libelle_html, lig_qte, lig_qte_vendue, lig_pv, lig_pv_fixe, lig_tva_id, lig_type_prix,
                    lig_avt_mode, lig_avt_valeur, lig_avt_montant_marche, lig_avt_qte_marche, lig_nat_id)
                  SELECT @s, 1, @l, 'ZZACO', 'Essai', 1, 1, 4000, TRUE, ttv_id, 'V', 'M', 4000, 10000, 1, (SELECT nat_id FROM nature_element ORDER BY nat_id LIMIT 1)
                  FROM taux_tva WHERE ttv_actif AND ttv_categorie = 'N' AND ttv_taux = 20 ORDER BY ttv_id LIMIT 1
                """, ("s", situation), ("m", marche), ("l", TL.Element));
            await s.ReussirAsync(HttpMethod.Put, $"/api/documents/{situation}", await s.LireAsync(situation));
            await s.ValiderAsync(situation);

            var brouillon = await s.ReussirAsync(HttpMethod.Post, $"/api/documents/{situation}/transformer", new { cible_tyd_id = await ServeurDocumentsEssai.TypeAsync(TypesDocument.VFactureAvt) });
            var facture = s.Suivre(brouillon);
            var deduction = Assert.Single(Deductions(brouillon));
            Assert.Equal((decimal)attendu, N(brouillon["document"]!["ent_net_a_payer"]));

            // Enregistré tel quel : même ligne, aucun écart entre le client et le serveur.
            var reponse = await s.ReussirAsync(HttpMethod.Put, $"/api/documents/{facture}", brouillon);
            Assert.Empty(reponse["ecarts"]!.AsArray());
            var relu = Assert.Single(Deductions(reponse["document"]!));
            Assert.Equal(deduction["lig_id"]!.GetValue<long>(), relu["lig_id"]!.GetValue<long>());

            // Déduction retirée à l'écran : reposée à l'enregistrement, sans écart annoncé sur les lignes du client.
            var lignes = (reponse["document"]!.DeepClone())["lignes"]!.AsArray();
            var saisie = reponse["document"]!.DeepClone();
            saisie["lignes"] = new JsonArray([.. lignes.Where(l => l!["lig_id"]!.GetValue<long>() != relu["lig_id"]!.GetValue<long>()).Select(l => l!.DeepClone())]);
            var repose = (await s.ReussirAsync(HttpMethod.Put, $"/api/documents/{facture}", saisie))["document"]!;
            Assert.Single(Deductions(repose));
            Assert.Equal((decimal)attendu, N(repose["document"]!["ent_net_a_payer"]));

            var validee = await s.ValiderAsync(facture);
            Assert.Equal((decimal)attendu, N(validee["document"]!["document"]!["ent_net_a_payer"]));
            Assert.Equal(800m, await ServeurDocumentsEssai.ScalaireAsync<decimal>("SELECT acd_montant FROM acompte_deduction WHERE acd_ent_id = @f", ("f", facture)));
            // Facturé du marché (B1226B-N2) : travaux de la période pour une avance, nets de la déduction quand l'acompte est facturé.
            Assert.Equal(mode == "CA" ? 3200m : 4000m, await ServeurDocumentsEssai.ScalaireAsync<decimal>("SELECT facture_ht FROM v_facturation_document WHERE ent_id = @f", ("f", facture)));
            // Travaux avant déduction, base du pied d'avancement (B1226B-B3).
            Assert.Equal(4800m, await ServeurDocumentsEssai.ScalaireAsync<decimal>("SELECT ttc FROM f_document_avant_acompte(@f)", ("f", facture)));
        }
        finally
        {
            await ExecuterAsync("DELETE FROM acompte_deduction WHERE acd_mac_id IN (SELECT mac_id FROM marche_acompte WHERE mac_mar_id = @m); DELETE FROM marche_acompte WHERE mac_mar_id = @m; UPDATE document SET ent_marche_id = NULL WHERE ent_marche_id = @m; DELETE FROM marche WHERE mar_id = @m", ("m", marche));
        }
    }
}
